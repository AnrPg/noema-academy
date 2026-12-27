/**
 * LrsStore and LrsQueue in memory, as cloud/sql/institutions/060_lrs_wellbeing.sql: the generated row rules (policyOf), the
 * column grants (the sealed credentials and pseudonym key are written, never read back by a person's store) and the worker's
 * functions inst.lrs_enqueue, lrs_claim and lrs_finish, worked out from the tables. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { Consent } from '../../contracts/consent.ts';
import type { FeatureSwitch } from '../../contracts/features.ts';
import type { GradeEntry } from '../../contracts/gradebook.ts';
import type { AttendanceRecord } from '../../contracts/lessons.ts';
import {
  LRS_EVENT_KINDS,
  statementKey,
  uuidOfHash,
  type LrsBatch,
  type LrsConfig,
  type LrsKind,
  type LrsObject,
  type LrsStatement,
} from '../../contracts/lrs.ts';
import type { ErasureRequest } from '../../contracts/retention.ts';
import type { ExternalIdEntry } from '../../contracts/roster.ts';
import type { Submission } from '../../contracts/submissions.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import type { LrsQueue, LrsStore } from '../../ports/lrs.ts';
import { featureKey } from './features.ts';

type Sealed = LrsConfig & { readonly credentials: string; readonly pseudonymKey: string };
type Row = LrsStatement & { readonly claimedAt: number | null };

export interface LrsTables {
  lrsConfigs: Map<string, Sealed>;
  lrsStatements: Row[];
}

export const emptyLrsTables = (): LrsTables => ({ lrsConfigs: new Map(), lrsStatements: [] });
export const copyLrsTables = (t: LrsTables): LrsTables => ({ lrsConfigs: new Map(t.lrsConfigs), lrsStatements: [...t.lrsStatements] });

/** What the worker's functions read besides these tables (the memory tenancy's). */
export interface LrsWorld extends LrsTables {
  submissions: Map<string, Submission>;
  attendanceRecords: AttendanceRecord[];
  gradeEntries: GradeEntry[];
  erasures: Map<string, ErasureRequest>;
  consents: Consent[];
  featureSwitches: Map<string, FeatureSwitch>;
  externalIds: Map<string, ExternalIdEntry>;
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const configRow = (c: LrsConfig) => ({ tenant_id: c.tenantId, created_by: c.createdBy, updated_by: c.updatedBy });
const statementRow = (s: LrsStatement) => ({ tenant_id: s.tenantId });
/** what a person's store gives back: never the sealed secrets */
const open = (c: Sealed): LrsConfig => {
  const rest: { -readonly [K in keyof Sealed]?: Sealed[K] } = { ...c };
  delete rest.credentials;
  delete rest.pseudonymKey;
  return rest as LrsConfig;
};
const plain = (s: Row): LrsStatement => {
  const rest: { -readonly [K in keyof Row]?: Row[K] } = { ...s };
  delete rest.claimedAt;
  return rest as LrsStatement;
};
const waiting = (s: LrsStatement): boolean => s.status === 'pending' || s.status === 'sending';

export function lrsFor(db: { t: LrsWorld }, f: RowFacts): LrsStore {
  const P = { cfg: policyOf('lrs_configs'), st: policyOf('lrs_statements') };
  const may = (r: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean => !!r && rowAllowed(r, row, f);
  const seen = (s: LrsStatement): boolean => may(P.st.select, statementRow(s));
  return {
    config(tenantId) {
      const c = db.t.lrsConfigs.get(tenantId);
      return Promise.resolve(c && may(P.cfg.select, configRow(c)) ? open(c) : null);
    },
    saveConfig(c, secrets, expected) {
      const was = db.t.lrsConfigs.get(c.tenantId);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!may(P.cfg.insert, configRow(c))) return refused('this LRS configuration');
        if (secrets.credentials === null || secrets.pseudonymKey === null) return Promise.reject(new Error('a new LRS needs both secrets'));
        db.t.lrsConfigs.set(c.tenantId, { ...c, credentials: secrets.credentials, pseudonymKey: secrets.pseudonymKey });
        return Promise.resolve(true);
      }
      if (!was || was.revision !== expected || !may(P.cfg.update, configRow(was))) return Promise.resolve(false);
      if (!may(P.cfg.updateCheck ?? P.cfg.update, configRow(c))) return refused('this LRS configuration');
      db.t.lrsConfigs.set(c.tenantId, {
        ...c,
        // the worker's word stays the worker's (the API's role may not write when it last sent)
        lastSentAt: was.lastSentAt,
        credentials: secrets.credentials ?? was.credentials,
        pseudonymKey: secrets.pseudonymKey ?? was.pseudonymKey,
      });
      return Promise.resolve(true);
    },
    removeConfig(tenantId) {
      const was = db.t.lrsConfigs.get(tenantId);
      if (!was || !may(P.cfg.delete, configRow(was))) return Promise.resolve(null);
      db.t.lrsConfigs.delete(tenantId);
      let n = 0;
      db.t.lrsStatements = db.t.lrsStatements.map(s =>
        s.tenantId === tenantId && waiting(s) && may(P.st.update, statementRow(s))
          ? (n++, { ...s, status: 'cancelled', claimedAt: null })
          : s,
      );
      return Promise.resolve(n);
    },
    statements(tenantId, o) {
      return Promise.resolve(
        db.t.lrsStatements
          .filter(s => s.tenantId === tenantId && seen(s) && (o.status === undefined || s.status === o.status))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1))
          .slice(0, o.limit)
          .map(plain),
      );
    },
    counts(tenantId, since) {
      const c = { pending: 0, sent: 0, failed: 0, cancelled: 0 };
      for (const s of db.t.lrsStatements) {
        if (s.tenantId !== tenantId || !seen(s)) continue;
        if (waiting(s)) c.pending++;
        else if (s.createdAt >= since) c[s.status as 'sent' | 'failed' | 'cancelled']++;
      }
      return Promise.resolve(c);
    },
    retry(tenantId, at, o) {
      let n = 0;
      db.t.lrsStatements = db.t.lrsStatements.map(s => {
        if (n >= o.limit || s.tenantId !== tenantId || !may(P.st.update, statementRow(s))) return s;
        if (s.status !== 'failed' && !(o.cancelled && s.status === 'cancelled')) return s;
        n++;
        return { ...s, status: 'pending', attempts: 0, dueAt: at, claimedAt: null, lastError: null };
      });
      return Promise.resolve(n);
    },
    exportSource(tenantId, classId, from, to, limit) {
      // inst.lrs_export: a manager's (as reading the configuration), the facts read as the queue reads them
      const t = db.t;
      const c = t.lrsConfigs.get(tenantId);
      if (!c || !may(P.cfg.select, configRow(c))) return Promise.resolve(null);
      // the switch lrs off: nothing to export (phase-4 review S1-17; a paused LRS still exports: pausing stops the sending)
      if (t.featureSwitches.get(featureKey(tenantId, 'lrs'))?.enabled === false) return Promise.resolve(null);
      const facts = classFacts(t, tenantId, classId, from, to, c.kinds)
        .filter(([, x]) => sendable(t, tenantId, c, x.learnerId))
        .map(([kind, x]) => ({
          id: statementIdOf(tenantId, kind, x),
          learnerId: x.learnerId,
          classId: x.classId,
          kind,
          object: x.object,
          objectId: x.objectId,
          score: x.score,
          occurredAt: x.occurredAt,
          rosterId: rosterIdOf(t, tenantId, x.learnerId),
        }))
        .sort((a, b) => a.occurredAt - b.occurredAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, Math.max(0, limit));
      return Promise.resolve({ actor: c.actor, homePage: c.homePage, pseudonymKey: c.pseudonymKey, facts });
    },
  };
}

