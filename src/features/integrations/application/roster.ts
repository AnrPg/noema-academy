/**
 * Roster import and sources that keep in sync on the operation bus (plan S1-SSO, docs/adr/079): integ.connect_roster_source,
 * preview_roster_import, apply_roster_import, get_import_report, get_sync_status, sync_roster and sync_oneroster, the
 * worker's scheduled syncs (syncDue) and the runs a SCIM client's requests make (scim.ts). Every call runs as a manager
 * of the tenant in units of work, so row-level security applies and a change commits with its event (ADR 013) and its
 * audit entry.
 *
 *  · Preview, then apply. A preview reads the source through its connector (the anti-corruption layer of its standard),
 *    cleans the roster, plans it against the source's ExternalIdMap and keeps both as a run. Apply plans the run's roster
 *    again and goes on only when the plan is the one shown (its digest), so a person always saw what changes before it
 *    does; a second import of the same data plans nothing and changes nothing.
 *  · Accounts first, outside the unit of work: every person the plan adds or brings back gets an account of Supabase Auth
 *    (AuthAdmin.ensureAccount, the same address the same account); a child with no address gets one at NO_MAIL_DOMAIN.
 *    Then, in one unit of work: class spaces (and class units under the source's unit), memberships, enrolments with no
 *    invitation, guardians as relations, and the map. What the source removes ends only what it made itself.
 *  · A sync of a remote source applies by itself when the source allows it and its plan does not remove too much
 *    (SYNC_HOLD); otherwise the run waits for a person, held.
 *  · The tenant's switch `sso` (docs/adr/016): off, every one of these is refused with the reason switched_off, the worker
 *    syncs nothing and the data stays.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { MANAGERS, holds, type Role, type Tenant } from '../../../contracts/tenancy.ts';
import {
  NO_MAIL_DOMAIN,
  REMOTE_ROSTER_KINDS,
  ROSTER_LIMITS,
  rosterWaitMs,
  type ExternalIdEntry,
  type PlannedChange,
  type Roster,
  type RosterKind,
  type RosterRule,
  type RosterRun,
  type RosterSource,
  type RunTrigger,
  type SourceSettings,
} from '../../../contracts/roster.ts';
import type { SsoRule } from '../../../contracts/sso.ts';
import { recordContext, ROSTER_END_REASON } from '../../../contracts/enrolment.ts';
import type { FieldCipher } from '../../../ports/field-cipher.ts';
import type { ConnectorInput, DueSource, MapWant, RosterConnector, RosterDue } from '../../../ports/roster.ts';
import type { AuthAdmin, SecretBox } from '../../../ports/sso.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { clean, holdReason, personLabel, plan, recordsOf, tooLarge, tooMany, type Record_ } from '../domain/roster-plan.ts';

export interface RosterDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly connector: RosterConnector;
  /** Supabase Auth's admin API: an account for each person a source brings */
  readonly auth: AuthAdmin;
  /** seals a remote source's secret (null: NOEMA_SECRETS_KEY unset, and no secret is kept) */
  readonly secrets: SecretBox | null;
  /**
   * seals the reason of an enrolment a source ends, in its line of history (S1-ENR's FieldCipher, NOEMA_RECORD_KEYS);
   * null: not configured, and a run that would end an enrolment is refused (no_key)
   */
  readonly cipher: FieldCipher | null;
}

/** Who a run acts for: a manager, by a call or by the source's schedule (its connectedBy). */
export interface Caller {
  readonly person: string;
  readonly correlationId?: string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const rosterRule = (r: RosterRule | SsoRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const mapKey = (kind: string, externalId: string): string => `${kind}\u0000${externalId}`;
const isRemote = (k: RosterKind): boolean => REMOTE_ROSTER_KINDS.includes(k);
/** a run that would end an enrolment needs the key that seals its line of history (S1-ENR, docs/adr/077) */
const noKey = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'the key that seals learners’ records is not configured on this server', {
    params: { rule: 'no_key', dependency: 'record_keys' },
  });
/** a plan that may end an enrolment: one the source made (removed, or ended and made again when it changed), or a
 *  person's whose membership it ends */
const endsEnrolments = (changes: readonly PlannedChange[]): boolean =>
  changes.some(
    c => (c.kind === 'enrolment' && (c.action === 'remove' || c.action === 'update')) || (c.kind === 'person' && c.action === 'remove'),
  );

/** The address of a person the source gives none (a young child): one that never receives mail. */
export const noMailAddress = (tenantId: string, sourceId: string, externalId: string): string =>
  `${sha256Hex(`${tenantId}|${sourceId}|${externalId}`).slice(0, 32)}@${NO_MAIL_DOMAIN}`;

export const runView = (
  r: RosterRun,
  extra: { changes?: readonly PlannedChange[]; nextOffset?: number } = {},
): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  sourceId: r.sourceId,
  trigger: r.trigger,
  status: r.status,
  digest: r.digest,
  counts: r.counts,
  problems: r.problems.slice(0, ROSTER_LIMITS.maxReportPage),
  ...(r.heldFor !== null ? { heldFor: r.heldFor } : {}),
  createdAt: iso(r.createdAt),
  ...(r.appliedAt !== null ? { appliedAt: iso(r.appliedAt) } : {}),
  ...(r.status === 'previewed' || r.status === 'held' ? { expiresAt: iso(r.createdAt + ROSTER_LIMITS.previewMs) } : {}),
  ...(extra.changes
    ? {
        changes: extra.changes.map(c => ({
          kind: c.kind,
          action: c.action,
          externalId: c.externalId,
          ...(c.internalId !== null ? { internalId: c.internalId } : {}),
          label: c.label,
          ...(c.fields ? { fields: c.fields } : {}),
        })),
      }
    : {}),
  ...(extra.nextOffset !== undefined ? { nextOffset: extra.nextOffset } : {}),
});

const settingsView = (s: SourceSettings): Record<string, unknown> => {
  switch (s.kind) {
    case 'oneroster_rest':
      return { baseUrl: s.baseUrl, tokenUrl: s.tokenUrl, clientId: s.clientId };
    case 'google_classroom':
      return s.domain !== null ? { domain: s.domain } : {};
    case 'ms_sds':
      return { directoryTenant: s.directoryTenant, clientId: s.clientId };
    case 'scim':
      return { connectionId: s.connectionId };
    default:
      return {};
  }
};

