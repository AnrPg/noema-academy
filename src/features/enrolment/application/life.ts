/**
 * Applications and the waitlist, the enrolment lifecycle and the student record on the operation bus (plan S1-ENR,
 * docs/adr/077): enrol.set_intake, list_intakes, submit_application, list_applications, decide_application,
 * promote_from_waitlist; enrol.suspend, resume, withdraw, graduate, transfer, change_section, archive, get_history;
 * enrol.get_record, update_record, link_guardian; enrol.set_accommodation (one accommodation at a time, for S1-ASM).
 * Every call runs as the signed-in person in one unit of work, so row-level
 * security applies (src/contracts/authz.ts) and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: the office (owner, admin, staff: `enrolment.manage` tenant-wide) or a role given in the unit the intake, the
 *    application or the enrolment counts in, or a unit above it (S1-HIER's contract, docs/adr/075); the support part of
 *    the record (accommodations, the individual plan) asks for `record.support`. A tenant the caller does not belong to
 *    answers as not found; a refusal is audited.
 *  · Families need not belong to the tenant: they see the open intakes, apply, and see their own applications (and the
 *    offer's code once a place is offered).
 *  · The tenant's switch `enrolment` (docs/adr/016): off, every one of these is refused with the reason switched_off (a
 *    family's application answers intake_closed); the data stays.
 *  · The domain's rules (src/features/enrolment/domain): a refusal is input.constraint with params.rule (ENROL_RULES; the
 *    words are inst.enrol.problem.<rule> in i18n/inst-enrol).
 *  · Sealed: an application's details and decision, every reason of the history, the record's parts and the guardians'
 *    contacts are sealed by the FieldCipher before they are stored; this file opens them only for the people each is for.
 *    Without a key ring (a server with a database and no NOEMA_RECORD_KEYS) they answer dependency.unavailable (no_key).
 *  · When a place frees up (a withdrawal, a graduation, a transfer, a change of section, an offer taken back or run out,
 *    more places), the first on the intake's waitlist is offered it: a one-use learner invitation the family accepts.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import {
  ENROL_LIMITS,
  inviteCode,
  isRunning,
  type Accommodation,
  type Application,
  type ApplicationDecision,
  type ApplicationDetails,
  type ApplicationKind,
  type ApplicationStatus,
  type Enrolment,
  type EnrolmentChange,
  type EnrolRule,
  type GuardianContact,
  type GuardianLink,
  type GuardianRelationship,
  type Intake,
  type Invitation,
  type LifecycleAction,
  type PlanAudience,
  type RecordPart,
  recordContext,
  type SealedPart,
  type SealedPlan,
} from '../../../contracts/enrolment.ts';
import { holds, type Tenant } from '../../../contracts/tenancy.ts';
import type { FieldCipher } from '../../../ports/field-cipher.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check, personFacts, unitFacts } from '../../identity/application/access.ts';
import { authorize } from '../../identity/domain/authorize.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { decide, freePlaces, offerLapsed, waitlist } from '../domain/admissions.ts';
import { allowedActions, cleanReason, sectionProblem, transition, untilProblem } from '../domain/lifecycle.ts';
import { cleanAccommodations, cleanApplicationDetails, cleanContact, cleanDetails, cleanPlan } from '../domain/record.ts';
import { joinPath } from './invitations.ts';

export interface EnrolmentLifeDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
  /** seals and opens the sensitive parts; null: none configured (they answer dependency.unavailable) */
  readonly cipher: FieldCipher | null;
}

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
/** a refusal by a rule of the domain: params.rule (and what the words need) */
export const enrolRule = (rule: EnrolRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
const noKey = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'the key that seals learners’ records is not configured on this server', {
    params: { rule: 'no_key', dependency: 'record_keys' },
  });

/** the seal's context: what a sealed value belongs to (a value moved to another row or part does not open) */
const ctxOf = recordContext;

const ACTION_EVENTS: Readonly<Record<LifecycleAction, string>> = {
  suspend: 'EnrolmentSuspended',
  resume: 'EnrolmentChanged',
  withdraw: 'EnrolmentWithdrawn',
  graduate: 'StudentGraduated',
  transfer: 'EnrolmentTransferred',
  change_section: 'EnrolmentChanged',
  archive: 'EnrolmentArchived',
};

export const enrolmentView = (e: Enrolment): Record<string, unknown> => ({
  id: e.id,
  tenantId: e.tenantId,
  personId: e.personId,
  role: e.role,
  ...(e.classId !== null ? { classId: e.classId } : {}),
  ...(e.unitId !== null ? { unitId: e.unitId } : {}),
  state: e.state,
  from: iso(e.from),
  ...(e.until !== null ? { until: iso(e.until) } : {}),
  ...(e.suspendedUntil !== null ? { suspendedUntil: iso(e.suspendedUntil) } : {}),
  ...(e.applicationId !== null ? { applicationId: e.applicationId } : {}),
  ...(e.previousId !== null ? { previousId: e.previousId } : {}),
  allowed: allowedActions(e),
  revision: e.revision,
});

const changeView = (c: EnrolmentChange, reason: string | null): Record<string, unknown> => ({
  id: c.id,
  enrolmentId: c.enrolmentId,
  action: c.action,
  ...(c.fromState !== null ? { fromState: c.fromState } : {}),
  toState: c.toState,
  ...(c.fromClassId !== null ? { fromClassId: c.fromClassId } : {}),
  ...(c.toClassId !== null ? { toClassId: c.toClassId } : {}),
  ...(c.nextEnrolmentId !== null ? { nextEnrolmentId: c.nextEnrolmentId } : {}),
  ...(c.destination !== null ? { destination: c.destination } : {}),
  ...(reason !== null ? { reason } : {}),
  changedBy: c.changedBy,
  changedAt: iso(c.changedAt),
});

const intakeView = (i: Intake, counts?: { taken: number; waiting: number }): Record<string, unknown> => ({
  id: i.id,
  tenantId: i.tenantId,
  name: i.name,
  ...(i.unitId !== null ? { unitId: i.unitId } : {}),
  ...(i.classId !== null ? { classId: i.classId } : {}),
  places: i.places,
  ...(counts ? { taken: counts.taken, free: freePlaces(i, counts.taken), waiting: counts.waiting } : {}),
  open: i.open,
  offerDays: i.offerDays,
  revision: i.revision,
});

const guardianView = (l: GuardianLink, contact: GuardianContact): Record<string, unknown> => ({
  id: l.id,
  learnerId: l.learnerId,
  ...(l.guardianId !== null ? { guardianId: l.guardianId } : {}),
  relationship: l.relationship,
  responsibility: l.responsibility,
  receivesReports: l.receivesReports,
  emergency: l.emergency,
  priority: l.priority,
  contact,
  revision: l.revision,
});