interface Fact {
  readonly learnerId: string;
  readonly classId: string | null;
  readonly object: LrsObject;
  readonly objectId: string;
  readonly score: number | null;
  readonly occurredAt: number;
  readonly version: number;
}

/** the learning facts an event names (as inst.lrs_enqueue's union) */
function factsOf(t: LrsWorld, tenant: string, kind: LrsKind, data: Readonly<Record<string, unknown>>): Fact[] {
  if (kind === 'submitted') {
    const s = t.submissions.get(String(data['submissionId']));
    return s && s.tenantId === tenant && s.status === 'submitted' && s.submittedAt !== null
      ? [
          {
            learnerId: s.learnerId,
            classId: s.classId,
            object: 'assignment',
            objectId: s.assignmentId,
            score: null,
            occurredAt: s.submittedAt,
            version: s.version,
          },
        ]
      : [];
  }
  if (kind === 'attended')
    return t.attendanceRecords
      .filter(a => a.tenantId === tenant && a.lessonId === data['lessonId'] && (a.mark === 'present' || a.mark === 'late'))
      .map(a => ({
        learnerId: a.learnerId,
        classId: a.classId,
        object: 'lesson',
        objectId: a.lessonId,
        score: null,
        occurredAt: a.lessonAt,
        version: 1,
      }));
  return t.gradeEntries
    .filter(g => g.tenantId === tenant && g.id === data['entryId'])
    .map(g => ({
      learnerId: g.learnerId,
      classId: g.classId,
      object: 'grade',
      objectId: g.id,
      score: g.score,
      occurredAt: g.takenAt,
      version: 1,
    }));
}

