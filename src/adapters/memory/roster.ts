/**
 * RosterStore in memory, as cloud/sql/institutions/045_sso_roster.sql: the generated row rules (policyOf; a tenant's
 * managers alone), the ExternalIdMap's key (tenant, source, kind, external id), a run's changes in plan order, and the
 * enrolments a source makes (inst.enrolments rows with no invitation). RosterDue answers the worker's question over the
 * same tables. Its tables live in the memory tenancy's, so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts, type RowRule, type TablePolicy } from '../../contracts/authz.ts';

/** a table's rule for changing a row (none: nothing may change) */
const NOBODY_RULE: RowRule = { any: [] };
const updateOf = (p: TablePolicy): RowRule => p.update ?? NOBODY_RULE;
import type { Enrolment, EnrolmentChange } from '../../contracts/enrolment.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { Notification } from '../../contracts/notify.ts';
import { hmacSha256Hex, sha256Hex } from '../../kernel/bytes.ts';
import type { OrgUnit } from '../../contracts/school.ts';
import { withUnit } from './enrolment.ts';
import {
  ROSTER_LIMITS,
  rosterWaitMs,
  suppressionValue,
  type SuppressionKind,
  type ExternalIdEntry,
  type RosterAttention,
  type PlannedChange,
  type RosterRun,
  type RosterSource,
} from '../../contracts/roster.ts';
import type { FeatureSwitch } from '../../contracts/features.ts';
import type { ErasureRequest } from '../../contracts/retention.ts';
import { featureKey } from './features.ts';
import type { MapWant, RosterDue, RosterStore } from '../../ports/roster.ts';

/** an entry of the tenant's suppression list (045's inst.roster_suppressions) */
export interface Suppression {
  readonly tenantId: string;
  readonly key: string;
  readonly subject: string;
  readonly expiresAt: number;
}

export interface RosterTables {
  rosterSources: Map<string, RosterSource>;
  rosterRuns: Map<string, RosterRun>;
  rosterChanges: Map<string, readonly PlannedChange[]>;
  /** key: tenant \u0000 source \u0000 kind \u0000 external id */
  externalIds: Map<string, ExternalIdEntry>;
  /** the tenant's random salt for the suppression list's keys */
  rosterSalts: Map<string, Uint8Array>;
  /** key: tenant \u0000 key */
  rosterSuppressions: Map<string, Suppression>;
}

export const emptyRosterTables = (): RosterTables => ({
  rosterSources: new Map(),
  rosterRuns: new Map(),
  rosterChanges: new Map(),
  externalIds: new Map(),
  rosterSalts: new Map(),
  rosterSuppressions: new Map(),
});

export const copyRosterTables = (t: RosterTables): RosterTables => ({
  rosterSources: new Map(t.rosterSources),
  rosterRuns: new Map(t.rosterRuns),
  rosterChanges: new Map(t.rosterChanges),
  externalIds: new Map(t.externalIds),
  rosterSalts: new Map(t.rosterSalts),
  rosterSuppressions: new Map(t.rosterSuppressions),
});

const mapKey = (e: Pick<ExternalIdEntry, 'tenantId' | 'sourceId' | 'kind' | 'externalId'>): string =>
  [e.tenantId, e.sourceId, e.kind, e.externalId].join('\u0000');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

const DAY = 86_400_000;
const subjectId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const saltOf = (t: RosterTables, tenantId: string, make: boolean): Uint8Array | null => {
  let salt = t.rosterSalts.get(tenantId) ?? null;
  if (!salt && make) t.rosterSalts.set(tenantId, (salt = crypto.getRandomValues(new Uint8Array(32))));
  return salt;
};
/** a key of the list (045's inst.roster_hmac) */
const keyOf = (salt: Uint8Array, kind: SuppressionKind, value: string, sourceId = ''): string =>
  `${kind}:${hmacSha256Hex(salt, suppressionValue(kind, value, sourceId))}`;
const sKey = (tenantId: string, key: string): string => `${tenantId}\u0000${key}`;

/**
 * Every source of the tenant forgets the person, and the tenant's suppression list keeps keyed hashes of their ids
 * and addresses (045's inst.roster_suppress_rows, phase-4 reviews S1-06, S1-R2-06): the count of entries that went.
 * accountEmail: the address of their account, where the store knows it.
 */