/**
 * A learner's accommodations as kept, opened (null: none recorded, or the caller may not read them). For the exams of
 * S1-ASM: with domain/record.ts accommodationsOn and measurementFlags it says what applies on a day and what changes
 * what an assessment measures.
 */
export async function readAccommodations(
  tx: TenancyTx,
  cipher: FieldCipher,
  tenantId: string,
  personId: string,
): Promise<{ readonly accommodations: Accommodation[]; readonly revision: number } | null> {
  const p = await tx.enrolment.recordPart(tenantId, personId, 'accommodations');
  if (!p) return null;
  return {
    accommodations: JSON.parse(await cipher.open(p.sealed, ctxOf(tenantId, personId, 'accommodations'))) as Accommodation[],
    revision: p.revision,
  };
}

export function handleEnrolmentLifeOperations(bus: OperationBus, d: EnrolmentLifeDeps): void {
  const event = (ctx: CallContext, name: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/enrol',
    type: `noema.enrol.${name}.v1`,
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
  /** a refusal by a rule: audited, then answered */
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    rule: EnrolRule,
    message: string,
    extra: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(enrolRule(rule, message, extra));
  };
  const seal = (plain: unknown, context: string): Promise<string> => (d.cipher as FieldCipher).seal(JSON.stringify(plain), context);
  const open = async <T>(sealed: string, context: string): Promise<T> =>
    JSON.parse(await (d.cipher as FieldCipher).open(sealed, context)) as T;

  /**
   * May the person do `action` tenant-wide, or in one of `units` (a role given there or above, S1-HIER)? Nothing is
   * audited here: the caller audits the refusal once.
   */
  const mayIn = async (tx: TenancyTx, person: string, action: UnitAction, tenantId: string, units: readonly (string | null)[]) => {
    const now = d.now();
    const own = await personFacts(tx, tenantId);
    const me = { id: person, kind: 'person' as const };
    if (authorize(me, action, { tenantId }, own, { now }).allow) return true;
    for (const unitId of new Set(units))
      if (unitId) {
        const unit = await unitFacts(tx, tenantId, unitId, person);
        if (unit && authorize(me, action, { tenantId, unitId }, { ...own, unit }, { now }).allow) return true;
      }
    return false;
  };

  /**
   * The gate of a member's operation: the caller belongs to the tenant (else not found), the feature is on (else
   * switched_off), a writer is not being erased (rule erasing), and a sealing one has its key.
   */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    opts: { write?: boolean; sealed?: boolean } = {},
  ): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'enrolment'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (opts.write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(enrolRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    if (opts.sealed && !d.cipher) return err(noKey());
    return ok(member.value.tenant as Tenant);
  };
  /** the gate, then `action` in one of `units` (audited when refused) */
  const allowed = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    action: UnitAction,
    units: readonly (string | null)[],
    target: string | null,
  ): Promise<Result<true>> => {
    if (await mayIn(tx, ctx.principal.id, action, tenantId, units)) return ok(true);
    await denied(tx, ctx, tenantId, op, target, 'not_allowed');
    return err(forbidden(op));
  };
  /** the unit a class counts in (null: the class is not placed in the tree) */
  const unitOfClass = async (tx: TenancyTx, tenantId: string, classId: string | null): Promise<string | null> =>
    classId === null ? null : ((await tx.school.unitOfClass(tenantId, classId))?.id ?? null);
  const parentOf = async (tx: TenancyTx, tenantId: string, unitId: string | null): Promise<string | null | undefined> =>
    unitId === null ? undefined : ((await tx.school.unit(tenantId, unitId))?.parentId ?? undefined);
  /** whether a class of the tenant is there for the caller: one they see, or one placed in the school's tree */
  const classOf = async (tx: TenancyTx, tenantId: string, classId: string): Promise<boolean> => {
    const c = await tx.classroom.space(classId);
    if (c) return c.tenantId === tenantId;
    return (await tx.school.unitOfClass(tenantId, classId)) !== null;
  };
  /**
   * Whether `personId` is an active member with `role`: a keyed read where the caller may (a manager), else the directory
   * the office may list (staff see every member), page by page.
   */
  const memberWith = async (tx: TenancyTx, tenantId: string, personId: string, role: 'learner' | 'guardian'): Promise<boolean> => {
    const m = await tx.tenancy.member(tenantId, personId);
    if (m) return m.status === 'active' && m.roles.includes(role);
    let after: { at: number; personId: string } | undefined;
    for (;;) {
      const page = await tx.tenancy.members(tenantId, { role, limit: 500, ...(after ? { after } : {}) });
      if (page.some(x => x.personId === personId && x.status === 'active')) return true;
      const last = page[page.length - 1];
      if (page.length < 500 || !last) return false;
      after = { at: last.createdAt, personId: last.personId };
    }
  };
  /** whether the person may make learner invitations (an offered place is one): the office or a teacher */
  const mayOffer = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
    holds(await tx.tenancy.myMembership(tenantId), ['owner', 'admin', 'staff', 'teacher']);

  // ── offers and the waitlist ─────────────────────────────────────────────────────────────────────────────────────
  /** Offer a place: a one-use learner invitation into the intake's class (or `classId`), waiting `offerDays`. */
  const offer = async (
    tx: TenancyTx,
    person: string,
    a: Application,
    intake: Intake,
    classId: string | null,
    decisionSealed: string | null,
  ): Promise<Application | null> => {
    const now = d.now();
    for (let tries = 0; tries < 5; tries++) {
      const i: Invitation = {
        id: safeId('iv_', d.newId()),
        tenantId: a.tenantId,
        code: inviteCode(d.random),
        role: 'learner',
        classId: classId ?? intake.classId,
        maxUses: 1,
        uses: 0,
        expiresAt: now + intake.offerDays * DAY,
        status: 'active',
        createdBy: person,
        createdAt: now,
        revokedBy: null,
        revokedAt: null,
      };
      if (!(await tx.enrolment.createInvitation(i))) continue;
      const next: Application = {
        ...a,
        status: 'offered',
        decidedBy: person,
        decidedAt: now,
        decisionSealed,
        invitationId: i.id,
        offerCode: i.code,
        offerExpiresAt: i.expiresAt,
        updatedBy: person,
        updatedAt: now,
        revision: a.revision + 1,
      };
      return (await tx.enrolment.saveApplication(next, a.revision)) ? next : null;
    }
    throw new Error('no free invitation code after 5 tries');
  };

  /** An offer taken back or run out: its invitation is revoked (when the caller may), the application saved. */
  const closeOffer = async (tx: TenancyTx, a: Application, next: Application): Promise<boolean> => {
    if (a.invitationId) await tx.enrolment.revoke(a.invitationId, d.now());
    return tx.enrolment.saveApplication(next, a.revision);
  };

  /**
   * Fill the free places of an intake from its waitlist, in order; offers that ran out lapse first and free theirs. Only
   * where the caller may manage the intake and make learner invitations; elsewhere nothing happens.
   */
  const promote = async (tx: TenancyTx, person: string, intake: Intake): Promise<{ offered: string[]; lapsed: string[]; free: number }> => {
    const now = d.now();
    const out = { offered: [] as string[], lapsed: [] as string[], free: 0 };
    if (!(await mayOffer(tx, intake.tenantId))) return out;
    if (!(await mayIn(tx, person, 'enrolment.manage', intake.tenantId, [intake.unitId]))) return out;
    for (const a of await tx.enrolment.applications(intake.tenantId, { intakeId: intake.id, status: 'offered' }))
      if (offerLapsed(a, now)) {
        const next: Application = { ...a, status: 'lapsed', updatedBy: person, updatedAt: now, revision: a.revision + 1 };
        if (await closeOffer(tx, a, next)) out.lapsed.push(a.id);
      }
    // the intake is locked before its places are counted, to the end of the unit of work (S2-06, S2-R2-07)
    await tx.enrolment.lockIntakes(intake.tenantId, [intake.id]);
    let free = freePlaces(intake, await tx.enrolment.intakeTaken(intake.tenantId, intake.id, now));
    const line = waitlist(await tx.enrolment.applications(intake.tenantId, { intakeId: intake.id, status: 'waitlisted' }), intake.id);
    for (const a of line) {
      if (free <= 0) break;
      if (await offer(tx, person, a, intake, a.classId, null)) {
        out.offered.push(a.id);
        free--;
      }
    }
    out.free = free;
    return out;
  };
  /** the WaitlistPromoted event of a promotion that did something (none otherwise) */
  const promoted = (ctx: CallContext, intake: Intake, p: { offered: string[]; lapsed: string[] }): CloudEvent[] =>
    p.offered.length || p.lapsed.length
      ? [
          event(ctx, 'WaitlistPromoted', intake.id, intake.tenantId, {
            tenantId: intake.tenantId,
            intakeId: intake.id,
            offered: p.offered,
            lapsed: p.lapsed,
          }),
        ]
      : [];
  /** A place freed by an enrolment that ended: the intakes it counted in offer it to their waitlists. */
  const placeFreed = async (tx: TenancyTx, ctx: CallContext, e: Enrolment): Promise<{ offered: string[]; events: CloudEvent[] }> => {
    const above = e.unitId ? new Set((await tx.school.ancestors(e.tenantId, e.unitId)).map(x => x.unitId)) : new Set<string>();
    const out = { offered: [] as string[], events: [] as CloudEvent[] };
    for (const i of await tx.enrolment.intakes(e.tenantId)) {
      const counts = i.classId !== null ? i.classId === e.classId : i.unitId !== null && above.has(i.unitId);
      if (!counts) continue;
      const p = await promote(tx, ctx.principal.id, i);
      out.offered.push(...p.offered);
      out.events.push(...promoted(ctx, i, p));
    }
    return out;
  };

  const applicationView = async (a: Application, opts: { office: boolean; position?: number }): Promise<Record<string, unknown>> => ({
    id: a.id,
    tenantId: a.tenantId,
    intakeId: a.intakeId,
    kind: a.kind,
    applicantId: a.applicantId,
    ...(a.unitId !== null ? { unitId: a.unitId } : {}),
    ...(a.classId !== null ? { classId: a.classId } : {}),
    status: a.status,
    // a registration's details are empty (U1-PROG, docs/adr/093): the learner is a member already
    ...(a.kind === 'admission' ? { details: await open<ApplicationDetails>(a.detailsSealed, ctxOf(a.tenantId, a.id, 'application')) } : {}),
    submittedAt: iso(a.submittedAt),
    ...(opts.position !== undefined ? { waitlistPosition: opts.position } : {}),
    ...(a.decidedBy !== null ? { decidedBy: a.decidedBy } : {}),
    ...(a.decidedAt !== null ? { decidedAt: iso(a.decidedAt) } : {}),
    // the reason of a decision is the school's note: the office reads it, the family does not
    ...(opts.office && a.decisionSealed !== null
      ? { reason: await open<string>(a.decisionSealed, ctxOf(a.tenantId, a.id, 'decision')) }
      : {}),
    ...(a.status === 'offered' && a.offerCode !== null
      ? {
          offer: {
            code: a.offerCode,
            path: joinPath(a.offerCode),
            ...(a.offerExpiresAt !== null ? { expiresAt: iso(a.offerExpiresAt) } : {}),
          },
        }
      : {}),
    ...(a.learnerId !== null ? { learnerId: a.learnerId } : {}),
    ...(a.enrolmentId !== null ? { enrolmentId: a.enrolmentId } : {}),
    revision: a.revision,
  });

  // ── intakes ─────────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle(
    'enrol.set_intake',
    async (
      input: {
        tenantId: string;
        intakeId?: string;
        name?: string;
        unitId?: string;
        classId?: string;
        places: number;
        open: boolean;
        offerDays?: number;
        revision?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.set_intake';
        const now = d.now();
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, { write: true });
        if (!g.ok) return g;
        const was = input.intakeId !== undefined ? await tx.enrolment.intake(input.tenantId, input.intakeId) : null;
        if (input.intakeId !== undefined && !was) return err(notFound('intake', input.intakeId));
        const classId = input.classId ?? was?.classId ?? null;
        const unitIn = input.unitId ?? was?.unitId ?? null;
        if (classId === null && unitIn === null)
          return refuse(tx, ctx, input.tenantId, op, null, 'no_target', 'Say what the intake admits to: a part of the school or a class.');
        if (classId !== null && !(await classOf(tx, input.tenantId, classId)))
          return refuse(tx, ctx, input.tenantId, op, classId, 'class_unknown', 'There is no such class here.');
        if (input.unitId !== undefined && !(await tx.school.unit(input.tenantId, input.unitId))) return err(notFound('unit', input.unitId));
        const unitId = (await unitOfClass(tx, input.tenantId, classId)) ?? unitIn;
        // the caller manages enrolments where the intake is, and where it was
        const may = await allowed(tx, ctx, op, input.tenantId, 'enrolment.manage', [unitId], input.intakeId ?? null);
        if (!may.ok) return may;
        if (was && !(await mayIn(tx, person, 'enrolment.manage', input.tenantId, [was.unitId]))) {
          await denied(tx, ctx, input.tenantId, op, was.id, 'not_allowed');
          return err(forbidden(op));
        }
        const name = cleanReason(input.name) ?? was?.name;
        if (!name) return err(new NoemaError('input.invalid', 'a new intake needs a name', { params: { path: '/name' } }));
        if (!was && (await tx.enrolment.intakes(input.tenantId)).length >= ENROL_LIMITS.maxIntakes)
          return refuse(tx, ctx, input.tenantId, op, null, 'too_many_intakes', 'This institution has as many intakes as it may.', {
            max: ENROL_LIMITS.maxIntakes,
          });
        if (was && input.revision !== was.revision) return err(stale(was.revision));
        const next: Intake = {
          id: was?.id ?? safeId('in_', d.newId()),
          tenantId: input.tenantId,
          name: name.slice(0, ENROL_LIMITS.maxName),
          unitId,
          classId,
          places: input.places,
          open: input.open,
          offerDays: input.offerDays ?? was?.offerDays ?? ENROL_LIMITS.defaultOfferDays,
          updatedBy: person,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.enrolment.saveIntake(next, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
        await audited(tx, ctx, now, next.tenantId, op, next.id, [was ? 'changed' : 'opened', next.open ? 'open' : 'closed']);
        // more places, or the first time: the waitlist is offered what is free
        const p = await promote(tx, person, next);
        const events = await emit(tx, [
          event(ctx, 'IntakeSet', next.id, next.tenantId, {
            tenantId: next.tenantId,
            intakeId: next.id,
            places: next.places,
            open: next.open,
            ...(next.unitId !== null ? { unitId: next.unitId } : {}),
            ...(next.classId !== null ? { classId: next.classId } : {}),
          }),
          ...promoted(ctx, next, p),
        ]);
        const taken = await tx.enrolment.intakeTaken(next.tenantId, next.id, now);
        const waiting = (await tx.enrolment.applications(next.tenantId, { intakeId: next.id, status: 'waitlisted' })).length;
        return ok({ data: { intake: intakeView(next, { taken, waiting }), offered: p.offered }, events });
      }),
  );

  bus.handle('enrol.list_intakes', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const now = d.now();
      const member = await tx.tenancy.myMembership(input.tenantId);
      if (member?.status === 'active') {
        const g = await gate(tx, ctx, 'enrol.list_intakes', input.tenantId);
        if (!g.ok) return g;
        const intakes = await tx.enrolment.intakes(input.tenantId);
        const office = await mayIn(
          tx,
          ctx.principal.id,
          'enrolment.manage',
          input.tenantId,
          intakes.map(i => i.unitId),
        );
        // the counts in two reads, not two per intake (phase-5 review S1-10)
        const ids = intakes.map(i => i.id);
        const taken = office ? new Map((await tx.enrolment.intakeSeats(input.tenantId, ids, now)).map(t => [t.intakeId, t.taken])) : null;
        const waiting = new Map<string, number>();
        if (office && ids.length)
          for (const a of await tx.enrolment.applications(input.tenantId, { intakeIds: ids, status: 'waitlisted' }))
            waiting.set(a.intakeId, (waiting.get(a.intakeId) ?? 0) + 1);
        const out = intakes.map(i => intakeView(i, taken ? { taken: taken.get(i.id) ?? 0, waiting: waiting.get(i.id) ?? 0 } : undefined));
        return ok({ data: { tenantId: input.tenantId, intakes: out } });
      }
      // anyone signed in: the open intakes, so a family sees where to apply (no counts); a tenant with none is not found
      const open = (await tx.enrolment.intakes(input.tenantId)).filter(i => i.open);
      if (!open.length && !(await tx.tenancy.getTenant(input.tenantId))) return err(notFound('tenant', input.tenantId));
      return ok({
        data: {
          tenantId: input.tenantId,
          intakes: open.map(i => ({
            id: i.id,
            tenantId: i.tenantId,
            name: i.name,
            ...(i.unitId !== null ? { unitId: i.unitId } : {}),
            ...(i.classId !== null ? { classId: i.classId } : {}),
            places: i.places,
            open: true,
            offerDays: i.offerDays,
            revision: i.revision,
          })),
        },
      });
    }),
  );

  // ── applications ────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle('enrol.submit_application', async (input: { tenantId: string; intakeId: string; details: unknown }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.submit_application';
      const now = d.now();
      if (!d.cipher) return err(noKey());
      const intake = await tx.enrolment.intake(input.tenantId, input.intakeId);
      if (!intake) return err(notFound('intake', input.intakeId));
      const details = cleanApplicationDetails(input.details);
      if (!details.ok) return err(enrolRule(details.rule, 'Some details of the application are not right.', { path: details.path }));
      const id = safeId('ap_', d.newId());
      const a: Application = {
        id,
        tenantId: input.tenantId,
        intakeId: intake.id,
        kind: 'admission',
        applicantId: ctx.principal.id,
        unitId: intake.unitId,
        classId: intake.classId,
        status: 'submitted',
        detailsSealed: await seal(details.value, ctxOf(input.tenantId, id, 'application')),
        submittedAt: now,
        waitlistedAt: null,
        decidedBy: null,
        decidedAt: null,
        decisionSealed: null,
        invitationId: null,
        offerCode: null,
        offerExpiresAt: null,
        learnerId: null,
        enrolmentId: null,
        updatedBy: ctx.principal.id,
        updatedAt: now,
        revision: 1,
      };
      if ((await tx.enrolment.submitApplication(a)) === 'closed')
        return refuse(tx, ctx, input.tenantId, op, intake.id, 'intake_closed', 'This intake takes no applications now.');
      await audited(tx, ctx, now, a.tenantId, op, a.id);
      const events = await emit(tx, [
        event(ctx, 'ApplicationSubmitted', a.id, a.tenantId, { tenantId: a.tenantId, applicationId: a.id, intakeId: a.intakeId }),
      ]);
      const saved = (await tx.enrolment.application(a.tenantId, a.id)) ?? a;
      return ok({ data: await applicationView(saved, { office: false }), events });
    }),
  );

  bus.handle(
    'enrol.list_applications',
    async (
      input: { tenantId: string; intakeId?: string; status?: ApplicationStatus; mine?: boolean; kind?: ApplicationKind; termId?: string },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.list_applications';
        if (!d.cipher) return err(noKey());
        const member = await tx.tenancy.myMembership(input.tenantId);
        let office = false;
        if (member?.status === 'active') {
          const g = await gate(tx, ctx, op, input.tenantId);
          if (!g.ok) return g;
          office = input.mine !== true && (await mayIn(tx, ctx.principal.id, 'enrolment.manage', input.tenantId, []));
        } else if (
          !(await tx.tenancy.getTenant(input.tenantId)) &&
          !(await tx.enrolment.applications(input.tenantId, { mine: true })).length
        )
          return err(notFound('tenant', input.tenantId));
        const mine = input.mine === true || member?.status !== 'active';
        // a term: the intakes of its sections only, read in one go (review 2 S2-R2-18: not every application of the tenant)
        const termIntakes =
          input.termId !== undefined && member?.status === 'active'
            ? [...new Set((await tx.programmes.sections(input.tenantId)).filter(x => x.termId === input.termId).map(x => x.intakeId))]
            : null;
        const list = (
          termIntakes !== null && !termIntakes.length
            ? []
            : await tx.enrolment.applications(input.tenantId, {
                ...(input.intakeId !== undefined ? { intakeId: input.intakeId } : {}),
                ...(termIntakes !== null ? { intakeIds: termIntakes } : {}),
                ...(input.status !== undefined ? { status: input.status } : {}),
                ...(mine ? { mine: true } : {}),
              })
        ).filter(a => input.kind === undefined || a.kind === input.kind);
        // a role in a unit sees the applications of its units (row-level security); the office also the line's places
        const unitOffice = !mine && (office || list.length > 0);
        const positions = new Map<string, number>();
        if (unitOffice)
          for (const intakeId of new Set(list.filter(a => a.status === 'waitlisted').map(a => a.intakeId)))
            waitlist(await tx.enrolment.applications(input.tenantId, { intakeId, status: 'waitlisted' }), intakeId).forEach((a, k) =>
              positions.set(a.id, k + 1),
            );
        const out = [];
        for (const a of list) {
          const pos = positions.get(a.id);
          out.push(
            await applicationView(a, {
              office: unitOffice && a.applicantId !== ctx.principal.id,
              ...(pos !== undefined ? { position: pos } : {}),
            }),
          );
        }
        return ok({ data: { tenantId: input.tenantId, applications: out } });
      }),
  );

  bus.handle(
    'enrol.decide_application',
    async (
      input: { tenantId: string; applicationId: string; decision: ApplicationDecision; reason: string; classId?: string; revision: number },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.decide_application';
        const now = d.now();
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, { write: true, sealed: true });
        if (!g.ok) return g;
        const a = await tx.enrolment.application(input.tenantId, input.applicationId);
        if (!a || (a.applicantId === person && !(await mayIn(tx, person, 'enrolment.manage', input.tenantId, [a.unitId]))))
          return err(notFound('application', input.applicationId));
        const may = await allowed(tx, ctx, op, input.tenantId, 'enrolment.manage', [a.unitId], a.id);
        if (!may.ok) return may;
        if (a.revision !== input.revision) return err(stale(a.revision));
        const intake = await tx.enrolment.intake(input.tenantId, a.intakeId);
        if (!intake) return err(notFound('intake', a.intakeId));
        const reason = cleanReason(input.reason);
        if (reason === null) return refuse(tx, ctx, input.tenantId, op, a.id, 'reason_missing', 'Say why: every decision needs a reason.');
        // an offer into a class: the intake's class, or a class in the intake's part of the school
        let classId: string | null = null;
        if (input.decision === 'offer' && input.classId !== undefined) {
          if (!(await classOf(tx, input.tenantId, input.classId)))
            return refuse(tx, ctx, input.tenantId, op, input.classId, 'class_unknown', 'There is no such class here.');
          const cu = await unitOfClass(tx, input.tenantId, input.classId);
          const inside =
            intake.classId !== null
              ? intake.classId === input.classId
              : intake.unitId !== null &&
                cu !== null &&
                (await tx.school.ancestors(input.tenantId, cu)).some(x => x.unitId === intake.unitId);
          if (!inside)
            return refuse(
              tx,
              ctx,
              input.tenantId,
              op,
              input.classId,
              'class_outside',
              'That class is not in the part of the school this intake admits to.',
            );
          classId = input.classId;
        }
        if (input.decision === 'offer' && !(await mayOffer(tx, input.tenantId))) {
          await denied(tx, ctx, input.tenantId, op, a.id, 'not_allowed');
          return err(forbidden(op));
        }
        // offers that ran out free their places before this one counts them
        const before = await promote(tx, ctx.principal.id, intake);
        const fresh = (await tx.enrolment.application(input.tenantId, a.id)) ?? a;
        if (fresh.revision !== a.revision) return err(stale(fresh.revision));
        await tx.enrolment.lockIntakes(input.tenantId, [intake.id]);
        const free = freePlaces(intake, await tx.enrolment.intakeTaken(input.tenantId, intake.id, now));
        const r = decide(a, input.decision, free);
        if (!r.ok) return refuse(tx, ctx, input.tenantId, op, a.id, r.rule, r.message, { status: a.status });
        const decisionSealed = await seal(reason, ctxOf(a.tenantId, a.id, 'decision'));
        let next: Application | null;
        if (r.to === 'offered') next = await offer(tx, person, a, intake, classId, decisionSealed);
        else {
          const n: Application = {
            ...a,
            status: r.to,
            waitlistedAt: r.to === 'waitlisted' ? now : a.waitlistedAt,
            decidedBy: person,
            decidedAt: now,
            decisionSealed,
            updatedBy: person,
            updatedAt: now,
            revision: a.revision + 1,
          };
          next = (a.status === 'offered' ? await closeOffer(tx, a, n) : await tx.enrolment.saveApplication(n, a.revision)) ? n : null;
        }
        if (!next) return err(stale(a.revision));
        await audited(tx, ctx, now, a.tenantId, op, a.id, [input.decision]);
        // an offer taken back frees its place: the first on the waitlist is offered it
        const after =
          a.status === 'offered' && next.status === 'declined' ? await promote(tx, ctx.principal.id, intake) : { offered: [], lapsed: [] };
        const events = await emit(tx, [
          event(ctx, 'ApplicationDecided', a.id, a.tenantId, {
            tenantId: a.tenantId,
            applicationId: a.id,
            intakeId: a.intakeId,
            decision: input.decision,
            status: next.status,
          }),
          ...promoted(ctx, intake, { offered: [...before.offered, ...after.offered], lapsed: [...before.lapsed, ...after.lapsed] }),
        ]);
        return ok({ data: await applicationView(next, { office: true }), events });
      }),
  );

  bus.handle('enrol.promote_from_waitlist', async (input: { tenantId: string; intakeId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.promote_from_waitlist';
      const now = d.now();
      const g = await gate(tx, ctx, op, input.tenantId, { write: true });
      if (!g.ok) return g;
      const intake = await tx.enrolment.intake(input.tenantId, input.intakeId);
      if (!intake) return err(notFound('intake', input.intakeId));
      const may = await allowed(tx, ctx, op, input.tenantId, 'enrolment.manage', [intake.unitId], intake.id);
      if (!may.ok) return may;
      if (!(await mayOffer(tx, input.tenantId))) {
        await denied(tx, ctx, input.tenantId, op, intake.id, 'not_allowed');
        return err(forbidden(op));
      }
      const p = await promote(tx, ctx.principal.id, intake);
      await audited(tx, ctx, now, intake.tenantId, op, intake.id, [`offered:${String(p.offered.length)}`]);
      // asked for: the event even when the line had nobody, or no place was free
      const events = await emit(tx, [
        event(ctx, 'WaitlistPromoted', intake.id, intake.tenantId, {
          tenantId: intake.tenantId,
          intakeId: intake.id,
          offered: p.offered,
          lapsed: p.lapsed,
        }),
      ]);
      return ok({ data: { intakeId: intake.id, offered: p.offered, lapsed: p.lapsed, free: p.free }, events });
    }),
  );

  // ── the lifecycle ───────────────────────────────────────────────────────────────────────────────────────────────
  const lifecycle = (action: LifecycleAction): void => {
    const op = `enrol.${action}`;
    bus.handle(
      op,
      async (
        input: {
          tenantId: string;
          enrolmentId: string;
          reason: string;
          revision: number;
          until?: string;
          toClassId?: string;
          destination?: string;
        },
        ctx,
      ) =>
        d.transact(ctx.principal.id, async tx => {
          const now = d.now();
          const person = ctx.principal.id;
          const g = await gate(tx, ctx, op, input.tenantId, { write: true, sealed: true });
          if (!g.ok) return g;
          const e = await tx.enrolment.enrolment(input.enrolmentId);
          if (!e || e.tenantId !== input.tenantId) return err(notFound('enrolment', input.enrolmentId));
          const may = await allowed(tx, ctx, op, input.tenantId, 'enrolment.manage', [e.unitId], e.id);
          if (!may.ok) return may;
          if (e.revision !== input.revision) return err(stale(e.revision));
          // where it goes: a class of this school (a new enrolment continues it) or, for a transfer out, another school
          let toClassId: string | null = null;
          let toUnit: string | null = null;
          const destination = action === 'transfer' && input.toClassId === undefined ? cleanReason(input.destination) : null;
          if (action === 'transfer' && input.toClassId === undefined && destination === null)
            return refuse(
              tx,
              ctx,
              input.tenantId,
              op,
              e.id,
              'no_target',
              'Say where the learner goes: a class of this school, or another school.',
            );
          if ((action === 'transfer' || action === 'change_section') && input.toClassId !== undefined) {
            toClassId = input.toClassId;
            if (!(await classOf(tx, input.tenantId, toClassId)))
              return refuse(tx, ctx, input.tenantId, op, toClassId, 'class_unknown', 'There is no such class here.');
            toUnit = await unitOfClass(tx, input.tenantId, toClassId);
            const no =
              action === 'change_section'
                ? sectionProblem(
                    e.classId,
                    toClassId,
                    await parentOf(tx, input.tenantId, e.unitId),
                    await parentOf(tx, input.tenantId, toUnit),
                  )
                : e.classId === toClassId
                  ? { rule: 'same_class' as const, message: 'The learner is in that class already.' }
                  : null;
            if (no) return refuse(tx, ctx, input.tenantId, op, e.id, no.rule, no.message);
            // the caller manages enrolments where the learner goes too
            const there = await allowed(tx, ctx, op, input.tenantId, 'enrolment.manage', [toUnit], toClassId);
            if (!there.ok) return there;
          }
          const until = input.until !== undefined ? Date.parse(input.until) : undefined;
          if (until !== undefined && !Number.isFinite(until))
            return err(new NoemaError('input.invalid', `until is not a date: ${input.until ?? ''}`, { params: { path: '/until' } }));
          const late = action === 'suspend' ? untilProblem(until, now) : null;
          if (late) return refuse(tx, ctx, input.tenantId, op, e.id, late.rule, late.message);
          const t = transition(e, action, input.reason, toClassId !== null);
          if (!t.ok) return refuse(tx, ctx, input.tenantId, op, e.id, t.rule, t.message, { state: e.state, action });
          const next: Enrolment = {
            ...e,
            state: t.to,
            until: t.ends ? (e.until ?? now) : null,
            suspendedUntil: t.to === 'suspended' ? (until ?? null) : null,
            revision: e.revision + 1,
            updatedAt: now,
          };
          if (!(await tx.enrolment.saveEnrolment(next, e.revision))) return err(stale(e.revision));
          let cont: Enrolment | null = null;
          if (t.continues && toClassId !== null) {
            cont = {
              id: safeId('en_', d.newId()),
              tenantId: e.tenantId,
              personId: e.personId,
              invitationId: null,
              role: 'learner',
              classId: toClassId,
              from: now,
              until: null,
              state: 'active',
              unitId: toUnit,
              applicationId: null,
              previousId: e.id,
              suspendedUntil: null,
              revision: 1,
              updatedAt: now,
            };
            await tx.enrolment.startEnrolment(cont);
          }
          const changeId = safeId('ec_', d.newId());
          const change: EnrolmentChange = {
            id: changeId,
            tenantId: e.tenantId,
            enrolmentId: e.id,
            personId: e.personId,
            action,
            fromState: e.state,
            toState: t.to,
            fromClassId: e.classId,
            toClassId: cont?.classId ?? null,
            nextEnrolmentId: cont?.id ?? null,
            unitId: e.unitId,
            destination,
            reasonSealed: await seal(cleanReason(input.reason), ctxOf(e.tenantId, changeId, 'reason')),
            changedBy: person,
            changedAt: now,
          };
          await tx.enrolment.addChange(change);
          await audited(tx, ctx, now, e.tenantId, op, e.id, [`${e.state}->${t.to}`]);
          // a place freed: the first on the waitlist of each intake it counted in is offered it
          const freed = t.ends && isRunning(e.state) ? await placeFreed(tx, ctx, e) : { offered: [], events: [] };
          const events = await emit(tx, [
            event(ctx, ACTION_EVENTS[action], e.id, e.tenantId, {
              tenantId: e.tenantId,
              enrolmentId: e.id,
              personId: e.personId,
              action,
              from: e.state,
              to: t.to,
              ...(cont ? { nextEnrolmentId: cont.id, toClassId: cont.classId } : {}),
            }),
            ...freed.events,
          ]);
          return ok({
            data: {
              enrolment: enrolmentView(next),
              ...(cont ? { next: enrolmentView((await tx.enrolment.enrolment(cont.id)) ?? cont) } : {}),
              change: changeView(change, cleanReason(input.reason)),
              ...(freed.offered.length ? { offered: freed.offered } : {}),
            },
            events,
          });
        }),
    );
  };
  for (const a of ['suspend', 'resume', 'withdraw', 'graduate', 'transfer', 'change_section', 'archive'] as const) lifecycle(a);

  /** Who the caller is to a learner: themselves, a guardian, the office, support staff, one of their teachers. */
  const standing = async (tx: TenancyTx, person: string, tenantId: string, learner: string) => {
    const places = await tx.enrolment.learnerPlaces(tenantId, learner);
    const facts = await personFacts(tx, tenantId);
    const self = person === learner;
    const guardian = facts.relations.some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === learner);
    const office = await mayIn(tx, person, 'enrolment.manage', tenantId, places.unitIds);
    const support = await mayIn(tx, person, 'record.support', tenantId, places.unitIds);
    let teacher = false;
    for (const c of places.classIds) if (!teacher) teacher = (await tx.classroom.standing(tenantId, c)).teacher;
    return { self, guardian, office, support, teacher };
  };

  bus.handle('enrol.get_history', async (input: { tenantId: string; personId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.get_history';
      const g = await gate(tx, ctx, op, input.tenantId, { sealed: true });
      if (!g.ok) return g;
      const s = await standing(tx, ctx.principal.id, input.tenantId, input.personId);
      if (!s.self && !s.guardian && !s.office) {
        // a role in a unit the learner was in before: the history of those enrolments (row-level security says which)
        const seen = await tx.enrolment.changes(input.tenantId, input.personId);
        if (!seen.length) {
          await denied(tx, ctx, input.tenantId, op, input.personId, 'not_allowed');
          return err(forbidden(op));
        }
      }
      const [enrolments, changes] = await Promise.all([
        tx.enrolment.enrolmentsOf(input.tenantId, input.personId),
        tx.enrolment.changes(input.tenantId, input.personId),
      ]);
      const out = [];
      for (const c of changes) out.push(changeView(c, await open<string>(c.reasonSealed, ctxOf(c.tenantId, c.id, 'reason'))));
      return ok({
        data: { tenantId: input.tenantId, personId: input.personId, enrolments: enrolments.map(enrolmentView), changes: out },
      });
    }),
  );

  // ── the student record ──────────────────────────────────────────────────────────────────────────────────────────
  const recordOf = async (tx: TenancyTx, tenantId: string, personId: string, s: Awaited<ReturnType<typeof standing>>) => {
    const family = s.self || s.guardian;
    const readable = new Set<string>();
    const writable = new Set<string>();
    if (family || s.office) readable.add('details').add('guardians');
    if (family || s.support || s.teacher || s.office) readable.add('accommodations');
    if (family || s.support) readable.add('plan');
    if (s.office) writable.add('details').add('guardians');
    if (s.support) writable.add('accommodations').add('plan');
    const part = async (p: RecordPart) => (readable.has(p) || p === 'plan' ? tx.enrolment.recordPart(tenantId, personId, p) : null);
    const [details, acc, plan] = await Promise.all([part('details'), part('accommodations'), part('plan')]);
    // a plan shared with the learner's teachers: they read it too
    if (plan && 'audience' in plan && plan.audience === 'teachers' && s.teacher) readable.add('plan');
    const opened = async (p: SealedPart | SealedPlan | null, name: RecordPart) =>
      p && readable.has(name)
        ? {
            value: await open<unknown>(p.sealed, ctxOf(tenantId, personId, name)),
            revision: p.revision,
            updatedAt: iso(p.updatedAt),
            ...('audience' in p ? { audience: p.audience } : {}),
          }
        : null;
    const guardians = [];
    if (readable.has('guardians'))
      for (const l of await tx.enrolment.guardianLinks(tenantId, personId))
        guardians.push(guardianView(l, await open<GuardianContact>(l.contactSealed, ctxOf(tenantId, l.id, 'contact'))));
    const [od, oa, op] = await Promise.all([opened(details, 'details'), opened(acc, 'accommodations'), opened(plan, 'plan')]);
    return {
      tenantId,
      personId,
      ...(od ? { details: od } : {}),
      ...(oa ? { accommodations: oa } : {}),
      ...(op ? { plan: op } : {}),
      ...(readable.has('guardians') ? { guardians } : {}),
      enrolments: (await tx.enrolment.enrolmentsOf(tenantId, personId)).map(enrolmentView),
      readable: ['details', 'accommodations', 'plan', 'guardians'].filter(p => readable.has(p)),
      writable: ['details', 'accommodations', 'plan', 'guardians'].filter(p => writable.has(p)),
    };
  };

  bus.handle('enrol.get_record', async (input: { tenantId: string; personId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'enrol.get_record';
      const g = await gate(tx, ctx, op, input.tenantId, { sealed: true });
      if (!g.ok) return g;
      const s = await standing(tx, ctx.principal.id, input.tenantId, input.personId);
      if (!s.self && !s.guardian && !s.office && !s.support && !s.teacher) {
        await denied(tx, ctx, input.tenantId, op, input.personId, 'not_allowed');
        return err(forbidden(op));
      }
      return ok({ data: await recordOf(tx, input.tenantId, input.personId, s) });
    }),
  );

  bus.handle(
    'enrol.update_record',
    async (
      input: {
        tenantId: string;
        personId: string;
        part: RecordPart;
        details?: unknown;
        accommodations?: unknown;
        plan?: unknown;
        audience?: PlanAudience;
        revision: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.update_record';
        const now = d.now();
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, { write: true, sealed: true });
        if (!g.ok) return g;
        const places = await tx.enrolment.learnerPlaces(input.tenantId, input.personId);
        const action: UnitAction = input.part === 'details' ? 'enrolment.manage' : 'record.support';
        const may = await allowed(tx, ctx, op, input.tenantId, action, places.unitIds, input.personId);
        if (!may.ok) return may;
        if (!places.classIds.length && !places.unitIds.length && !(await memberWith(tx, input.tenantId, input.personId, 'learner')))
          return err(notFound('learner', input.personId));
        const value =
          input.part === 'details'
            ? cleanDetails(input.details)
            : input.part === 'accommodations'
              ? cleanAccommodations(input.accommodations ?? [], d.newId)
              : cleanPlan(input.plan);
        if (!value.ok)
          return refuse(tx, ctx, input.tenantId, op, input.personId, value.rule, 'Some of the record is not right.', { path: value.path });
        const was = await tx.enrolment.recordPart(input.tenantId, input.personId, input.part);
        if ((was?.revision ?? 0) !== input.revision) return err(stale(was?.revision ?? 0));
        const sealed = await seal(value.value, ctxOf(input.tenantId, input.personId, input.part));
        const base: SealedPart = {
          tenantId: input.tenantId,
          personId: input.personId,
          sealed,
          updatedBy: person,
          updatedAt: now,
          revision: input.revision + 1,
        };
        const audience: PlanAudience = input.audience ?? (was && 'audience' in was ? was.audience : 'support');
        const p: SealedPart | SealedPlan = input.part === 'plan' ? { ...base, audience } : base;
        if (!(await tx.enrolment.saveRecordPart(input.part, p, input.revision))) return err(stale(input.revision));
        await audited(tx, ctx, now, input.tenantId, op, input.personId, [input.part]);
        // an exam (S1-ASM) listens for part `accommodations` and reads them with readAccommodations (ids only here)
        const es = [
          event(ctx, 'StudentRecordUpdated', input.personId, input.tenantId, {
            tenantId: input.tenantId,
            personId: input.personId,
            part: input.part,
            revision: p.revision,
          }),
        ];
        const events = await emit(tx, es);
        return ok({
          data: await recordOf(tx, input.tenantId, input.personId, await standing(tx, ctx.principal.id, input.tenantId, input.personId)),
          events,
        });
      }),
  );

  bus.handle(
    'enrol.set_accommodation',
    async (input: { tenantId: string; personId: string; accommodation?: unknown; remove?: string; revision: number }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.set_accommodation';
        const now = d.now();
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, { write: true, sealed: true });
        if (!g.ok) return g;
        const places = await tx.enrolment.learnerPlaces(input.tenantId, input.personId);
        const may = await allowed(tx, ctx, op, input.tenantId, 'record.support', places.unitIds, input.personId);
        if (!may.ok) return may;
        if (!places.classIds.length && !places.unitIds.length && !(await memberWith(tx, input.tenantId, input.personId, 'learner')))
          return err(notFound('learner', input.personId));
        if ((input.accommodation === undefined) === (input.remove === undefined))
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.personId,
            'accommodation_invalid',
            'Give one accommodation, or the one to remove.',
          );
        const was = await tx.enrolment.recordPart(input.tenantId, input.personId, 'accommodations');
        if ((was?.revision ?? 0) !== input.revision) return err(stale(was?.revision ?? 0));
        const kept = was ? await open<Accommodation[]>(was.sealed, ctxOf(input.tenantId, input.personId, 'accommodations')) : [];
        let next: unknown[];
        let id: string;
        let change: 'added' | 'changed' | 'removed';
        if (input.remove !== undefined) {
          id = input.remove;
          if (!kept.some(a => a.id === id)) return err(notFound('accommodation', id));
          next = kept.filter(a => a.id !== id);
          change = 'removed';
        } else {
          const given = input.accommodation as { id?: unknown } | null;
          const named = given && typeof given === 'object' && typeof given.id === 'string' ? given.id : null;
          if (named !== null && !kept.some(a => a.id === named)) return err(notFound('accommodation', named));
          change = named !== null ? 'changed' : 'added';
          next = named !== null ? kept.map(a => (a.id === named ? input.accommodation : a)) : [...kept, input.accommodation];
          id = named ?? '';
        }
        const value = cleanAccommodations(next, d.newId);
        if (!value.ok)
          return refuse(tx, ctx, input.tenantId, op, input.personId, value.rule, 'Some of the accommodation is not right.', {
            path: value.path,
          });
        if (change === 'added') id = value.value[value.value.length - 1]?.id ?? '';
        const p: SealedPart = {
          tenantId: input.tenantId,
          personId: input.personId,
          sealed: await seal(value.value, ctxOf(input.tenantId, input.personId, 'accommodations')),
          updatedBy: person,
          updatedAt: now,
          revision: input.revision + 1,
        };
        if (!(await tx.enrolment.saveRecordPart('accommodations', p, input.revision))) return err(stale(input.revision));
        await audited(tx, ctx, now, input.tenantId, op, input.personId, ['accommodations', change]);
        // ids only: what the accommodation is stays sealed in the record (an exam reads it with readAccommodations)
        const events = await emit(tx, [
          event(ctx, 'AccommodationChanged', input.personId, input.tenantId, {
            tenantId: input.tenantId,
            personId: input.personId,
            accommodationId: id,
            change,
            revision: p.revision,
          }),
        ]);
        return ok({
          data: {
            record: await recordOf(
              tx,
              input.tenantId,
              input.personId,
              await standing(tx, ctx.principal.id, input.tenantId, input.personId),
            ),
            accommodationId: id,
            change,
          },
          events,
        });
      }),
  );

  bus.handle(
    'enrol.link_guardian',
    async (
      input: {
        tenantId: string;
        learnerId: string;
        linkId?: string;
        guardianId?: string;
        contact: unknown;
        relationship: GuardianRelationship;
        responsibility?: boolean;
        receivesReports?: boolean;
        emergency?: boolean;
        priority?: number;
        revision?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'enrol.link_guardian';
        const now = d.now();
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, { write: true, sealed: true });
        if (!g.ok) return g;
        const places = await tx.enrolment.learnerPlaces(input.tenantId, input.learnerId);
        const may = await allowed(tx, ctx, op, input.tenantId, 'enrolment.manage', places.unitIds, input.learnerId);
        if (!may.ok) return may;
        if (!places.classIds.length && !places.unitIds.length && !(await memberWith(tx, input.tenantId, input.learnerId, 'learner')))
          return err(notFound('learner', input.learnerId));
        const contact = cleanContact(input.contact);
        if (!contact.ok)
          return refuse(tx, ctx, input.tenantId, op, input.learnerId, contact.rule, 'Some of the contact is not right.', {
            path: contact.path,
          });
        const links = await tx.enrolment.guardianLinks(input.tenantId, input.learnerId);
        const was = input.linkId !== undefined ? links.find(l => l.id === input.linkId) : undefined;
        if (input.linkId !== undefined && !was) return err(notFound('guardian', input.linkId));
        if (was && input.revision !== was.revision) return err(stale(was.revision));
        const guardianId = input.guardianId ?? was?.guardianId ?? null;
        if (guardianId !== null) {
          if (guardianId === input.learnerId || !(await memberWith(tx, input.tenantId, guardianId, 'guardian')))
            return refuse(
              tx,
              ctx,
              input.tenantId,
              op,
              guardianId,
              'guardian_unknown',
              'That person is not a guardian in this institution.',
            );
          if (!was && links.some(l => l.guardianId === guardianId))
            return refuse(tx, ctx, input.tenantId, op, guardianId, 'guardian_unknown', 'That guardian is linked to this learner already.', {
              linked: true,
            });
        }
        const id = was?.id ?? safeId('gl_', d.newId());
        const link: GuardianLink = {
          id,
          tenantId: input.tenantId,
          learnerId: input.learnerId,
          guardianId,
          relationship: input.relationship,
          responsibility: input.responsibility ?? was?.responsibility ?? true,
          receivesReports: input.receivesReports ?? was?.receivesReports ?? true,
          emergency: input.emergency ?? was?.emergency ?? true,
          priority: input.priority ?? was?.priority ?? Math.min(9, links.length + 1),
          contactSealed: await seal(contact.value, ctxOf(input.tenantId, id, 'contact')),
          linkedBy: person,
          linkedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.enrolment.saveGuardianLink(link, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
        // a guardian who is a member: the relation guardian_of, so they see what a guardian sees (kept when there already)
        if (guardianId !== null)
          await tx.access.addRelation({
            tenantId: input.tenantId,
            subjectId: guardianId,
            relation: 'guardian_of',
            objectId: input.learnerId,
            createdBy: person,
            createdAt: now,
          });
        await audited(tx, ctx, now, input.tenantId, op, input.learnerId, [was ? 'changed' : 'linked', link.relationship]);
        const events = await emit(tx, [
          event(ctx, 'GuardianLinked', link.id, input.tenantId, {
            tenantId: input.tenantId,
            learnerId: input.learnerId,
            linkId: link.id,
            ...(guardianId !== null ? { guardianId } : {}),
          }),
        ]);
        return ok({ data: guardianView(link, contact.value), events });
      }),
  );
}
