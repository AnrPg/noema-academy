/**
 * What the operations of S1-GRD share (docs/adr/091): events, refusals, the gate of every call (a member of the tenant, the
 * feature's switch on, people only where a person must act, a writer not being erased), and who stands where towards a
 * class or a learner — a teacher of the class (C4-SPACE), a role given in the class's unit or above (S1-HIER), a manager.
 * Every refusal is audited.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import type { FeatureId } from '../../../contracts/features.ts';
import type { GradeRules, GradesRule } from '../../../contracts/grades.ts';
import { DEFAULT_NORMALISERS, DEFAULT_THRESHOLDS } from '../../../contracts/grades.ts';
import { holds, type Role, type Tenant } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { check, unitFacts } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext } from '../../platform/application/operation-bus.ts';

export interface GradesDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

export const MANAGERS: readonly Role[] = ['owner', 'admin'];
export const STAFF_ROLES: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];
export const DAY_MS = 86_400_000;

export const iso = (t: number): string => new Date(t).toISOString();
export const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
export const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
export const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
/** a refusal by a rule: params.rule (its words: inst.grades.problem.<rule>) */
export const gradesRule = (rule: GradesRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
export const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';

export function kit(d: GradesDeps, source: string) {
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
    rule: GradesRule,
    message: string,
    extra: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(gradesRule(rule, message, extra));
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
      return err(gradesRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    return ok(member.value.tenant as Tenant);
  };
  return { event, emit, denied, refuse, notAllowed, gate };
}

/* ── who stands where ─────────────────────────────────────────────────────────────────────────────────────────────── */

export const isManager = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
  holds(await tx.tenancy.myMembership(tenantId), MANAGERS);
export const isStaff = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
  holds(await tx.tenancy.myMembership(tenantId), STAFF_ROLES);

/** a role given in the unit or above that allows `action` (S1-HIER) */
export async function mayInUnit(
  tx: TenancyTx,
  person: string,
  tenantId: string,
  unitId: string | null,
  action: UnitAction,
): Promise<boolean> {
  if (unitId === null) return false;
  const unit = await unitFacts(tx, tenantId, unitId, person);
  return !!unit && unit.grants.some(g => g.actions.includes(action));
}

export const unitOfClass = async (tx: TenancyTx, tenantId: string, classId: string): Promise<string | null> =>
  (await tx.school.unitOfClass(tenantId, classId))?.id ?? null;

/** How the caller stands towards a class of the tenant: null when it is no class of the tenant. */
export async function classStanding(
  tx: TenancyTx,
  person: string,
  tenantId: string,
  classId: string,
): Promise<{ teacher: boolean; manager: boolean; oversees: boolean; assessor: boolean; title: string } | null> {
  const space = await tx.classroom.space(classId);
  if (!space || space.tenantId !== tenantId) return null;
  const [standing, manager, unitId] = await Promise.all([
    tx.classroom.standing(tenantId, classId),
    isManager(tx, tenantId),
    unitOfClass(tx, tenantId, classId),
  ]);
  const [oversees, assessor] = await Promise.all([
    mayInUnit(tx, person, tenantId, unitId, 'learner.view'),
    mayInUnit(tx, person, tenantId, unitId, 'learner.assess'),
  ]);
  return { teacher: standing.teacher, manager, oversees: manager || oversees, assessor: manager || assessor, title: space.title };
}

/** Whether the caller may see a learner (a manager, a teacher of a class they are in now, a role allowing learner.view
 *  where they are enrolled or above). */
export async function seesLearner(tx: TenancyTx, person: string, tenantId: string, learnerId: string): Promise<boolean> {
  if (await isManager(tx, tenantId)) return true;
  const places = await tx.enrolment.learnerPlaces(tenantId, learnerId);
  for (const c of places.classIds) if ((await tx.classroom.standing(tenantId, c)).teacher) return true;
  for (const u of new Set(places.unitIds)) if (await mayInUnit(tx, person, tenantId, u, 'learner.view')) return true;
  return false;
}

/** whether the caller is a guardian of the learner */
export const guardianOf = async (tx: TenancyTx, person: string, tenantId: string, learnerId: string): Promise<boolean> =>
  (await tx.access.relations(tenantId)).some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === learnerId);

/** the learners of a class now, sorted */
export const learnersOf = async (tx: TenancyTx, classId: string): Promise<string[]> =>
  [...new Set((await tx.classroom.members(classId)).filter(e => e.role === 'learner').map(e => e.personId))].sort();

/**
 * The rules in force for a class: those of the nearest unit up the tree from the class's unit that has its own, else the
 * school's, else the defaults.
 */
export async function rulesFor(
  tx: TenancyTx,
  tenantId: string,
  classId: string | null,
): Promise<Pick<GradeRules, 'warnings' | 'normalisers'> & { readonly unitId: string | null }> {
  const all = await tx.grades.rules(tenantId);
  const unitId = classId === null ? null : await unitOfClass(tx, tenantId, classId);
  if (unitId !== null) {
    // nearest first
    for (const u of await tx.school.ancestors(tenantId, unitId)) {
      const r = all.find(x => x.unitId === u.unitId);
      if (r) return { warnings: r.warnings, normalisers: r.normalisers, unitId: u.unitId };
    }
  }
  const school = all.find(x => x.unitId === null);
  return school
    ? { warnings: school.warnings, normalisers: school.normalisers, unitId: null }
    : { warnings: DEFAULT_THRESHOLDS, normalisers: DEFAULT_NORMALISERS, unitId: null };
}