export function suppressPerson(
  t: RosterTables,
  tenantId: string,
  personId: string,
  now: number,
  accountEmail: string | null = null,
): number {
  const theirs = [...t.externalIds.entries()].filter(
    ([, x]) => x.tenantId === tenantId && (x.personId === personId || (x.kind === 'guardian' && x.internalId.split('|')[0] === personId)),
  );
  const salt = saltOf(t, tenantId, true) as Uint8Array;
  const keys = new Set<string>();
  for (const [, x] of theirs)
    if (x.kind === 'person' && x.personId === personId) {
      keys.add(keyOf(salt, 's', x.externalId, x.sourceId));
      const mail = (x.values['email'] ?? '').trim();
      if (mail) keys.add(keyOf(salt, 'e', mail));
    }
  if (accountEmail?.trim()) keys.add(keyOf(salt, 'e', accountEmail));
  if (keys.size) {
    const old = new Set([...keys].map(k => t.rosterSuppressions.get(sKey(tenantId, k))?.subject).filter((x): x is string => !!x));
    const subject = [...old][0] ?? subjectId();
    for (const [k, x] of t.rosterSuppressions)
      if (x.tenantId === tenantId && old.has(x.subject)) t.rosterSuppressions.set(k, { ...x, subject });
    for (const key of keys) {
      const was = t.rosterSuppressions.get(sKey(tenantId, key));
      const expiresAt = Math.max(was?.expiresAt ?? 0, now + ROSTER_LIMITS.suppressionDays * DAY);
      t.rosterSuppressions.set(sKey(tenantId, key), { tenantId, key, subject, expiresAt });
    }
  }
  for (const [k] of theirs) t.externalIds.delete(k);
  return theirs.length;
}