export const sourceView = (s: RosterSource, runs: readonly RosterRun[] = []): Record<string, unknown> => {
  const last = runs.find(r => r.id === s.lastRunId) ?? runs[0];
  const waiting = runs.filter(r => r.status === 'previewed' || r.status === 'held');
  return {
    id: s.id,
    tenantId: s.tenantId,
    kind: s.kind,
    name: s.name,
    status: s.status,
    ...settingsView(s.settings),
    secretKept: s.secretSealed !== null,
    ...(s.parentUnitId !== null ? { parentUnitId: s.parentUnitId } : {}),
    ...(s.everyHours !== null ? { everyHours: s.everyHours } : {}),
    autoApply: s.autoApply,
    ...(s.lastSyncAt !== null ? { lastSyncAt: iso(s.lastSyncAt) } : {}),
    // the last try apart from the last sync that went through, and the next try after the failures' wait (S1-R2-04)
    ...(s.lastTriedAt !== null ? { lastTriedAt: iso(s.lastTriedAt) } : {}),
    ...(s.everyHours !== null && s.status === 'active' && s.lastError !== 'manager_left'
      ? { nextSyncAt: iso(Math.max(s.lastSyncAt ?? s.createdAt, s.lastTriedAt ?? 0) + rosterWaitMs(s.everyHours, s.failures)) }
      : {}),
    ...(s.lastError !== null ? { lastError: s.lastError } : {}),
    ...(s.status === 'paused' ? { pausedBy: s.pausedBy ?? 'manager' } : {}),
    failures: s.failures,
    ...(last ? { lastRun: runView(last) } : {}),
    waiting: waiting.map(r => runView(r)),
    revision: s.revision,
  };
};

/** A person's fields as a record of the roster gives them, for the account and the membership. */
interface PersonInput {
  readonly externalId: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
}

/** the roster after a change a client pushes, or why the client is refused */
export type Pushed<F> = { readonly roster: Roster } | { readonly refused: F };
/** a pushed change: refused, or applied (`run` null: nothing changed) with the map after it */
export type Applied<F> =
  | { readonly refused: F }
  | {
      readonly run: RosterRun | null;
      readonly map: readonly ExternalIdEntry[];
      readonly events: string[];
      /** the people of the roster the tenant's suppression list holds (S1-R2-06), by external id */
      readonly held: readonly string[];
    };

export interface RosterService {
  /** A roster read now, planned against the map and kept as a run (`status`: previewed, or held for a sync). */
  previewRoster(
    c: Caller,
    tenantId: string,
    source: RosterSource,
    roster: Roster,
    trigger: RunTrigger,
    event: string | null,
  ): Promise<Result<{ run: RosterRun; events: string[] }>>;
  /** Apply a kept run as it was planned (its digest), with `event` as the event of the apply. */
  applyRun(
    c: Caller,
    tenantId: string,
    runId: string,
    digest: string,
    event: string,
  ): Promise<Result<{ run: RosterRun; events: string[] }>>;
  /**
   * A change a client pushes (SCIM): `make` gives the roster after it from the map in force, or why the client is refused;
   * planned and applied at once, the source held meanwhile. `run` null: nothing changed. `map` is the map after it.
   */
  applyNow<F>(
    c: Caller,
    tenantId: string,
    sourceId: string,
    make: (map: readonly ExternalIdEntry[]) => Pushed<F>,
    event: string,
    /** the entries the change names: `make` gets only the part of the map they touch (RosterStore.mapSlice), not all of it */
    want?: MapWant,
  ): Promise<Result<Applied<F>>>;
  /** Read a source, plan, and apply it when it may (a sync); `event` names what the sync emits. */
  syncSource(
    c: Caller,
    tenantId: string,
    sourceId: string,
    input: Omit<ConnectorInput, 'secret'>,
    event: string,
  ): Promise<Result<{ run: RosterRun; events: string[] }>>;
}

