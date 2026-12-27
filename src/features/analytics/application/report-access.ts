/**
 * What the operations of S1-REP share (docs/adr/095): events, refusals, the gate of every call (a member of the tenant, the
 * feature's switch on, a person where one must act, a writer not being erased), and the scope of a report — a unit's
 * subtree (or the whole school) and a term of its calendar, read by whoever may: a manager anywhere; in a unit, a role
 * allowing `learner.view` (reports about learners) or `unit.manage` (the staff's workload) there or above.
 *
 * Extension point (LX-INST, S1-LRS): `reportScope` gives a report's classes, units, window and label after checking the
 * caller may read it; `reportKit` gives the gate, events and audited refusals with the rules of REPORTS_RULES.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import type { FeatureId } from '../../../contracts/features.ts';
import { SCHOOL_REPORT_LIMITS as L, type ReportsRule } from '../../../contracts/school-reports.ts';
import { holds, MANAGERS, type Tenant } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { check, unitFacts } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { addDays, daysBetween } from '../../org/domain/calendar.ts';
import { instantOf } from '../../planning/domain/schedule/time.ts';
import { timeZoneOf } from '../../assignments/application/workload.ts';
import type { CallContext } from '../../platform/application/operation-bus.ts';
import type { Scope, Span, TreeClass, TreeUnit } from '../domain/school-reports.ts';

export interface ReportsDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

export const iso = (t: number): string => new Date(t).toISOString();
export const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
export const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
export const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
/** a refusal by a rule: params.rule (its words: inst.reports.problem.<rule>) */
export const reportsRule = (rule: ReportsRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
export const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';
export const isManager = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
  holds(await tx.tenancy.myMembership(tenantId), MANAGERS);

/** A role given in the unit or above allows `action` (a manager: anywhere). */
export async function mayInUnit(
  tx: TenancyTx,
  person: string,
  tenantId: string,
  unitId: string | null,
  action: UnitAction,
): Promise<boolean> {
  if (await isManager(tx, tenantId)) return true;
  if (unitId === null) return false;
  const u = await unitFacts(tx, tenantId, unitId, person);
  return !!u && u.grants.some(g => (g.actions as readonly string[]).includes(action));
}

export function reportKit(d: ReportsDeps, source: string) {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source,
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, es: readonly CloudEvent[]): Promise<string[]> => {
    if (es.length) await tx.outbox.append([...es]);
    return es.map(e => e.id);
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    rule: ReportsRule,
    message: string,
    extra: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(reportsRule(rule, message, extra));
  };
  const notAllowed = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, 'not_allowed');
    return err(forbidden(op));
  };
  /** not found, audited: what the caller may not read does not exist for them */
  const missing = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    entity: string,
    id: string,
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, id, 'not_found');
    return err(notFound(entity, id));
  };
  /**
   * The gate of every operation: the caller belongs to the tenant (else not found), the feature is on (else
   * switched_off); with `person`, a person acts (an agent's or a service's call is refused: person_acts); with `write`, the
   * writer is not being erased.
   */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    feature: FeatureId | null,
    o: { readonly write?: boolean; readonly person?: boolean } = {},
  ): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (feature !== null && !(await featureOn(tx, tenantId, feature))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (o.person && automated(ctx)) {
      await denied(tx, ctx, tenantId, op, null, 'person_acts');
      return err(forbidden(op, 'person_acts'));
    }
    if (o.write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(reportsRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    return ok(member.value.tenant as Tenant);
  };
  return { event, emit, denied, refuse, notAllowed, missing, gate };
}
export type ReportKit = ReturnType<typeof reportKit>;

/** A report's scope and window: its tree, its term's days and their instants in the tenant's zone. */
export interface ResolvedScope {
  readonly scope: Scope;
  /**
   * The widest tree the caller may ask about that holds the scope (review S2-R2-02): the suppression of a report about
   * learners is worked out over it, so it is the same in every report under it. The scope itself when none is wider.
   */
  readonly over: Scope;
  readonly span: Span;
  /** epoch ms [from, to): the term's first day's start to the day after its last */
  readonly from: number;
  readonly to: number;
  readonly weeks: number;
  readonly timeZone: string;
}

/**
 * The scope of a report the caller asks for: the unit (absent: the whole school, a manager's) and the term; refused
 * when the unit or the term is unknown (unit_unknown, term_unknown), the caller may not (`action` in the unit or above;
 * the whole school: a manager; null: the caller checked), or the scope holds more classes than a report reads (too_many).
 */
export async function reportScope(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  op: string,
  input: { readonly tenantId: string; readonly unitId?: string; readonly termId: string },
  /** what the caller must be allowed in the unit or above (null: checked by the caller, e.g. a person's own row) */
  action: UnitAction | null,
): Promise<Result<ResolvedScope>> {
  const person = ctx.principal.id;
  const unitId = input.unitId ?? null;
  const all = await tx.school.units(input.tenantId, { archived: false });
  const unit = unitId === null ? null : (all.find(u => u.id === unitId) ?? null);
  if (unitId !== null && !unit)
    return k.refuse(tx, ctx, input.tenantId, op, unitId, 'unit_unknown', 'There’s no such unit in your school.');
  if (action !== null && !(await mayInUnit(tx, person, input.tenantId, unitId, action)))
    return k.notAllowed(tx, ctx, input.tenantId, op, unitId);
  const term = await tx.school.period(input.tenantId, input.termId);
  if (!term || term.kind !== 'term')
    return k.refuse(tx, ctx, input.tenantId, op, input.termId, 'term_unknown', 'There’s no such term in your school’s calendar.');
  const byId = new Map(all.map(u => [u.id, u]));
  const spaces = await tx.classroom.spaces(input.tenantId);
  /** the units of a unit's subtree (null: the whole school; without class units: a class is a row of its own), its classes */
  const treeOf = async (top: string | null): Promise<{ units: TreeUnit[]; classes: TreeClass[] }> => {
    const below = top === null ? null : new Set((await tx.school.descendants(input.tenantId, top)).map(s => s.unitId));
    const inScope = (id: string) => below === null || below.has(id);
    const units: TreeUnit[] = all
      .filter(u => u.kind !== 'class' && inScope(u.id) && u.id !== top)
      .map(u => ({ id: u.id, parentId: u.parentId, name: u.name }));
    const classes: TreeClass[] = [];
    for (const s of spaces) {
      const own = s.unitId !== null ? byId.get(s.unitId) : [...byId.values()].find(u => u.classId === s.id);
      if (own) {
        if (!inScope(own.id)) continue;
        // the scope is the class's own unit: the class hangs from the top
        classes.push({ id: s.id, unitId: own.id === top ? top : own.parentId, title: s.title });
      } else if (top === null) classes.push({ id: s.id, unitId: null, title: s.title });
    }
    return { units, classes };
  };
  const { units, classes } = await treeOf(unitId);
  if (classes.length > L.maxClasses)
    return k.refuse(tx, ctx, input.tenantId, op, unitId, 'too_many', 'Choose a smaller part of the school.', { max: L.maxClasses });
  // the widest tree the caller may ask about above the scope (review S2-R2-02): up the units while the caller may read
  // each and it is not too big to report on (a tree no report can be asked for shows no row of its own)
  let over: Scope = { unitId, label: '', units, classes };
  for (let at = unit; action !== null && at !== null;) {
    const up = at.parentId === null ? null : (byId.get(at.parentId) ?? null);
    if (at.parentId !== null && !up) break;
    if (!(await mayInUnit(tx, person, input.tenantId, up?.id ?? null, action))) break;
    const tree = await treeOf(up?.id ?? null);
    if (tree.classes.length > L.maxClasses) break;
    over = { unitId: up?.id ?? null, label: '', ...tree };
    at = up;
  }
  const tz = await timeZoneOf(tx, input.tenantId);
  const from = instantOf(term.startsOn, '00:00', tz);
  const to = instantOf(addDays(term.endsOn, 1), '00:00', tz);
  const tenant = await tx.tenancy.getTenant(input.tenantId);
  return ok({
    scope: { unitId, label: unit?.name ?? tenant?.name ?? input.tenantId, units, classes },
    over,
    span: { termId: term.id, from: term.startsOn, to: term.endsOn },
    from,
    to,
    weeks: Math.max(1, Math.ceil((daysBetween(term.startsOn, term.endsOn) + 1) / 7)),
    timeZone: tz,
  });
}