export function rosterFor(
  db: {
    t: RosterTables & {
      enrolments: Enrolment[];
      enrolmentChanges: EnrolmentChange[];
      members: Map<string, Membership>;
      orgUnits: Map<string, OrgUnit>;
    };
  },
  f: RowFacts,
): RosterStore {
  const P = {
    src: policyOf('roster_sources'),
    run: policyOf('roster_runs'),
    chg: policyOf('roster_changes'),
    map: policyOf('external_ids'),
    enr: policyOf('enrolments'),
    hist: policyOf('enrolment_changes'),
    mem: policyOf('memberships'),
  };
  const t = (tenantId: string) => ({ tenant_id: tenantId });
  const may = (rule: Parameters<typeof rowAllowed>[0], tenantId: string): boolean => rowAllowed(rule, t(tenantId), f);
  return {
    sources(tenantId) {
      if (!may(P.src.select, tenantId)) return Promise.resolve([]);
      return Promise.resolve(
        [...db.t.rosterSources.values()].filter(s => s.tenantId === tenantId).sort((a, b) => a.createdAt - b.createdAt),
      );
    },
    source(tenantId, id) {
      const s = db.t.rosterSources.get(id);
      return Promise.resolve(s && s.tenantId === tenantId && may(P.src.select, tenantId) ? s : null);
    },
    saveSource(s, expected) {
      const was = db.t.rosterSources.get(s.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.src.insert, { tenant_id: s.tenantId, connected_by: s.connectedBy }, f)) return refused('this source');
      } else if (!was || was.tenantId !== s.tenantId || was.revision !== expected || !may(updateOf(P.src), s.tenantId))
        return Promise.resolve(false);
      db.t.rosterSources.set(s.id, s);
      return Promise.resolve(true);
    },
    map(tenantId, sourceId) {
      if (!may(P.map.select, tenantId)) return Promise.resolve([]);
      return Promise.resolve([...db.t.externalIds.values()].filter(e => e.tenantId === tenantId && e.sourceId === sourceId));
    },
    mapSlice(tenantId, sourceId, want) {
      if (!may(P.map.select, tenantId)) return Promise.resolve([]);
      const all = [...db.t.externalIds.values()].filter(e => e.tenantId === tenantId && e.sourceId === sourceId);
      return Promise.resolve(sliceOf(all, want));
    },
    mapSize(tenantId, sourceId) {
      const size = { people: 0, classes: 0, enrolments: 0 };
      if (!may(P.map.select, tenantId)) return Promise.resolve(size);
      for (const e of db.t.externalIds.values())
        if (e.tenantId === tenantId && e.sourceId === sourceId && e.state === 'active') {
          if (e.kind === 'person') size.people++;
          else if (e.kind === 'class') size.classes++;
          else if (e.kind === 'enrolment') size.enrolments++;
        }
      return Promise.resolve(size);
    },
    suppress(tenantId, personId, now) {
      const m = db.t.members.get(`${tenantId}|${personId}`);
      if (!f.holds(tenantId, ['owner', 'admin']) || m?.status !== 'ended') return Promise.resolve(0);
      return Promise.resolve(suppressPerson(db.t, tenantId, personId, now));
    },
    held(tenantId, sourceId, people, now) {
      const s = db.t.rosterSources.get(sourceId);
      const salt = saltOf(db.t, tenantId, false);
      if (!f.holds(tenantId, ['owner', 'admin']) || s?.tenantId !== tenantId || !salt) return Promise.resolve([]);
      const list = db.t.rosterSuppressions;
      const found: { id: string; key: string; subject: string }[] = [];
      for (const p of people) {
        const ks = keyOf(salt, 's', p.externalId, sourceId);
        const hit = [ks, p.email?.trim() ? keyOf(salt, 'e', p.email) : null]
          .map(k => (k ? list.get(sKey(tenantId, k)) : undefined))
          .find(x => x !== undefined && x.expiresAt > now);
        if (hit) found.push({ id: p.externalId, key: ks, subject: hit.subject });
      }
      const until = now + ROSTER_LIMITS.suppressionDays * DAY;
      const subjects = new Set(found.map(x => x.subject));
      for (const [k, x] of list)
        if (x.tenantId === tenantId && subjects.has(x.subject)) list.set(k, { ...x, expiresAt: Math.max(x.expiresAt, until) });
      for (const x of found)
        if (!list.has(sKey(tenantId, x.key)))
          list.set(sKey(tenantId, x.key), { tenantId, key: x.key, subject: x.subject, expiresAt: until });
      return Promise.resolve([...new Set(found.map(x => x.id))]);
    },
    readmit(tenantId, sourceId, externalId) {
      const salt = saltOf(db.t, tenantId, false);
      if (!f.holds(tenantId, ['owner', 'admin']) || !salt) return Promise.resolve(false);
      const subject = db.t.rosterSuppressions.get(sKey(tenantId, keyOf(salt, 's', externalId, sourceId)))?.subject;
      if (subject === undefined) return Promise.resolve(false);
      for (const [k, x] of db.t.rosterSuppressions) if (x.tenantId === tenantId && x.subject === subject) db.t.rosterSuppressions.delete(k);
      return Promise.resolve(true);
    },
    // one unit of work at a time already: nothing to wait for
    lockSource: () => Promise.resolve(),
    saveEntries(entries) {
      for (const e of entries)
        if (!may(db.t.externalIds.has(mapKey(e)) ? updateOf(P.map) : P.map.insert, e.tenantId)) return refused('this map entry');
      for (const e of entries) db.t.externalIds.set(mapKey(e), e);
      return Promise.resolve();
    },
    cardNames(tenantId, classId) {
      const out = new Map<string, { givenName: string; familyName: string }>();
      if (!f.inClass(tenantId, classId, true) && !may(P.map.select, tenantId)) return Promise.resolve(out);
      const learners = new Set(
        db.t.enrolments
          .filter(e => e.tenantId === tenantId && e.classId === classId && e.role === 'learner' && e.until === null)
          .map(e => e.personId),
      );
      const entries = [...db.t.externalIds.values()]
        .filter(e => e.tenantId === tenantId && e.kind === 'person' && learners.has(e.internalId))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      for (const e of entries)
        if (!out.has(e.internalId))
          out.set(e.internalId, { givenName: e.values['givenName'] ?? '', familyName: e.values['familyName'] ?? '' });
      return Promise.resolve(out);
    },
    saveRun(r, changes) {
      const was = db.t.rosterRuns.get(r.id);
      if (was ? !may(updateOf(P.run), r.tenantId) : !rowAllowed(P.run.insert, { tenant_id: r.tenantId, created_by: r.createdBy }, f))
        return refused('this run');
      db.t.rosterRuns.set(r.id, r);
      if (changes) {
        if (!may(P.chg.insert, r.tenantId)) return refused('these changes');
        db.t.rosterChanges.set(r.id, [...changes]);
      }
      return Promise.resolve();
    },
    run(tenantId, id) {
      const r = db.t.rosterRuns.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && may(P.run.select, tenantId) ? r : null);
    },
    runs(tenantId, sourceId, limit) {
      if (!may(P.run.select, tenantId)) return Promise.resolve([]);
      return Promise.resolve(
        [...db.t.rosterRuns.values()]
          .filter(r => r.tenantId === tenantId && r.sourceId === sourceId)
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
          .slice(0, limit),
      );
    },
    changes(tenantId, runId, offset, limit) {
      const r = db.t.rosterRuns.get(runId);
      if (!r || r.tenantId !== tenantId || !may(P.chg.select, tenantId)) return Promise.resolve([]);
      return Promise.resolve((db.t.rosterChanges.get(runId) ?? []).slice(offset, offset + limit));
    },
    enrol(e) {
      const filled = withUnit(db, e);
      const row = { tenant_id: e.tenantId, invitation_id: e.invitationId, role: e.role, unit_id: filled.unitId };
      if (!rowAllowed(P.enr.insert, row, f)) return refused('this enrolment');
      db.t.enrolments.push(filled);
      return Promise.resolve();
    },
    endEnrolment(tenantId, id, at, history) {
      const i = db.t.enrolments.findIndex(e => e.id === id && e.tenantId === tenantId && e.until === null);
      const e = db.t.enrolments[i];
      if (!e || !rowAllowed(updateOf(P.enr), { tenant_id: e.tenantId, invitation_id: e.invitationId }, f)) return Promise.resolve(false);
      // its line of history (inst.enrolment_changes): withdraw, from the state it was in, by the run's manager
      const change: EnrolmentChange = {
        id: history.changeId,
        tenantId: e.tenantId,
        enrolmentId: e.id,
        personId: e.personId,
        action: 'withdraw',
        fromState: e.state,
        toState: 'withdrawn',
        fromClassId: e.classId,
        toClassId: null,
        nextEnrolmentId: null,
        unitId: e.unitId,
        destination: null,
        reasonSealed: history.reasonSealed,
        changedBy: history.changedBy,
        changedAt: at,
      };
      const row = { tenant_id: change.tenantId, person_id: change.personId, unit_id: change.unitId, changed_by: change.changedBy };
      if (!rowAllowed(P.hist.insert, row, f)) return refused('this line of history');
      // ended by its source: withdrawn (the lifecycle's state of an enrolment that ended, S1-ENR)
      db.t.enrolments[i] = { ...e, until: at, state: 'withdrawn', suspendedUntil: null, revision: e.revision + 1, updatedAt: at };
      db.t.enrolmentChanges.push(change);
      return Promise.resolve(true);
    },
    activateMembership(tenantId, personId, roles, now) {
      const k = `${tenantId}|${personId}`;
      const m = db.t.members.get(k);
      if (!m || m.status !== 'ended' || !rowAllowed(updateOf(P.mem), { tenant_id: tenantId, person_id: personId }, f))
        return Promise.resolve(false);
      db.t.members.set(k, { ...m, roles: [...roles], status: 'active', updatedAt: now });
      return Promise.resolve(true);
    },
  };
}