export function rosterService(d: RosterDeps): RosterService {
  const event = (c: Caller, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/integ',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(c.correlationId ? { correlationid: c.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, e: CloudEvent): Promise<string[]> => {
    await tx.outbox.append([e]);
    return [e.id];
  };
  const auditOf = (c: Caller): CallContext => ({
    principal: { id: c.person, kind: 'learner', scopes: [] },
    ...(c.correlationId ? { correlationId: c.correlationId } : {}),
  });
  const runEvent = (c: Caller, type: string, r: RosterRun): CloudEvent =>
    event(c, type, r.id, r.tenantId, {
      tenantId: r.tenantId,
      sourceId: r.sourceId,
      runId: r.id,
      status: r.status,
      counts: r.counts,
      ...(type === 'noema.integ.RosterSynced.v1' ? { trigger: r.trigger } : {}),
    });

  /** a manager of the tenant, the switch on, not being erased */
  const gate = async (tx: TenancyTx, c: Caller, op: string, tenantId: string, write: boolean): Promise<Result<Tenant>> => {
    const now = d.now();
    const allowed = await check(tx, c.person, 'tenant.update', { tenantId }, { now }, 'tenant', c.correlationId);
    if (!allowed.ok) return allowed;
    if (!(await featureOn(tx, tenantId, 'sso'))) {
      await tx.audit.append(
        { tenantId, action: op, target: null, outcome: 'denied', reasons: ['switched_off'], correlationId: c.correlationId ?? null },
        now,
      );
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) return err(rosterRule('erasing'));
    return ok(allowed.value.tenant as Tenant);
  };

  /** the people of a roster the tenant's suppression list holds (S1-06, S1-R2-06), by their external id */
  const onListOf = async (tx: TenancyTx, tenantId: string, sourceId: string, roster: Roster, now: number) =>
    new Set(
      await tx.roster.held(
        tenantId,
        sourceId,
        roster.people.map(p => ({ externalId: p.externalId, email: p.email ?? null })),
        now,
      ),
    );

  /** the plan of a roster now, against the source's map and the tenant's suppression list */
  const planNow = async (tx: TenancyTx, tenantId: string, sourceId: string, roster: Roster) => {
    const map = await tx.roster.map(tenantId, sourceId);
    return { map, plan: plan(roster, map, await onListOf(tx, tenantId, sourceId, roster, d.now())) };
  };

  const previewRoster: RosterService['previewRoster'] = async (c, tenantId, source, raw, trigger, eventType) => {
    const roster = clean(raw);
    if (tooLarge(roster)) return err(rosterRule('too_large', { max: ROSTER_LIMITS.maxPeople }));
    return d.transact(c.person, async tx => {
      const op = 'integ.preview_roster_import';
      const g = await gate(tx, c, op, tenantId, true);
      if (!g.ok) return g;
      const now = d.now();
      const { map, plan: p } = await planNow(tx, tenantId, source.id, roster);
      const held = trigger === 'sync' ? holdReason(p, map) : null;
      const run: RosterRun = {
        id: safeId('rrun_', d.newId()),
        tenantId,
        sourceId: source.id,
        trigger,
        status: held ? 'held' : 'previewed',
        roster,
        digest: p.digest,
        counts: p.counts,
        problems: roster.problems,
        heldFor: held,
        createdBy: c.person,
        createdAt: now,
        appliedBy: null,
        appliedAt: null,
      };
      await tx.roster.saveRun(run, p.changes);
      await audited(tx, auditOf(c), now, tenantId, op, run.id, [trigger]);
      const events = eventType ? await emit(tx, runEvent(c, eventType, run)) : [];
      return ok({ run, events });
    });
  };

  const applyRun: RosterService['applyRun'] = async (c, tenantId, runId, digest, eventType) => {
    const op = 'integ.apply_roster_import';
    // 1. the run, its plan as shown, and the accounts it needs (read in one unit of work)
    const first = await d.transact(
      c.person,
      async (tx): Promise<Result<{ run: RosterRun; source: RosterSource; people: PersonInput[] }>> => {
        const g = await gate(tx, c, op, tenantId, true);
        if (!g.ok) return g;
        const run = await tx.roster.run(tenantId, runId);
        if (!run) return err(notFound('roster_run', runId));
        if (run.status !== 'previewed' && run.status !== 'held') return err(rosterRule('run_closed', { status: run.status }));
        if (run.createdAt + ROSTER_LIMITS.previewMs < d.now()) return err(rosterRule('run_expired'));
        if (!(await tx.consent.dpa(tenantId))) return err(rosterRule('no_dpa'));
        const source = await tx.roster.source(tenantId, run.sourceId);
        if (!source || !run.roster) return err(notFound('roster_source', run.sourceId));
        const { plan: p } = await planNow(tx, tenantId, source.id, run.roster);
        if (p.digest !== digest || p.digest !== run.digest) return err(rosterRule('plan_changed'));
        if (!d.cipher && endsEnrolments(p.changes)) return err(noKey());
        const byId = new Map(run.roster.people.map(x => [x.externalId, x]));
        const people = p.changes
          .filter(x => x.kind === 'person' && (x.action === 'add' || x.action === 'restore'))
          .map(x => byId.get(x.externalId))
          .filter((x): x is NonNullable<typeof x> => x !== undefined)
          .map(x => ({
            externalId: x.externalId,
            email: x.email ?? noMailAddress(tenantId, source.id, x.externalId),
            name: personLabel(x),
            role: x.role,
          }));
        const tenant = g.value;
        if (people.length && (await tx.tenancy.countMembers(tenantId)) + people.length > tenant.maxMembers)
          return err(rosterRule('too_many_members', { max: tenant.maxMembers }));
        return ok({ run, source, people });
      },
    );
    if (!first.ok) return first;
    // 2. accounts, outside any unit of work (idempotent: the same address is the same account)
    const accounts = new Map<string, string>();
    try {
      for (const p of first.value.people)
        accounts.set(p.externalId, (await d.auth.ensureAccount({ email: p.email, name: p.name })).personId);
    } catch (e) {
      return err(NoemaError.from(e));
    }
    // 3. the plan again, the same, then every change and the map in one unit of work (a refusal half-way, or a source that
    //    moved on meanwhile, is thrown: nothing of the change is kept; phase-4 review S1-05)
    return rolledBack(() =>
      d.transact(c.person, async tx => {
        const g = await gate(tx, c, op, tenantId, true);
        if (!g.ok) return g;
        const run = await tx.roster.run(tenantId, runId);
        if (!run?.roster || (run.status !== 'previewed' && run.status !== 'held')) return err(rosterRule('run_closed'));
        const source = await tx.roster.source(tenantId, run.sourceId);
        if (!source) return err(notFound('roster_source', run.sourceId));
        const { map, plan: p } = await planNow(tx, tenantId, source.id, run.roster);
        if (p.digest !== digest) return err(rosterRule('plan_changed'));
        const now = d.now();
        const entries = await carryOut(tx, c, g.value, source, run.roster, p.changes, map, accounts, now);
        if (!entries.ok) throw entries.error;
        await tx.roster.saveEntries(entries.value);
        const done: RosterRun = { ...run, status: 'applied', roster: null, appliedBy: c.person, appliedAt: now };
        await tx.roster.saveRun(done);
        await sourceApplied(tx, source, run.id, now);
        await audited(tx, auditOf(c), now, tenantId, op, run.id, [run.trigger]);
        const events = await emit(tx, runEvent(c, eventType, done));
        return ok({ run: done, events });
      }),
    );
  };

  /** the source after a run applied: its last run and sync now, no error; thrown when it moved on meanwhile (S1-05) */
  const sourceApplied = async (tx: TenancyTx, source: RosterSource, runId: string, now: number): Promise<void> => {
    const next: RosterSource = {
      ...source,
      lastRunId: runId,
      lastSyncAt: now,
      lastTriedAt: now,
      lastError: null,
      failures: 0,
      updatedAt: now,
      revision: source.revision + 1,
    };
    if (!(await tx.roster.saveSource(next, source.revision))) throw stale(source.revision);
  };

  /**
   * A change a client pushes (SCIM), planned and applied at once (phase-4 review S1-05, S1-09). `make` is the roster after
   * the change, from the map in force: it runs twice, first to know the accounts the change needs (made outside any unit
   * of work), then in the unit of work that applies it, holding the source (RosterStore.lockSource) on the map the last
   * change left, so changes that arrive together go one after the other and none undoes another. The run keeps the
   * changes, not the roster (nobody applies it later), and only the entries a change touched are written. A change that
   * changes nothing leaves no run. With `want` (what the change names) `make` gets, and the plan covers, only the part of
   * the map the change can touch (RosterStore.mapSlice), so a request's work grows with what it changes, not with the
   * roster (phase-4 review S1-R2-12); the whole map's size still keeps ROSTER_LIMITS. `map` after it is that part.
   */
  async function applyNow<F>(
    c: Caller,
    tenantId: string,
    sourceId: string,
    make: (map: readonly ExternalIdEntry[]) => Pushed<F>,
    eventType: string,
    want?: MapWant,
  ): Promise<Result<Applied<F>>> {
    const op = 'integ.apply_roster_import';
    type Made =
      | {
          readonly roster: Roster;
          readonly people: PersonInput[];
          readonly map: readonly ExternalIdEntry[];
          readonly onList: ReadonlySet<string>;
        }
      | { readonly refused: F };
    const planOf = async (tx: TenancyTx, source: RosterSource): Promise<Result<Made>> => {
      const map = want ? await tx.roster.mapSlice(tenantId, source.id, want) : await tx.roster.map(tenantId, source.id);
      const r = make(map);
      if ('refused' in r) return ok({ refused: r.refused });
      const roster = clean(r.roster);
      if (want ? await tooLargeAfter(tx, source.id, map, roster) : tooLarge(roster))
        return err(rosterRule('too_large', { max: ROSTER_LIMITS.maxPeople }));
      const byId = new Map(roster.people.map(x => [x.externalId, x]));
      const onList = await onListOf(tx, tenantId, source.id, roster, d.now());
      const people = plan(roster, map, onList)
        .changes.filter(x => x.kind === 'person' && (x.action === 'add' || x.action === 'restore'))
        .map(x => byId.get(x.externalId))
        .filter((x): x is NonNullable<typeof x> => x !== undefined)
        .map(x => ({
          externalId: x.externalId,
          email: x.email ?? noMailAddress(tenantId, source.id, x.externalId),
          name: personLabel(x),
          role: x.role,
        }));
      return ok({ roster, people, map, onList });
    };
    /** whether the whole map is past the limits after a change planned on a part of it: the map's size, less that part's, plus the change's */
    const tooLargeAfter = async (tx: TenancyTx, id: string, part: readonly ExternalIdEntry[], roster: Roster): Promise<boolean> => {
      const live = (k: ExternalIdEntry['kind']): number => part.filter(e => e.kind === k && e.state === 'active').length;
      const grow = {
        people: roster.people.length - live('person'),
        classes: roster.classes.length - live('class'),
        enrolments: roster.enrolments.length - live('enrolment'),
      };
      if (grow.people <= 0 && grow.classes <= 0 && grow.enrolments <= 0) return tooLarge(roster);
      const size = await tx.roster.mapSize(tenantId, id);
      return tooMany({
        people: size.people + grow.people,
        classes: size.classes + grow.classes,
        enrolments: size.enrolments + grow.enrolments,
      });
    };
    const sourceOk = async (tx: TenancyTx): Promise<Result<{ tenant: Tenant; source: RosterSource }>> => {
      const g = await gate(tx, c, op, tenantId, true);
      if (!g.ok) return g;
      if (!(await tx.consent.dpa(tenantId))) return err(rosterRule('no_dpa'));
      const source = await tx.roster.source(tenantId, sourceId);
      if (!source) return err(notFound('roster_source', sourceId));
      if (source.status !== 'active') return err(rosterRule('source_paused'));
      return ok({ tenant: g.value, source });
    };
    // 1. what the change needs: the accounts of the people it adds or brings back
    const first = await d.transact(c.person, async tx => {
      const s = await sourceOk(tx);
      if (!s.ok) return s;
      return planOf(tx, s.value.source);
    });
    if (!first.ok) return first;
    if ('refused' in first.value) return ok({ refused: first.value.refused });
    const accounts = new Map<string, string>();
    try {
      for (const p of first.value.people)
        accounts.set(p.externalId, (await d.auth.ensureAccount({ email: p.email, name: p.name })).personId);
    } catch (e) {
      return err(NoemaError.from(e));
    }
    // 2. the change, on the map in force, holding the source
    return rolledBack(() =>
      d.transact(c.person, async (tx): Promise<Result<Applied<F>>> => {
        await tx.roster.lockSource(tenantId, sourceId);
        const s = await sourceOk(tx);
        if (!s.ok) return s;
        const { tenant, source } = s.value;
        const now = d.now();
        const again = await planOf(tx, source);
        if (!again.ok) return again;
        if ('refused' in again.value) return ok({ refused: again.value.refused });
        const { roster, people, map, onList } = again.value;
        // a person another change brought meanwhile has no account made for it: the client asks again (S1-05)
        if (people.some(p => !accounts.has(p.externalId))) throw rosterRule('plan_changed');
        const p = plan(roster, map, onList);
        if (!p.changes.length) return ok({ run: null, map, events: [], held: [...onList] });
        if (!d.cipher && endsEnrolments(p.changes)) throw noKey();
        if (people.length && (await tx.tenancy.countMembers(tenantId)) + people.length > tenant.maxMembers)
          throw rosterRule('too_many_members', { max: tenant.maxMembers });
        const run: RosterRun = {
          id: safeId('rrun_', d.newId()),
          tenantId,
          sourceId,
          trigger: 'scim',
          status: 'applied',
          roster: null,
          digest: p.digest,
          counts: p.counts,
          problems: roster.problems,
          heldFor: null,
          createdBy: c.person,
          createdAt: now,
          appliedBy: c.person,
          appliedAt: now,
        };
        await tx.roster.saveRun(run, p.changes);
        const entries = await carryOut(tx, c, tenant, source, roster, p.changes, map, accounts, now);
        if (!entries.ok) throw entries.error;
        await tx.roster.saveEntries(entries.value);
        await sourceApplied(tx, source, run.id, now);
        await audited(tx, auditOf(c), now, tenantId, op, run.id, ['scim']);
        const events = await emit(tx, runEvent(c, eventType, run));
        const touched = new Map(entries.value.map(e => [mapKey(e.kind, e.externalId), e]));
        const after = [...map.filter(e => !touched.has(mapKey(e.kind, e.externalId))), ...touched.values()];
        return ok({ run, map: after, events, held: [...onList] });
      }),
    );
  }

  /** every change of the plan, in its order; the map's new entries */
  async function carryOut(
    tx: TenancyTx,
    c: Caller,
    tenant: Tenant,
    source: RosterSource,
    roster: Roster,
    changes: readonly PlannedChange[],
    map: readonly ExternalIdEntry[],
    accounts: ReadonlyMap<string, string>,
    now: number,
  ): Promise<Result<ExternalIdEntry[]>> {
    const entries = new Map(map.map(e => [mapKey(e.kind, e.externalId), e]));
    const records = new Map<string, Record_>(recordsOf(roster).map(r => [mapKey(r.kind, r.externalId), r]));
    const out: ExternalIdEntry[] = [];
    const parent =
      source.parentUnitId !== null && tenant.structure === 'units' ? await tx.school.unit(tenant.id, source.parentUnitId) : null;
    const put = (x: Omit<ExternalIdEntry, 'tenantId' | 'sourceId' | 'updatedAt'>): void => {
      const e: ExternalIdEntry = { ...x, tenantId: tenant.id, sourceId: source.id, updatedAt: now };
      entries.set(mapKey(e.kind, e.externalId), e);
      out.push(e);
    };
    /** an enrolment the source made ends (withdrawn) with its line of history: the reason roster_sync, sealed */
    const endEnrolment = async (id: string): Promise<boolean> => {
      if (!d.cipher) throw noKey();
      const changeId = safeId('ec_', d.newId());
      const reasonSealed = await d.cipher.seal(JSON.stringify(ROSTER_END_REASON), recordContext(tenant.id, changeId, 'reason'));
      return tx.roster.endEnrolment(tenant.id, id, now, { changeId, reasonSealed, changedBy: c.person });
    };
    const idOf = (kind: 'person' | 'class', ext: string): string | null => {
      const e = entries.get(mapKey(kind, ext));
      return e && e.state === 'active' ? e.internalId : null;
    };
    for (const ch of changes) {
      // a held change waits for a manager to readmit the person (S1-06): nothing of it is carried out
      if (ch.action === 'held') continue;
      const was = entries.get(mapKey(ch.kind, ch.externalId));
      const rec = records.get(mapKey(ch.kind, ch.externalId));
      const keep = (state: 'active' | 'removed', internalId: string, personId: string | null, created: boolean): void => {
        put({
          kind: ch.kind,
          externalId: ch.externalId,
          internalId,
          personId,
          values: rec?.values ?? was?.values ?? {},
          state,
          created,
          label: rec?.label ?? was?.label ?? ch.label,
        });
      };
      if (ch.kind === 'class') {
        if (ch.action === 'add') {
          const id = safeId('cl_', d.newId());
          await tx.classroom.createSpace({
            id,
            tenantId: tenant.id,
            title: rec?.values['title'] ?? ch.label,
            // placed in the tree below by SchoolStore.createUnit, which sets the class's unit (S1-CLS)
            unitId: null,
            createdBy: c.person,
            createdAt: now,
          });
          if (parent?.status === 'active')
            await tx.school.createUnit({
              id: safeId('ou_', d.newId()),
              tenantId: tenant.id,
              parentId: parent.id,
              kind: 'class',
              name: (rec?.values['title'] ?? ch.label).slice(0, 120),
              code: null,
              classId: id,
              status: 'active',
              createdBy: c.person,
              createdAt: now,
              archivedAt: null,
              updatedAt: now,
              revision: 1,
            });
          keep('active', id, null, true);
        } else if (was) keep(ch.action === 'remove' ? 'removed' : 'active', was.internalId, null, was.created);
        continue;
      }
      if (ch.kind === 'person') {
        const role = (rec?.values['role'] ?? was?.values['role'] ?? 'learner') as Role;
        if (ch.action === 'add' || ch.action === 'restore') {
          const personId = accounts.get(ch.externalId) ?? was?.internalId;
          if (!personId) return err(rosterRule('plan_changed'));
          const m = await tx.tenancy.member(tenant.id, personId);
          let created = was?.created ?? false;
          if (!m) {
            await tx.tenancy.addMembership({
              tenantId: tenant.id,
              personId,
              roles: [role],
              status: 'active',
              createdAt: now,
              updatedAt: now,
            });
            created = true;
          } else if (m.status === 'ended') {
            if (!(await tx.roster.activateMembership(tenant.id, personId, [role], now))) return err(rosterRule('membership_ended'));
            created = true;
          } else if (!m.roles.includes(role)) await tx.tenancy.setRoles(tenant.id, personId, [...m.roles, role], now);
          keep('active', personId, personId, created);
        } else if (ch.action === 'update' && was) {
          const from = was.values['role'] as Role | undefined;
          const m = await tx.tenancy.member(tenant.id, was.internalId);
          if (from && from !== role && m && m.status !== 'ended') {
            const roles = m.roles.filter(r => r !== from || MANAGERS.includes(r));
            await tx.tenancy.setRoles(tenant.id, was.internalId, roles.includes(role) ? roles : [...roles, role], now);
          }
          keep('active', was.internalId, was.internalId, was.created);
        } else if (ch.action === 'remove' && was) {
          // only a membership the source made ends; one the school made by hand stays
          if (was.created) {
            const m = await tx.tenancy.member(tenant.id, was.internalId);
            if (m && m.status !== 'ended' && !holds(m, ['owner'])) {
              // the person's enrolments end first, each with its line of history (ending the membership would end them
              // without one)
              for (const e of await tx.enrolment.enrolmentsOf(tenant.id, was.internalId)) if (e.until === null) await endEnrolment(e.id);
              await tx.tenancy.endMembership(tenant.id, was.internalId, now);
            }
          }
          keep('removed', was.internalId, was.internalId, was.created);
        }
        continue;
      }
      const [a = '', b = ''] = ch.externalId.split('|');
      if (ch.kind === 'enrolment') {
        const role = rec?.values['role'] === 'teacher' ? ('teacher' as const) : ('learner' as const);
        const enrol = async (): Promise<{ id: string; created: boolean } | null> => {
          const classId = idOf('class', a);
          const personId = idOf('person', b);
          if (!classId || !personId) return null;
          const already = (await tx.classroom.members(classId)).find(e => e.personId === personId && e.until === null && e.role === role);
          if (already) return { id: already.id, created: false };
          const id = safeId('en_', d.newId());
          await tx.roster.enrol({
            id,
            tenantId: tenant.id,
            personId,
            invitationId: null,
            role,
            classId,
            from: now,
            until: null,
            state: 'active',
            unitId: null,
            applicationId: null,
            previousId: null,
            suspendedUntil: null,
            revision: 1,
            updatedAt: now,
          });
          return { id, created: true };
        };
        const personOf = idOf('person', b) ?? was?.personId ?? null;
        if (ch.action === 'add' || ch.action === 'restore') {
          const e = await enrol();
          if (e) keep('active', e.id, personOf, e.created);
        } else if (ch.action === 'update' && was) {
          if (was.created) await endEnrolment(was.internalId);
          const e = await enrol();
          if (e) keep('active', e.id, personOf, e.created);
        } else if (ch.action === 'remove' && was) {
          if (was.created) await endEnrolment(was.internalId);
          keep('removed', was.internalId, was.personId, was.created);
        }
        continue;
      }
      // a guardian link: guardian_of from the guardian to the learner
      const guardian = idOf('person', a);
      const learner = idOf('person', b);
      if (ch.action === 'add' || ch.action === 'restore') {
        if (!guardian || !learner) continue;
        const r = await tx.access.addRelation({
          tenantId: tenant.id,
          subjectId: guardian,
          relation: 'guardian_of',
          objectId: learner,
          createdBy: c.person,
          createdAt: now,
        });
        keep('active', `${guardian}|${learner}`, learner, r.added || (was?.created ?? false));
      } else if (ch.action === 'remove' && was) {
        const [g = '', l = ''] = was.internalId.split('|');
        if (was.created) await tx.access.removeRelation(tenant.id, g, 'guardian_of', l);
        keep('removed', was.internalId, was.personId, was.created);
      } else if (was) keep('active', was.internalId, was.personId, was.created);
    }
    return ok(out);
  }

  const syncSource: RosterService['syncSource'] = async (c, tenantId, sourceId, input, eventType) => {
    // the source and its opened secret, as the manager
    const opened = await d.transact(c.person, async (tx): Promise<Result<{ source: RosterSource; secret: string | null }>> => {
      const g = await gate(tx, c, 'integ.sync_roster', tenantId, true);
      if (!g.ok) return g;
      const source = await tx.roster.source(tenantId, sourceId);
      if (!source) return err(notFound('roster_source', sourceId));
      if (source.status !== 'active') return err(rosterRule('source_paused'));
      if (!(await tx.consent.dpa(tenantId))) return err(rosterRule('no_dpa'));
      const secret = source.secretSealed && d.secrets ? await d.secrets.open(source.secretSealed) : null;
      if (isRemote(source.kind) && !secret) return err(rosterRule('secret_missing'));
      return ok({ source, secret });
    });
    if (!opened.ok) return opened;
    const { source, secret } = opened.value;
    const read = await d.connector.read(source, { ...input, secret });
    if (!read.ok) {
      // the source's failure is kept on it, so a manager sees it, then answered (the worker's pass also counts it in a
      // row: syncDue, RosterDue.failed)
      const code = String(read.error.params['rule'] ?? read.error.code).slice(0, 80);
      await d.transact(c.person, async tx => {
        const s = await tx.roster.source(tenantId, sourceId);
        if (s)
          await tx.roster.saveSource(
            { ...s, lastTriedAt: d.now(), lastError: code, revision: s.revision + 1, updatedAt: d.now() },
            s.revision,
          );
      });
      return read;
    }
    const pre = await previewRoster(c, tenantId, source, read.value, 'sync', null);
    if (!pre.ok) return pre;
    const run = pre.value.run;
    if (source.autoApply && run.status === 'previewed') {
      if (run.counts.add + run.counts.update + run.counts.remove + run.counts.restore === 0) {
        // nothing to change: the run is applied as it is (the map stays), so the next sync is due from now
        return d.transact(c.person, async tx => {
          const now = d.now();
          const done: RosterRun = { ...run, status: 'applied', roster: null, appliedBy: c.person, appliedAt: now };
          await tx.roster.saveRun(done);
          const s = await tx.roster.source(tenantId, sourceId);
          if (s)
            await tx.roster.saveSource(
              {
                ...s,
                lastRunId: run.id,
                lastSyncAt: now,
                lastTriedAt: now,
                lastError: null,
                failures: 0,
                updatedAt: now,
                revision: s.revision + 1,
              },
              s.revision,
            );
          return ok({ run: done, events: await emit(tx, runEvent(c, eventType, done)) });
        });
      }
      return applyRun(c, tenantId, run.id, run.digest, eventType);
    }
    // it waits for a person: the source's last sync is now, the run is there to apply
    return d.transact(c.person, async tx => {
      const now = d.now();
      const s = await tx.roster.source(tenantId, sourceId);
      if (s)
        await tx.roster.saveSource(
          {
            ...s,
            lastRunId: run.id,
            lastSyncAt: now,
            lastTriedAt: now,
            lastError: null,
            failures: 0,
            updatedAt: now,
            revision: s.revision + 1,
          },
          s.revision,
        );
      return ok({ run, events: await emit(tx, runEvent(c, eventType, run)) });
    });
  };

  return { previewRoster, applyRun, applyNow, syncSource };
}