/** a learner's statements may go: no erasure under way for them and, on the basis of consent, their consent given */
const sendable = (t: LrsWorld, tenant: string, c: LrsConfig, learnerId: string): boolean =>
  ![...t.erasures.values()].some(
    r => r.tenantId === tenant && r.subjectId === learnerId && (r.status === 'requested' || r.status === 'running'),
  ) &&
  (c.basis !== 'consent' ||
    t.consents.some(q => q.tenantId === tenant && q.subjectId === learnerId && q.purpose === 'learning_data' && q.status === 'given'));

/** as inst.lrs_statement_id: the same statement, the same id */
const statementIdOf = (tenant: string, kind: LrsKind, x: Fact): string =>
  uuidOfHash(sha256Hex(statementKey({ tenantId: tenant, kind, objectId: x.objectId, learnerId: x.learnerId }, x.version)));

/** the learner's first active id in the school's roster */
const rosterIdOf = (t: LrsWorld, tenant: string, learnerId: string): string | null =>
  [...t.externalIds.values()]
    .filter(x => x.tenantId === tenant && x.kind === 'person' && x.internalId === learnerId && x.state === 'active')
    .map(x => x.externalId)
    .sort()[0] ?? null;

/** a class's learning facts over [from, to) of the kinds asked for (as inst.lrs_export's union) */
function classFacts(t: LrsWorld, tenant: string, classId: string, from: number, to: number, kinds: readonly LrsKind[]): [LrsKind, Fact][] {
  const out: [LrsKind, Fact][] = [];
  const within = (at: number) => at >= from && at < to;
  if (kinds.includes('submitted'))
    for (const s of t.submissions.values())
      if (s.tenantId === tenant && s.classId === classId && s.status === 'submitted' && s.submittedAt !== null && within(s.submittedAt))
        out.push([
          'submitted',
          {
            learnerId: s.learnerId,
            classId: s.classId,
            object: 'assignment',
            objectId: s.assignmentId,
            score: null,
            occurredAt: s.submittedAt,
            version: s.version,
          },
        ]);
  if (kinds.includes('attended'))
    for (const a of t.attendanceRecords)
      if (a.tenantId === tenant && a.classId === classId && (a.mark === 'present' || a.mark === 'late') && within(a.lessonAt))
        out.push([
          'attended',
          {
            learnerId: a.learnerId,
            classId: a.classId,
            object: 'lesson',
            objectId: a.lessonId,
            score: null,
            occurredAt: a.lessonAt,
            version: 1,
          },
        ]);
  if (kinds.includes('scored')) {
    // the standing entries: one that a later entry corrects is left out
    const replaced = new Set(t.gradeEntries.filter(g => g.tenantId === tenant && g.replaces !== null).map(g => g.replaces));
    for (const g of t.gradeEntries)
      if (g.tenantId === tenant && g.classId === classId && !replaced.has(g.id) && within(g.takenAt))
        out.push([
          'scored',
          {
            learnerId: g.learnerId,
            classId: g.classId,
            object: 'grade',
            objectId: g.id,
            score: g.score,
            occurredAt: g.takenAt,
            version: 1,
          },
        ]);
  }
  return out;
}