/** What the worker's question reads besides the roster tables (the memory tenancy's). */
export interface RosterDueWorld extends RosterTables {
  members: Map<string, Membership>;
  featureSwitches: Map<string, FeatureSwitch>;
  platformSettings: Map<string, unknown>;
  erasures: Map<string, ErasureRequest>;
  notifications: Notification[];
}

/** The worker's due sources over the memory tables (inst.roster_due, inst.roster_failed). */
export function memoryRosterDueOver(db: { t: RosterDueWorld }): RosterDue {
  const erasing = (tenantId: string, personId: string): boolean =>
    [...db.t.erasures.values()].some(
      x => x.tenantId === tenantId && x.subjectId === personId && (x.status === 'requested' || x.status === 'running'),
    );
  const manager = (tenantId: string, personId: string): boolean => {
    const m = db.t.members.get(`${tenantId}|${personId}`);
    return m?.status === 'active' && m.roles.some(r => r === 'owner' || r === 'admin') && !erasing(tenantId, personId);
  };
  const ssoOn = (tenantId: string): boolean =>
    db.t.platformSettings.get('sso.enabled') !== false && db.t.featureSwitches.get(featureKey(tenantId, 'sso'))?.enabled !== false;
  /** the tenant's active managers are told what a source needs (inst.roster_tell; S1-R2-04) */
  const tell = (s: RosterSource, reason: RosterAttention, now: number): void => {
    const source = `roster:${s.id}:${reason}:${String(now)}`;
    for (const m of db.t.members.values())
      if (
        m.tenantId === s.tenantId &&
        manager(m.tenantId, m.personId) &&
        !db.t.notifications.some(n => n.personId === m.personId && n.source === source)
      )
        db.t.notifications.push({
          id: `nt_ra_${sha256Hex(`${s.id}:${m.personId}:${reason}:${String(now)}`).slice(0, 32)}`,
          personId: m.personId,
          tenantId: s.tenantId,
          kind: 'roster.attention',
          params: { sourceId: s.id, reason },
          source,
          createdBy: s.connectedBy,
          createdAt: now,
          readAt: null,
        });
  };
  const nextAt = (s: RosterSource): number => Math.max(s.lastSyncAt ?? 0, s.lastTriedAt ?? 0) + rosterWaitMs(s.everyHours ?? 0, s.failures);
  return {
    due(now, limit) {
      const scheduled = [...db.t.rosterSources.values()].filter(s => s.status === 'active' && s.everyHours !== null && ssoOn(s.tenantId));
      // a source whose manager left says so, once, and the managers are told (inst.roster_due; S1-R2-04)
      for (const s of scheduled)
        if (!manager(s.tenantId, s.connectedBy) && s.lastError !== 'manager_left') {
          const next = { ...s, lastError: 'manager_left', updatedAt: now, revision: s.revision + 1 };
          db.t.rosterSources.set(s.id, next);
          tell(next, 'manager_left', now);
        }
      return Promise.resolve(
        scheduled
          .map(s => db.t.rosterSources.get(s.id) ?? s)
          .filter(s => nextAt(s) <= now && manager(s.tenantId, s.connectedBy))
          .sort((a, b) => nextAt(a) - nextAt(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .slice(0, Math.max(1, Math.min(limit, 100)))
          .map(s => ({ tenantId: s.tenantId, sourceId: s.id, connectedBy: s.connectedBy })),
      );
    },
    failed(tenantId, sourceId, now, error) {
      const s = db.t.rosterSources.get(sourceId);
      if (s && s.tenantId === tenantId) {
        const failures = s.failures + 1;
        const pause = failures >= ROSTER_LIMITS.maxSyncFailures;
        const next: RosterSource = {
          ...s,
          lastTriedAt: now,
          lastError: error.slice(0, 80),
          failures,
          status: pause ? 'paused' : s.status,
          pausedBy: pause ? 'failures' : s.pausedBy,
          updatedAt: now,
          revision: s.revision + 1,
        };
        db.t.rosterSources.set(sourceId, next);
        if (next.status === 'paused') tell(next, 'paused', now);
        else if (failures === 1) tell(next, 'failing', now);
      }
      return Promise.resolve();
    },
  };
}

/**
 * The closed part of a map one SCIM change can touch, as RosterStore.mapSlice and inst.external_ids in the Postgres
 * adapter: the people asked for (by id or address) with their enrolments and guardian links, the classes asked for with
 * their enrolments, then the entries of the classes and people those name.
 */
export function sliceOf(all: readonly ExternalIdEntry[], want: MapWant): ExternalIdEntry[] {
  const part = (e: ExternalIdEntry, i: 0 | 1): string => e.externalId.split('|')[i] ?? '';
  const emails = new Set(want.emails);
  const people = new Set(want.people);
  for (const e of all) if (e.kind === 'person' && e.values['email'] && emails.has(e.values['email'])) people.add(e.externalId);
  const classes = new Set(want.classes);
  const links = all.filter(
    e =>
      (e.kind === 'enrolment' && (people.has(part(e, 1)) || classes.has(part(e, 0)))) ||
      (e.kind === 'guardian' && (people.has(part(e, 0)) || people.has(part(e, 1)))),
  );
  const named = { people: new Set(people), classes: new Set(classes) };
  for (const e of links) {
    if (e.kind === 'enrolment') named.classes.add(part(e, 0));
    named.people.add(part(e, 1));
    if (e.kind === 'guardian') named.people.add(part(e, 0));
  }
  return [
    ...all.filter(e => (e.kind === 'person' && named.people.has(e.externalId)) || (e.kind === 'class' && named.classes.has(e.externalId))),
    ...links,
  ];
}