/** a unit of work that throws a NoemaError to roll back, answered as that error */
async function rolledBack<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof NoemaError) return err(e);
    throw e;
  }
}

/** What went wrong with a source's sync, as the worker logs it (codes and ids only). */
export type SyncFailureLog = (s: DueSource, error: string) => void;

/**
 * The worker's pass: every source due a sync, as its manager; how many synced. Any failure — the connector, a refusal (the
 * switch, the manager's rights, a paused source, no DPA, no secret), the plan, the apply, a thrown error — is kept on its
 * source by the worker (RosterDue.failed: its time, so it waits its turn; its reason; one more in a row, and at
 * ROSTER_LIMITS.maxSyncFailures it is paused) and logged, so a source that fails every time never keeps the others
 * waiting (phase-4 review S1-03).
 */
export async function syncDue(
  service: RosterService,
  due: RosterDue,
  now: number,
  limit = 20,
  log: SyncFailureLog = () => undefined,
): Promise<number> {
  let n = 0;
  for (const s of await due.due(now, limit)) {
    const r = await syncOne(service, s).catch((e: unknown) => err(NoemaError.from(e)));
    if (r.ok) {
      n++;
      continue;
    }
    const code = String(r.error.params['rule'] ?? r.error.params['reason'] ?? r.error.code).slice(0, 80);
    log(s, code);
    await due.failed(s.tenantId, s.sourceId, now, code);
  }
  return n;
}