export function memoryLrsQueueOver(db: { t: LrsWorld }): LrsQueue {
  return {
    enqueue(e: CloudEvent, now) {
      const t = db.t;
      const tenant = e.tenantid;
      const kind = LRS_EVENT_KINDS[e.type];
      if (!tenant || !kind) return Promise.resolve(0);
      const c = t.lrsConfigs.get(tenant);
      if (!c || c.status !== 'active' || !c.kinds.includes(kind)) return Promise.resolve(0);
      if (t.featureSwitches.get(featureKey(tenant, 'lrs'))?.enabled === false) return Promise.resolve(0);
      const data = (e.data ?? {}) as Readonly<Record<string, unknown>>;
      let n = 0;
      for (const x of factsOf(t, tenant, kind, data)) {
        if (!sendable(t, tenant, c, x.learnerId)) continue;
        const id = statementIdOf(tenant, kind, x);
        if (t.lrsStatements.some(s => s.tenantId === tenant && s.id === id)) continue;
        t.lrsStatements.push({
          id,
          tenantId: tenant,
          eventId: e.id,
          learnerId: x.learnerId,
          classId: x.classId,
          kind,
          object: x.object,
          objectId: x.objectId,
          score: x.score,
          occurredAt: x.occurredAt,
          status: 'pending',
          attempts: 0,
          dueAt: now,
          sentAt: null,
          lastStatus: null,
          lastError: null,
          createdAt: now,
          claimedAt: null,
        });
        n++;
      }
      return Promise.resolve(n);
    },
    claim(now, limit) {
      const t = db.t;
      const due = t.lrsStatements
        .filter(s => t.lrsConfigs.get(s.tenantId)?.status === 'active')
        .filter(s => (s.status === 'pending' && s.dueAt <= now) || (s.status === 'sending' && (s.claimedAt ?? 0) < now - 600_000))
        .sort((a, b) => a.dueAt - b.dueAt)
        .slice(0, Math.max(1, Math.min(limit, 500)));
      const byTenant = new Map<string, (LrsStatement & { rosterId: string | null })[]>();
      for (const s of due) {
        const i = t.lrsStatements.indexOf(s);
        const next: Row = { ...s, status: 'sending', claimedAt: now, attempts: s.attempts + 1 };
        t.lrsStatements[i] = next;
        const list = byTenant.get(s.tenantId) ?? [];
        list.push({ ...plain(next), rosterId: rosterIdOf(t, s.tenantId, s.learnerId) });
        byTenant.set(s.tenantId, list);
      }
      const out: LrsBatch[] = [];
      for (const [tenantId, statements] of byTenant) {
        const c = t.lrsConfigs.get(tenantId);
        if (!c) continue;
        out.push({
          tenantId,
          endpoint: c.endpoint,
          version: c.version,
          actor: c.actor,
          homePage: c.homePage,
          credentials: c.credentials,
          pseudonymKey: c.pseudonymKey,
          statements: statements.sort((a, b) => a.occurredAt - b.occurredAt || (a.id < b.id ? -1 : 1)),
        });
      }
      return Promise.resolve(out);
    },
    finish(tenantId, ids, status, at, retry, http, error) {
      const t = db.t;
      let n = 0;
      t.lrsStatements = t.lrsStatements.map(s => {
        const mine = s.tenantId === tenantId && s.status === 'sending' && ids.some(i => i.id === s.id && i.attempt === s.attempts);
        if (!mine) return s;
        n++;
        return {
          ...s,
          status,
          sentAt: status === 'sent' ? at : null,
          dueAt: status === 'pending' ? (retry ?? at) : s.dueAt,
          claimedAt: null,
          lastStatus: http,
          lastError: error === null ? null : error.slice(0, 200),
        };
      });
      const c = t.lrsConfigs.get(tenantId);
      if (n > 0 && c)
        t.lrsConfigs.set(
          tenantId,
          status === 'sent'
            ? { ...c, lastSentAt: at }
            : { ...c, lastError: (error ?? `http_${String(http)}`).slice(0, 200), lastErrorAt: at },
        );
      return Promise.resolve();
    },
  };
}

/** inst.erase_step for these tables: the statements about the learner go; the person's name on the configuration is anonymised. */
export function eraseLrs(
  db: { t: LrsTables },
  t: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const before = db.t.lrsStatements.length;
  db.t.lrsStatements = db.t.lrsStatements.filter(s => !(s.tenantId === t && s.learnerId === who));
  let created = 0;
  let updated = 0;
  const c = db.t.lrsConfigs.get(t);
  if (c && (c.createdBy === who || c.updatedBy === who)) {
    if (c.createdBy === who) created++;
    if (c.updatedBy === who) updated++;
    db.t.lrsConfigs.set(t, {
      ...c,
      createdBy: c.createdBy === who ? anon : c.createdBy,
      updatedBy: c.updatedBy === who ? anon : c.updatedBy,
    });
  }
  return {
    erased: { lrs_statements: before - db.t.lrsStatements.length },
    anonymised: { lrs_configs_created_by: created, lrs_configs_updated_by: updated },
  };
}

/** The sweep (category lrs_statements): what no longer waits, counted from its making. */
export function sweepLrs(t: LrsTables, old: (tenantId: string, at: number) => boolean): number {
  const before = t.lrsStatements.length;
  t.lrsStatements = t.lrsStatements.filter(s => waiting(s) || !old(s.tenantId, s.createdAt));
  return before - t.lrsStatements.length;
}