const syncOne = (service: RosterService, s: DueSource) =>
  service.syncSource({ person: s.connectedBy }, s.tenantId, s.sourceId, {}, 'noema.integ.RosterSynced.v1');

/** the setting fields of each kind of source, as connect_roster_source takes them */
interface ConnectInput {
  tenantId: string;
  sourceId?: string;
  revision?: number;
  kind: Exclude<RosterKind, 'scim'>;
  name: string;
  status?: 'active' | 'paused';
  baseUrl?: string;
  tokenUrl?: string;
  clientId?: string;
  directoryTenant?: string;
  domain?: string;
  secret?: string;
  parentUnitId?: string;
  everyHours?: number;
  autoApply?: boolean;
}

function settingsOf(i: ConnectInput, was: SourceSettings | null): Result<SourceSettings> {
  const missing = (field: string): Result<never> => err(rosterRule('source_kind', { field }));
  switch (i.kind) {
    case 'csv':
    case 'oneroster_csv':
      return ok({ kind: i.kind });
    case 'oneroster_rest': {
      const w = was?.kind === 'oneroster_rest' ? was : null;
      const baseUrl = i.baseUrl ?? w?.baseUrl;
      const tokenUrl = i.tokenUrl ?? w?.tokenUrl;
      const clientId = i.clientId ?? w?.clientId;
      if (!baseUrl) return missing('baseUrl');
      if (!tokenUrl) return missing('tokenUrl');
      if (!clientId) return missing('clientId');
      return ok({ kind: 'oneroster_rest', baseUrl, tokenUrl, clientId });
    }
    case 'google_classroom': {
      const w = was?.kind === 'google_classroom' ? was : null;
      return ok({ kind: 'google_classroom', domain: i.domain?.trim().toLowerCase() ?? w?.domain ?? null });
    }
    case 'ms_sds': {
      const w = was?.kind === 'ms_sds' ? was : null;
      const directoryTenant = i.directoryTenant ?? w?.directoryTenant;
      const clientId = i.clientId ?? w?.clientId;
      if (!directoryTenant) return missing('directoryTenant');
      if (!clientId) return missing('clientId');
      return ok({ kind: 'ms_sds', directoryTenant, clientId });
    }
  }
}

const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/**
 * Whether new settings would send the source's secret to another party: OneRoster's base or token address on another
 * origin, or Microsoft's directory (the token is asked of it) changed (phase-4 review S1-04).
 */
export function secretGoesElsewhere(was: SourceSettings, next: SourceSettings): boolean {
  if (was.kind === 'oneroster_rest' && next.kind === 'oneroster_rest')
    return originOf(was.baseUrl) !== originOf(next.baseUrl) || originOf(was.tokenUrl) !== originOf(next.tokenUrl);
  if (was.kind === 'ms_sds' && next.kind === 'ms_sds') return was.directoryTenant.toLowerCase() !== next.directoryTenant.toLowerCase();
  return false;
}

/** A Google service account's key: JSON with client_email, private_key and subject (the admin it acts for). */
const googleKeyOk = (secret: string): boolean => {
  try {
    const k = JSON.parse(secret) as Record<string, unknown>;
    return typeof k['client_email'] === 'string' && typeof k['private_key'] === 'string' && typeof k['subject'] === 'string';
  } catch {
    return false;
  }
};

export function handleRosterOperations(bus: OperationBus, d: RosterDeps): RosterService {
  const service = rosterService(d);
  const caller = (ctx: CallContext): Caller => ({
    person: ctx.principal.id,
    ...(ctx.correlationId ? { correlationId: ctx.correlationId } : {}),
  });
  const as = (r: Result<{ run: RosterRun; events: string[] }>): Result<{ data: unknown; events: string[] }> =>
    r.ok ? ok({ data: runView(r.value.run), events: r.value.events }) : err(r.error);
  const gateRead = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string): Promise<Result<Tenant>> => {
    const now = d.now();
    const allowed = await check(tx, ctx.principal.id, 'tenant.update', { tenantId }, { now }, 'tenant', ctx.correlationId);
    if (!allowed.ok) return allowed;
    if (!(await featureOn(tx, tenantId, 'sso'))) {
      await tx.audit.append(
        { tenantId, action: op, target: null, outcome: 'denied', reasons: ['switched_off'], correlationId: ctx.correlationId ?? null },
        now,
      );
      return err(switchedOff(op));
    }
    return ok(allowed.value.tenant as Tenant);
  };

  bus.handle('integ.connect_roster_source', async (input: ConnectInput, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const op = 'integ.connect_roster_source';
      const g = await gateRead(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      if (!(await tx.classroom.writable(input.tenantId))) return err(rosterRule('erasing'));
      const now = d.now();
      const was = input.sourceId !== undefined ? await tx.roster.source(input.tenantId, input.sourceId) : null;
      if (input.sourceId !== undefined && !was) return err(notFound('roster_source', input.sourceId));
      if (was && input.revision !== was.revision) return err(stale(was.revision));
      if (was && was.kind !== input.kind) return err(rosterRule('source_kind', { field: 'kind' }));
      if (!was && (await tx.roster.sources(input.tenantId)).length >= ROSTER_LIMITS.maxSources)
        return err(rosterRule('too_many_sources', { max: ROSTER_LIMITS.maxSources }));
      const settings = settingsOf(input, was?.settings ?? null);
      if (!settings.ok) return settings;
      const remote = isRemote(input.kind);
      if (!remote && (input.everyHours !== undefined || input.secret !== undefined))
        return err(rosterRule('source_kind', { field: input.everyHours !== undefined ? 'everyHours' : 'secret' }));
      let secretSealed = was?.secretSealed ?? null;
      if (input.secret !== undefined) {
        if (input.kind === 'google_classroom' && !googleKeyOk(input.secret)) return err(rosterRule('source_refused', { field: 'secret' }));
        if (!d.secrets) return err(rosterRule('secret_unsealable'));
        secretSealed = await d.secrets.seal(input.secret);
      }
      // the secret goes where the settings say: a source sent elsewhere gets it only given again (phase-4 review S1-04)
      if (was && input.secret === undefined && secretGoesElsewhere(was.settings, settings.value)) secretSealed = null;
      if (remote && !secretSealed) return err(rosterRule('secret_missing'));
      if (input.parentUnitId !== undefined) {
        const u = g.value.structure === 'units' ? await tx.school.unit(input.tenantId, input.parentUnitId) : null;
        if (!u || u.status !== 'active' || u.kind === 'class') return err(rosterRule('unit_unknown'));
      }
      const next: RosterSource = {
        id: was?.id ?? safeId('rsrc_', d.newId()),
        tenantId: input.tenantId,
        kind: input.kind,
        name: input.name.replace(/\s+/g, ' ').trim(),
        settings: settings.value,
        secretSealed,
        parentUnitId: input.parentUnitId ?? was?.parentUnitId ?? null,
        everyHours: remote ? (input.everyHours ?? was?.everyHours ?? null) : null,
        autoApply: input.autoApply ?? was?.autoApply ?? false,
        status: input.status ?? was?.status ?? 'active',
        connectedBy: person,
        createdAt: was?.createdAt ?? now,
        updatedAt: now,
        lastSyncAt: was?.lastSyncAt ?? null,
        lastRunId: was?.lastRunId ?? null,
        // the manager who changes it is its manager now: a source left by its manager works again (S1-R2-04)
        lastError: was?.lastError === 'manager_left' ? null : (was?.lastError ?? null),
        revision: (was?.revision ?? 0) + 1,
        // a manager's change starts the count of failed syncs again (a paused source is resumed here)
        failures: 0,
        lastTriedAt: was?.lastTriedAt ?? null,
        // who paused it: this manager when they pause it now, else as it was (S1-R2-04)
        pausedBy:
          (input.status ?? was?.status ?? 'active') === 'active'
            ? null
            : input.status === 'paused'
              ? 'manager'
              : (was?.pausedBy ?? 'manager'),
      };
      if (!(await tx.roster.saveSource(next, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
      await audited(tx, ctx, now, input.tenantId, op, next.id, [next.kind]);
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/integ',
        type: 'noema.integ.RosterSourceConnected.v1',
        subject: next.id,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: input.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: input.tenantId, sourceId: next.id, kind: next.kind, revision: next.revision },
      };
      await tx.outbox.append([e]);
      return ok({ data: sourceView(next, await tx.roster.runs(input.tenantId, next.id, 20)), events: [e.id] });
    });
  });

  /** the source a call names, read as the manager (the connector reads it after this unit of work) */
  const sourceOf = (ctx: CallContext, op: string, tenantId: string, sourceId: string) =>
    d.transact(ctx.principal.id, async (tx): Promise<Result<RosterSource>> => {
      const g = await gateRead(tx, ctx, op, tenantId);
      if (!g.ok) return g;
      const s = await tx.roster.source(tenantId, sourceId);
      return s ? ok(s) : err(notFound('roster_source', sourceId));
    });

  bus.handle(
    'integ.preview_roster_import',
    async (input: { tenantId: string; sourceId: string; csv?: string; files?: Record<string, string> }, ctx) => {
      const s = await sourceOf(ctx, 'integ.preview_roster_import', input.tenantId, input.sourceId);
      if (!s.ok) return s;
      const source = s.value;
      if (source.kind === 'scim') return err(rosterRule('source_kind'));
      let secret: string | null = null;
      if (isRemote(source.kind)) {
        secret = source.secretSealed && d.secrets ? await d.secrets.open(source.secretSealed) : null;
        if (!secret) return err(rosterRule('secret_missing'));
      }
      const read = await d.connector.read(source, {
        ...(input.csv !== undefined ? { csv: input.csv } : {}),
        ...(input.files !== undefined ? { files: input.files } : {}),
        secret,
      });
      if (!read.ok) return read;
      const r = await service.previewRoster(caller(ctx), input.tenantId, source, read.value, 'upload', 'noema.integ.RosterPreviewed.v1');
      if (!r.ok) return r;
      const changes = await d.transact(ctx.principal.id, tx =>
        tx.roster.changes(input.tenantId, r.value.run.id, 0, ROSTER_LIMITS.maxReportPage),
      );
      return ok({
        data: runView(r.value.run, { changes, ...(changes.length === ROSTER_LIMITS.maxReportPage ? { nextOffset: changes.length } : {}) }),
        events: r.value.events,
      });
    },
  );

  bus.handle('integ.apply_roster_import', async (input: { tenantId: string; runId: string; digest: string }, ctx) =>
    as(await service.applyRun(caller(ctx), input.tenantId, input.runId, input.digest, 'noema.integ.RosterImported.v1')),
  );

  // a person the school took out, whom a source still lists, comes back once a manager says so (phase-4 review S1-06)
  bus.handle('integ.readmit_roster_person', async (input: { tenantId: string; sourceId: string; externalId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'integ.readmit_roster_person';
      const g = await gateRead(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      if (!(await tx.classroom.writable(input.tenantId))) return err(rosterRule('erasing'));
      if (!(await tx.roster.source(input.tenantId, input.sourceId))) return err(notFound('roster_source', input.sourceId));
      const now = d.now();
      const data = { tenantId: input.tenantId, sourceId: input.sourceId, readmitted: false };
      if (!(await tx.roster.readmit(input.tenantId, input.sourceId, input.externalId))) return ok({ data, noop: true });
      await audited(tx, ctx, now, input.tenantId, op, input.sourceId);
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/integ',
        type: 'noema.integ.RosterPersonReadmitted.v1',
        subject: input.sourceId,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: input.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: input.tenantId, sourceId: input.sourceId },
      };
      await tx.outbox.append([e]);
      return ok({ data: { ...data, readmitted: true }, events: [e.id] });
    }),
  );

  bus.handle('integ.get_import_report', async (input: { tenantId: string; runId: string; offset?: number; limit?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gateRead(tx, ctx, 'integ.get_import_report', input.tenantId);
      if (!g.ok) return g;
      const run = await tx.roster.run(input.tenantId, input.runId);
      if (!run) return err(notFound('roster_run', input.runId));
      const offset = input.offset ?? 0;
      const limit = Math.min(input.limit ?? 100, ROSTER_LIMITS.maxReportPage);
      const changes = await tx.roster.changes(input.tenantId, run.id, offset, limit + 1);
      return ok({
        data: runView(run, { changes: changes.slice(0, limit), ...(changes.length > limit ? { nextOffset: offset + limit } : {}) }),
      });
    }),
  );

  bus.handle('integ.get_sync_status', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gateRead(tx, ctx, 'integ.get_sync_status', input.tenantId);
      if (!g.ok) return g;
      const sources = await tx.roster.sources(input.tenantId);
      const views = await Promise.all(sources.map(async s => sourceView(s, await tx.roster.runs(input.tenantId, s.id, 20))));
      return ok({ data: { tenantId: input.tenantId, sources: views } });
    }),
  );

  bus.handle('integ.sync_roster', async (input: { tenantId: string; sourceId: string }, ctx) => {
    const s = await sourceOf(ctx, 'integ.sync_roster', input.tenantId, input.sourceId);
    if (!s.ok) return s;
    if (!isRemote(s.value.kind)) return err(rosterRule('source_kind'));
    return as(await service.syncSource(caller(ctx), input.tenantId, input.sourceId, {}, 'noema.integ.RosterSynced.v1'));
  });

  bus.handle('integ.sync_oneroster', async (input: { tenantId: string; sourceId: string; files?: Record<string, string> }, ctx) => {
    const s = await sourceOf(ctx, 'integ.sync_oneroster', input.tenantId, input.sourceId);
    if (!s.ok) return s;
    if (s.value.kind !== 'oneroster_rest' && s.value.kind !== 'oneroster_csv') return err(rosterRule('source_kind'));
    if (s.value.kind === 'oneroster_csv' && input.files === undefined) return err(rosterRule('source_kind', { field: 'files' }));
    return as(
      await service.syncSource(
        caller(ctx),
        input.tenantId,
        input.sourceId,
        input.files !== undefined ? { files: input.files } : {},
        'noema.integ.OneRosterSynced.v1',
      ),
    );
  });

  return service;
}
