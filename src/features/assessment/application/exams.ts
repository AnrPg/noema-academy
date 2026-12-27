/**
 * A school's exams on the operation bus (plan S1-ASM, docs/adr/087): assess.create, schedule, get, list, get_calendar;
 * the item bank (add_items, list_items, share_items); the blueprint (define_blueprint, check_blueprint); delivery and
 * variants (configure_delivery, generate_variants, preview_variant, compare_variants, get_variant_report);
 * accommodations (apply_accommodations, get_effective_accommodations); oral and practical sheets (start_oral,
 * mark_criterion, get_oral_sheet). Every call runs as the signed-in person in one unit of work, so row-level security
 * applies (src/contracts/authz.ts) and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: an exam's staff — a teacher of its class, a role allowing `learner.assess` in its unit or a unit above, the
 *    managers — make and change it; the tenant's staff (owner, admin, teacher, staff) keep the item bank. Every member
 *    reads an exam's header; a learner reads their own sitting, a guardian their ward's. A tenant the caller does not
 *    belong to answers as not found; a refusal is audited.
 *  · People only: an agent's or a service's change is refused (reason person_acts). Nothing here is made by an AI, and a
 *    result reaches a learner only once a person releases it (S1-MARK): until then a learner's sheet shows no marks.
 *  · The tenant's switch `exams` (docs/adr/016): off, every one of these is refused with the reason switched_off; the data
 *    stays.
 *  · The domain's rules (src/features/assessment/domain): a refusal is input.constraint with params.rule (EXAM_RULES; the
 *    words are inst.exam.problem.<rule> in i18n/inst-exam).
 *  · Accommodations come from the student record of S1-ENR (readAccommodations, opened by the record's cipher) and only for
 *    a caller who may read them there (a teacher of the learner's class, a role allowing `record.support`, a manager);
 *    what an exam applies is sealed in the sitting by the same cipher. Without a key ring they answer
 *    dependency.unavailable (no_key).
 *  · S1-MARK's extension points: a sitting (exam id + learner id) carries the variant, the minutes and the comparability
 *    flag its responses, marks, appeals and item analysis build on; a learner's sheet shows its marks once a person
 *    released the exam's results to that learner (releasedLearners, docs/adr/089).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import { isRunning, type Accommodation, type Construct } from '../../../contracts/enrolment.ts';
import {
  DEFAULT_DELIVERY,
  EXAM_LIMITS as L,
  type AppliedAccommodation,
  type BankItem,
  type Blueprint,
  type CriterionMark,
  type Delivery,
  type Exam,
  type ExamItem,
  type ExamItemVersion,
  type ExamKind,
  type ExamPlan,
  type ExamRule,
  type ItemContent,
  type Sheet,
  type Sitting,
  type Variant,
  type VariantItem,
} from '../../../contracts/exams.ts';
import type { RubricCriterion } from '../../../contracts/feedback.ts';
import type { Reservation } from '../../../contracts/school.ts';
import { holds, type Role, type Tenant } from '../../../contracts/tenancy.ts';
import type { FieldCipher } from '../../../ports/field-cipher.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check, personFacts, unitFacts } from '../../identity/application/access.ts';
import { authorize } from '../../identity/domain/authorize.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { effectiveCalendar } from '../../org/application/school.ts';
import { dayStatus } from '../../org/domain/calendar.ts';
import { tenantTimeZone } from '../../planning/application/schedule.ts';
import { addDays, dayAt, daysBetween, instantOf } from '../../planning/domain/schedule/time.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { readAccommodations } from '../../enrolment/application/life.ts';
import { maxPointsOf, rubricProblem } from '../../assignments/domain/grading.ts';
import { applyTo, type Decision } from '../domain/accommodations.ts';
import { checkBlueprint, cleanBlueprint, marksPlan } from '../domain/blueprint.ts';
import { cleanContent, cleanFamily, withValues } from '../domain/items.ts';
import { newSeed } from '../domain/seed.ts';
import { releasedLearners } from './marking.ts';
import {
  bankDifficulty,
  cellsMatch,
  comparability,
  drawVariant,
  inSeedOrder,
  oralCheckFor,
  totalsOf,
  variantSeed,
} from '../domain/variants.ts';

export interface ExamDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
  /** the student record's cipher (S1-ENR): opens accommodations and seals what an exam applies; null: none configured */
  readonly cipher: FieldCipher | null;
}

const MIN = 60_000;
const DAY_MS = 86_400_000;
/** how far ahead of the server's clock a device's mark may be dated (clocks drift) */
const CLOCK_SLACK = 5 * MIN;
const MANAGERS: readonly Role[] = ['owner', 'admin'];
const STAFF_ROLES: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];
const ROOM_KINDS: ReadonlySet<string> = new Set(['room', 'lab', 'hall']);

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
/** a refusal by a rule of the domain: params.rule (and what the words need) */
export const examRule = (rule: ExamRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
const noKey = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'the key that seals learners’ records is not configured on this server', {
    params: { rule: 'no_key', dependency: 'record_keys' },
  });
const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';
/** the seal's context of what an exam applied to a learner (a value moved to another sitting does not open) */
const appliedCtx = (tenantId: string, examId: string, learnerId: string): string => `${tenantId}|${examId}|${learnerId}|applied`;

/* ── L4-ICS's extension points: a person's exams in their calendar feed ───────────────────────────────────────────── */

/** the units above (and at) the units of a learner's places: where an exam set for a unit reaches them */
async function placesOf(tx: TenancyTx, tenantId: string, learnerId: string): Promise<{ classes: Set<string>; units: Set<string> }> {
  const places = await tx.enrolment.learnerPlaces(tenantId, learnerId);
  const classes = new Set(places.classIds);
  const units = new Set<string>();
  const up = async (unitId: string | null) => {
    if (unitId !== null) for (const a of await tx.school.ancestors(tenantId, unitId)) units.add(a.unitId);
  };
  for (const c of classes) await up((await tx.school.unitOfClass(tenantId, c))?.id ?? null);
  for (const u of places.unitIds) await up(u);
  return { classes, units };
}

/**
 * The scheduled exams a learner sits that start in [from, to), each with their sitting when there is one (their own
 * minutes and room), as the person asking may read them: the learner themselves, or a guardian of theirs (row-level
 * security: inst.exam_sittings). An exam of their class, or one set for a unit their class or place is in.
 */
export async function examsOfLearner(
  tx: TenancyTx,
  tenantId: string,
  learnerId: string,
  from: number,
  to: number,
): Promise<readonly { readonly exam: Exam; readonly sitting: Sitting | null }[]> {
  const { classes, units } = await placesOf(tx, tenantId, learnerId);
  const sittings = new Map((await tx.exams.sittingsOf(tenantId, learnerId)).map(x => [x.examId, x]));
  return (await tx.exams.exams(tenantId, { from, to }))
    .filter(
      e =>
        e.status === 'scheduled' &&
        (sittings.has(e.id) || (e.classId !== null ? classes.has(e.classId) : e.unitId !== null && units.has(e.unitId))),
    )
    .map(exam => ({ exam, sitting: sittings.get(exam.id) ?? null }));
}

/**
 * The scheduled exams that start in [from, to) and are sat in a class the person asking teaches: its own, or one set for
 * a unit the class is in.
 */
export async function examsTaughtBy(tx: TenancyTx, tenantId: string, from: number, to: number): Promise<readonly Exam[]> {
  const standings = await tx.classroom.standings(tenantId);
  const teaching = [...standings].filter(([, x]) => x.teacher).map(([c]) => c);
  if (!teaching.length) return [];
  const classes = new Set(teaching);
  const units = new Set<string>();
  for (const c of teaching) {
    const u = (await tx.school.unitOfClass(tenantId, c))?.id ?? null;
    if (u !== null) for (const a of await tx.school.ancestors(tenantId, u)) units.add(a.unitId);
  }
  return (await tx.exams.exams(tenantId, { from, to })).filter(
    e => e.status === 'scheduled' && (e.classId !== null ? classes.has(e.classId) : e.unitId !== null && units.has(e.unitId)),
  );
}

/* ── views ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export const examView = (e: Exam): Record<string, unknown> => ({
  id: e.id,
  tenantId: e.tenantId,
  termId: e.termId,
  ...(e.classId !== null ? { classId: e.classId } : {}),
  ...(e.unitId !== null ? { unitId: e.unitId } : {}),
  title: e.title,
  kind: e.kind,
  measures: e.measures,
  minutes: e.minutes,
  ...(e.day !== null ? { day: e.day } : {}),
  ...(e.starts !== null ? { starts: e.starts } : {}),
  ...(e.startsAt !== null ? { startsAt: iso(e.startsAt), endsAt: iso(e.startsAt + e.minutes * MIN) } : {}),
  ...(e.timeZone !== null ? { timeZone: e.timeZone } : {}),
  rooms: e.rooms,
  status: e.status,
  revision: e.revision,
});

const bankItemView = (b: BankItem): Record<string, unknown> => ({
  id: b.item.id,
  ...(b.item.unitId !== null ? { unitId: b.item.unitId } : {}),
  sharedWith: b.item.sharedWith,
  ...(b.item.family !== null ? { family: b.item.family } : {}),
  status: b.item.status,
  version: b.item.version,
  ...b.content,
  updatedAt: iso(b.item.updatedAt),
});

/** A sitting as shown; with `numbers` null its variant is left out (a blind marker's view, S2-08). */
const sittingView = (s: Sitting, numbers: ReadonlyMap<string, number> | null): Record<string, unknown> => ({
  learnerId: s.learnerId,
  ...(s.classId !== null ? { classId: s.classId } : {}),
  ...(s.variantId !== null && numbers !== null ? { variantId: s.variantId } : {}),
  ...(s.variantId !== null && numbers?.has(s.variantId) ? { variantNumber: numbers.get(s.variantId) } : {}),
  minutes: s.minutes,
  ...(s.roomId !== null ? { roomId: s.roomId } : {}),
  accommodated: s.accommodated,
  comparable: s.comparable,
  pending: s.pending,
  oralCheck: s.oralCheck,
  status: s.status,
  revision: s.revision,
});

const deliveryView = (d: Delivery): Record<string, unknown> => ({
  mode: d.mode,
  per: d.per,
  ...(d.seats !== null ? { seats: d.seats } : {}),
  tolerance: d.tolerance,
  shuffleItems: d.shuffleItems,
  shuffleOptions: d.shuffleOptions,
  tools: d.tools,
  ...(d.oralCheck ? { oralCheck: d.oralCheck } : {}),
  releaseAfterApproval: d.releaseAfterApproval,
});

const blueprintView = (b: Blueprint): Record<string, unknown> => ({
  dimension: b.dimension,
  levels: b.levels,
  cells: b.cells,
  ...(b.unitId !== null ? { unitId: b.unitId } : {}),
});

const variantSummary = (v: Variant, b: Blueprint | null, learners: readonly string[]): Record<string, unknown> => ({
  id: v.id,
  number: v.number,
  generation: v.generation,
  items: v.items.length,
  difficulty: v.difficulty,
  points: v.points,
  cellsMatch: b !== null && cellsMatch(v, b),
  ...(learners.length ? { learners } : {}),
});

const appliedView = (a: AppliedAccommodation): Record<string, unknown> => ({
  accommodationId: a.accommodationId,
  kind: a.kind,
  ...(a.extraTimePercent !== undefined ? { extraTimePercent: a.extraTimePercent } : {}),
  ...(a.textScalePercent !== undefined ? { textScalePercent: a.textScalePercent } : {}),
  ...(a.breakMinutesPerHour !== undefined ? { breakMinutesPerHour: a.breakMinutesPerHour } : {}),
  constructs: a.constructs,
  changesWhatIsMeasured: a.constructs.length > 0,
  decision: a.decision,
  ...(a.decidedBy !== null ? { decidedBy: a.decidedBy } : {}),
  ...(a.decidedAt !== null ? { decidedAt: iso(a.decidedAt) } : {}),
});

/** A rubric as given (a level's description is optional), or null when it is not one. */
const cleanRubric = (v: unknown): RubricCriterion[] | null => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return null;
  const out = (v as { id: string; title: string; levels: { id: string; label: string; points: number; description?: string }[] }[]).map(
    c => ({
      id: c.id,
      title: c.title.trim(),
      levels: c.levels.map(l => ({ id: l.id, label: l.label.trim(), points: l.points, description: l.description ?? '' })),
    }),
  );
  return rubricProblem(out) === null ? out : null;
};

interface ItemInput extends Partial<Omit<ItemContent, 'options' | 'params' | 'tags' | 'outcomes' | 'levels'>> {
  readonly itemId?: string;
  readonly version?: number;
  readonly family?: string;
  readonly retire?: boolean;
  readonly options?: readonly string[];
  readonly params?: readonly unknown[];
  readonly tags?: readonly string[];
  readonly outcomes?: readonly string[];
  readonly levels?: readonly unknown[];
}
const CONTENT_KEYS = ['kind', 'stem', 'options', 'key', 'points', 'outcomes', 'levels', 'difficulty', 'params', 'tags'] as const;

export function handleExamOperations(bus: OperationBus, d: ExamDeps): void {
  const event = (ctx: CallContext, name: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/assess',
    type: `noema.assess.${name}.v1`,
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
    rule: ExamRule,
    message: string,
    extra: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(examRule(rule, message, extra));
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
  const cipher = (): FieldCipher => d.cipher as FieldCipher;

  /**
   * The gate of every operation: the caller belongs to the tenant (else not found), the feature is on (else switched_off),
   * and a change is a person's (an agent's is refused) by someone not being erased (rule erasing).
   */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'exams'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && automated(ctx)) {
      await denied(tx, ctx, tenantId, op, null, 'person_acts');
      return err(forbidden(op, 'person_acts'));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(examRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    return ok(member.value.tenant as Tenant);
  };

  /* ── who may ────────────────────────────────────────────────────────────────────────────────────────────────────── */

  const isManager = async (tx: TenancyTx, tenantId: string): Promise<boolean> => holds(await tx.tenancy.myMembership(tenantId), MANAGERS);
  const isStaffMember = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
    holds(await tx.tenancy.myMembership(tenantId), STAFF_ROLES);
  /** a role given in the unit or above that allows `action` (S1-HIER) */
  const mayInUnit = async (
    tx: TenancyTx,
    person: string,
    tenantId: string,
    unitId: string | null,
    action: UnitAction,
  ): Promise<boolean> => {
    if (unitId === null) return false;
    const unit = await unitFacts(tx, tenantId, unitId, person);
    return !!unit && unit.grants.some(g => g.actions.includes(action));
  };
  /** an exam's staff: a manager, a teacher of its class, a role allowing learner.assess in its unit or above */
  const staffOf = async (
    tx: TenancyTx,
    person: string,
    tenantId: string,
    place: { classId: string | null; unitId: string | null },
  ): Promise<boolean> =>
    (await isManager(tx, tenantId)) ||
    (place.classId !== null && (await tx.classroom.standing(tenantId, place.classId)).teacher) ||
    (await mayInUnit(tx, person, tenantId, place.unitId, 'learner.assess'));
  /**
   * May the caller read a learner's accommodations (as S1-ENR's record says: a manager, a role allowing record.support
   * where the learner is, a teacher of one of their classes)?
   */
  const readsAccommodations = async (tx: TenancyTx, person: string, tenantId: string, learnerId: string): Promise<boolean> => {
    if (await isManager(tx, tenantId)) return true;
    const places = await tx.enrolment.learnerPlaces(tenantId, learnerId);
    for (const c of places.classIds) if ((await tx.classroom.standing(tenantId, c)).teacher) return true;
    const own = await personFacts(tx, tenantId);
    const me = { id: person, kind: 'person' as const };
    if (authorize(me, 'record.support', { tenantId }, own, { now: d.now() }).allow) return true;
    for (const u of new Set(places.unitIds)) if (await mayInUnit(tx, person, tenantId, u, 'record.support')) return true;
    return false;
  };
  /** whether the caller is the learner or one of their guardians */
  const ownOrWard = async (tx: TenancyTx, person: string, tenantId: string, learnerId: string): Promise<boolean> => {
    if (person === learnerId) return true;
    const facts = await personFacts(tx, tenantId);
    return facts.relations.some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === learnerId);
  };

  /* ── places and learners ────────────────────────────────────────────────────────────────────────────────────────── */

  const unitOfClass = async (tx: TenancyTx, tenantId: string, classId: string): Promise<string | null> =>
    (await tx.school.unitOfClass(tenantId, classId))?.id ?? null;
  /** the unit and every unit above it */
  const upFrom = async (tx: TenancyTx, tenantId: string, unitId: string | null): Promise<string[]> =>
    unitId === null ? [] : (await tx.school.ancestors(tenantId, unitId)).map(a => a.unitId);
  /** the classes an exam is sat in: its class, or every class below its unit */
  const classesOf = async (tx: TenancyTx, e: Pick<Exam, 'tenantId' | 'classId' | 'unitId'>): Promise<string[]> => {
    if (e.classId !== null) return [e.classId];
    if (e.unitId === null) return [];
    const below = new Set((await tx.school.descendants(e.tenantId, e.unitId)).map(s => s.unitId));
    below.add(e.unitId);
    return (await tx.school.units(e.tenantId, { archived: false }))
      .filter(u => below.has(u.id) && u.classId !== null)
      .map(u => u.classId as string)
      .sort();
  };
  /** the learners enrolled now in the classes an exam is sat in, with their class (by learner) */
  const learnersOf = async (tx: TenancyTx, e: Pick<Exam, 'tenantId' | 'classId' | 'unitId'>): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    for (const c of await classesOf(tx, e))
      for (const m of await tx.classroom.members(c))
        if (m.role === 'learner' && m.until === null && isRunning(m.state) && !out.has(m.personId)) out.set(m.personId, c);
    return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
  };
  /** the units whose items reach a place: the unit, every unit above it, and the school's own (null) */
  const bankUnits = async (tx: TenancyTx, tenantId: string, unitId: string | null): Promise<(string | null)[]> => [
    null,
    ...(await upFrom(tx, tenantId, unitId)),
  ];

  /** An exam with the caller's standing, or the refusal (not found; not its staff when `staff`). */
  const examFor = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    examId: string,
    staffOnly: boolean,
  ): Promise<Result<{ exam: Exam; staff: boolean }>> => {
    const exam = await tx.exams.exam(tenantId, examId);
    if (!exam) return err(notFound('exam', examId));
    const staff = await staffOf(tx, ctx.principal.id, tenantId, exam);
    if (staffOnly && !staff) return notAllowed(tx, ctx, tenantId, op, examId);
    return ok({ exam, staff });
  };
  const planOf = async (tx: TenancyTx, e: Exam): Promise<ExamPlan> => {
    const p = await tx.exams.plan(e.tenantId, e.id);
    if (!p) throw new NoemaError('invariant.failed', `exam ${e.id} has no plan`);
    return p;
  };
  /** the minutes the exam's rooms are held: the longest of its learners' (extra time and rest breaks) */
  const longest = async (tx: TenancyTx, e: Exam): Promise<number> =>
    Math.max(e.minutes, ...(await tx.exams.sittings(e.tenantId, e.id)).map(s => s.minutes));
  /** The exam has begun (its start has passed, or a learner's sitting is under way): its variants stay as they are. */
  const begun = async (tx: TenancyTx, e: Exam): Promise<boolean> =>
    (e.startsAt !== null && e.startsAt <= d.now()) || (await tx.exams.sittings(e.tenantId, e.id)).some(s => s.status !== 'planned');

  /** Reserve rooms for [from, to); null when one is taken (rolled back by the caller). */
  const reserveRooms = async (
    tx: TenancyTx,
    person: string,
    e: Exam,
    rooms: readonly string[],
    from: number,
    to: number,
  ): Promise<string[] | { clash: string }> => {
    const ids: string[] = [];
    for (const roomId of rooms) {
      const r: Reservation = {
        id: safeId('rv_', d.newId()),
        tenantId: e.tenantId,
        resourceId: roomId,
        startsAt: from,
        endsAt: to,
        title: e.title,
        classId: e.classId,
        reservedBy: person,
        reservedAt: d.now(),
        status: 'active',
        cancelledBy: null,
        cancelledAt: null,
      };
      if (!(await tx.school.reserve(r))) return { clash: roomId };
      ids.push(r.id);
    }
    return ids;
  };
  /** Give back an exam's reservations (those of its rooms, or all); throws when one may not be given back. */
  const release = async (
    tx: TenancyTx,
    op: string,
    person: string,
    e: Exam,
    which: (r: Reservation) => boolean = () => true,
  ): Promise<string[]> => {
    const kept: string[] = [];
    for (const id of e.reservations) {
      const r = await tx.school.reservation(e.tenantId, id);
      if (!r || r.status !== 'active') continue;
      if (!which(r)) {
        kept.push(id);
        continue;
      }
      if (!(await tx.school.cancelReservation(e.tenantId, id, person, d.now()))) throw forbidden(op, 'reservation_not_yours');
    }
    return kept;
  };

  const openApplied = async (s: Sitting): Promise<AppliedAccommodation[]> =>
    s.accommodationsSealed === null
      ? []
      : (JSON.parse(await cipher().open(s.accommodationsSealed, appliedCtx(s.tenantId, s.examId, s.learnerId))) as AppliedAccommodation[]);

  const newSitting = (e: Exam, learnerId: string, classId: string | null, person: string): Sitting => ({
    tenantId: e.tenantId,
    examId: e.id,
    classId,
    unitId: e.unitId,
    learnerId,
    variantId: null,
    minutes: e.minutes,
    roomId: null,
    accommodationsSealed: null,
    accommodated: false,
    comparable: true,
    pending: false,
    oralCheck: false,
    status: 'planned',
    oralStartedAt: null,
    updatedBy: person,
    updatedAt: d.now(),
    revision: 0,
  });
  const saveSitting = async (tx: TenancyTx, s: Sitting): Promise<Sitting> => {
    const next = { ...s, revision: s.revision + 1 };
    if (!(await tx.exams.saveSitting(next, s.revision))) throw stale(s.revision);
    return next;
  };

  // ── exams of a term ───────────────────────────────────────────────────────────────────────────────────────────────

  bus.handle(
    'assess.create',
    async (
      input: {
        tenantId: string;
        termId: string;
        classId?: string;
        unitId?: string;
        title: string;
        kind: ExamKind;
        measures?: Construct[];
        minutes: number;
        rubric?: unknown;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.create';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if ((input.classId === undefined) === (input.unitId === undefined))
          return refuse(tx, ctx, input.tenantId, op, null, 'class_or_unit', 'An exam is for one class or for the classes of one unit.');
        let unitId: string | null = input.unitId ?? null;
        if (input.classId !== undefined) {
          const c = await tx.classroom.space(input.classId);
          if (c?.tenantId !== input.tenantId && !(await tx.school.unitOfClass(input.tenantId, input.classId)))
            return err(notFound('class', input.classId));
          unitId = await unitOfClass(tx, input.tenantId, input.classId);
        } else if (!(await tx.school.unit(input.tenantId, unitId as string)))
          return refuse(tx, ctx, input.tenantId, op, unitId, 'unit_unknown', 'There is no such unit.');
        const place = { classId: input.classId ?? null, unitId };
        if (!(await staffOf(tx, person, input.tenantId, place))) return notAllowed(tx, ctx, input.tenantId, op, input.classId ?? unitId);
        const term = await tx.school.period(input.tenantId, input.termId);
        if (!term) return refuse(tx, ctx, input.tenantId, op, input.termId, 'term_unknown', 'There is no such term.');
        if (term.kind !== 'term') return refuse(tx, ctx, input.tenantId, op, input.termId, 'not_a_term', 'That period is not a term.');
        if (unitId !== null && !(await upFrom(tx, input.tenantId, unitId)).includes(term.unitId))
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.termId,
            'term_unknown',
            'That term is not in the calendar of this class or unit.',
          );
        const rubric = cleanRubric(input.rubric);
        if (!rubric) return refuse(tx, ctx, input.tenantId, op, null, 'rubric_invalid', 'The rubric is not a valid one.');
        const now = d.now();
        const exam: Exam = {
          id: safeId('ex_', d.newId()),
          tenantId: input.tenantId,
          termId: term.id,
          classId: place.classId,
          unitId,
          title: input.title.trim(),
          kind: input.kind,
          measures: [...new Set(input.measures ?? [])],
          minutes: input.minutes,
          day: null,
          starts: null,
          startsAt: null,
          timeZone: null,
          rooms: [],
          reservations: [],
          status: 'draft',
          createdBy: person,
          createdAt: now,
          updatedBy: person,
          updatedAt: now,
          revision: 1,
        };
        const plan: ExamPlan = {
          tenantId: exam.tenantId,
          examId: exam.id,
          classId: exam.classId,
          unitId,
          blueprint: null,
          delivery: DEFAULT_DELIVERY,
          rubric,
          seed: newSeed(d.random),
          generation: 0,
          updatedBy: person,
          updatedAt: now,
          revision: 1,
        };
        await tx.exams.createExam(exam, plan);
        await audited(tx, ctx, now, exam.tenantId, op, exam.id);
        const events = await emit(tx, [
          event(ctx, 'AssessmentCreated', exam.id, exam.tenantId, {
            tenantId: exam.tenantId,
            examId: exam.id,
            termId: exam.termId,
            ...(exam.classId !== null ? { classId: exam.classId } : {}),
            ...(exam.unitId !== null ? { unitId: exam.unitId } : {}),
            kind: exam.kind,
          }),
        ]);
        return ok({ data: { exam: examView(exam) }, events });
      }),
  );

  bus.handle(
    'assess.schedule',
    async (
      input: { tenantId: string; examId: string; revision: number; day?: string; starts?: string; rooms?: string[]; cancel?: boolean },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.schedule';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
        if (!found.ok) return found;
        const e = found.value.exam;
        if (e.revision !== input.revision) return err(stale(e.revision));
        if (e.status === 'cancelled') return refuse(tx, ctx, e.tenantId, op, e.id, 'cancelled', 'This exam was called off.');
        const now = d.now();
        let next: Exam;
        if (input.cancel) {
          await release(tx, op, person, e);
          next = { ...e, status: 'cancelled', reservations: [], updatedBy: person, updatedAt: now, revision: e.revision + 1 };
        } else {
          const day = input.day ?? e.day;
          const starts = input.starts ?? e.starts;
          const rooms = [...new Set(input.rooms ?? e.rooms)];
          if (day === null || starts === null)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'start_time', 'An exam needs its day and its start time.');
          const term = await tx.school.period(e.tenantId, e.termId);
          if (!term) return refuse(tx, ctx, e.tenantId, op, e.termId, 'term_unknown', 'Its term is no longer in the calendar.');
          if (day < term.startsOn || day > term.endsOn)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'outside_term', 'That day is outside the exam’s term.', {
              from: term.startsOn,
              to: term.endsOn,
            });
          const cal = e.unitId !== null ? await effectiveCalendar(tx, e.tenantId, e.unitId) : { periods: [term], schoolDays: undefined };
          if (!dayStatus(day, cal.periods, cal.schoolDays).schoolDay)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'not_school_day', 'That day is not a school day.', { day });
          const timeZone = await tenantTimeZone(tx, e.tenantId);
          const startsAt = instantOf(day, starts, timeZone);
          if (startsAt <= now) return refuse(tx, ctx, e.tenantId, op, e.id, 'start_time', 'That start has passed.');
          for (const roomId of rooms) {
            const r = await tx.school.resource(e.tenantId, roomId);
            if (!r || !ROOM_KINDS.has(r.kind))
              return refuse(tx, ctx, e.tenantId, op, roomId, 'room_unknown', 'There is no such room.', { roomId });
          }
          const ends = startsAt + (await longest(tx, e)) * MIN;
          // a clash with anyone else's booking is answered before anything is given back
          const mine = new Set(e.reservations);
          for (const roomId of rooms) {
            const clash = (await tx.school.reservations(e.tenantId, [roomId], startsAt, ends)).find(r => !mine.has(r.id));
            if (clash)
              return refuse(tx, ctx, e.tenantId, op, roomId, 'room_clash', 'That room is booked then.', {
                roomId,
                reservationId: clash.id,
                from: iso(clash.startsAt),
                to: iso(clash.endsAt),
              });
          }
          const roomSet = new Set(e.rooms);
          const kept = await release(tx, op, person, e, r => roomSet.has(r.resourceId));
          const ids = await reserveRooms(tx, person, { ...e, startsAt }, rooms, startsAt, ends);
          if (!Array.isArray(ids)) throw examRule('room_clash', 'That room is booked then.', { roomId: ids.clash });
          next = {
            ...e,
            day,
            starts,
            startsAt,
            timeZone,
            rooms,
            reservations: [...kept, ...ids],
            status: 'scheduled',
            updatedBy: person,
            updatedAt: now,
            revision: e.revision + 1,
          };
        }
        if (!(await tx.exams.saveExam(next, e.revision))) return err(stale(e.revision));
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          event(ctx, 'AssessmentScheduled', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            status: next.status,
            ...(next.day !== null ? { day: next.day } : {}),
            rooms: next.rooms,
          }),
        ]);
        return ok({ data: { exam: examView(next) }, events });
      }),
  );

  bus.handle('assess.get', async (input: { tenantId: string; examId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.get';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, false);
      if (!found.ok) return found;
      const { exam: e, staff } = found.value;
      // row-level security gives a learner their own sitting and a guardian their ward's; staff every one
      const sittings = await tx.exams.sittings(e.tenantId, e.id);
      if (!staff) return ok({ data: { exam: examView(e), staff, sittings: sittings.map(s => sittingView(s, new Map())) } });
      const [plan, variants] = await Promise.all([planOf(tx, e), tx.exams.variants(e.tenantId, e.id)]);
      // while a blind marking's names are hidden, nobody learns whose paper is which variant (S2-08, S2-R2-01)
      const numbers = (await blindMarker(tx, e)) ? null : new Map(variants.map(v => [v.id, v.number]));
      return ok({
        data: {
          exam: examView(e),
          staff,
          ...(plan.blueprint ? { blueprint: blueprintView(plan.blueprint) } : {}),
          delivery: deliveryView(plan.delivery),
          rubric: plan.rubric,
          planRevision: plan.revision,
          generation: plan.generation,
          sittings: sittings.map(s => sittingView(s, numbers)),
        },
      });
    }),
  );

  /** The classes and units whose exams a learner or a guardian sees (their own and their wards'); null: they see all. */
  const visibleTo = async (
    tx: TenancyTx,
    person: string,
    tenantId: string,
  ): Promise<{ classes: Set<string>; units: Set<string> } | null> => {
    if (await isStaffMember(tx, tenantId)) return null;
    const facts = await personFacts(tx, tenantId);
    const people = [person, ...facts.relations.filter(r => r.subjectId === person && r.relation === 'guardian_of').map(r => r.objectId)];
    const classes = new Set<string>();
    const units = new Set<string>();
    for (const p of new Set(people)) {
      const places = await tx.enrolment.learnerPlaces(tenantId, p);
      for (const c of places.classIds) {
        classes.add(c);
        for (const u of await upFrom(tx, tenantId, await unitOfClass(tx, tenantId, c))) units.add(u);
      }
      for (const u of places.unitIds) for (const a of await upFrom(tx, tenantId, u)) units.add(a);
    }
    return { classes, units };
  };
  const sees = (v: { classes: Set<string>; units: Set<string> } | null, e: Exam): boolean =>
    v === null || (e.classId !== null ? v.classes.has(e.classId) : e.unitId !== null && v.units.has(e.unitId));
  /** a span of days as instants in the tenant's zone, or null when it is not one (to before from, or too long) */
  const spanOf = (from: string, to: string, timeZone: string): { from: number; to: number } | null => {
    const n = daysBetween(from, to);
    if (n < 0 || n >= L.maxReadDays) return null;
    return { from: instantOf(from, '00:00', timeZone), to: instantOf(addDays(to, 1), '00:00', timeZone) };
  };
  /** an exam's place matches a class (its own, or a unit above the class) or a unit (it or below) */
  const placeFilter = async (tx: TenancyTx, tenantId: string, q: { classId?: string; unitId?: string }): Promise<(e: Exam) => boolean> => {
    if (q.classId !== undefined) {
      const above = new Set(await upFrom(tx, tenantId, await unitOfClass(tx, tenantId, q.classId)));
      const classId = q.classId;
      return e => e.classId === classId || (e.classId === null && e.unitId !== null && above.has(e.unitId));
    }
    if (q.unitId !== undefined) {
      const below = new Set((await tx.school.descendants(tenantId, q.unitId)).map(s => s.unitId));
      below.add(q.unitId);
      return e => e.unitId !== null && below.has(e.unitId);
    }
    return () => true;
  };

  bus.handle(
    'assess.list',
    async (
      input: { tenantId: string; termId?: string; classId?: string; unitId?: string; kind?: ExamKind; from?: string; to?: string },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.list';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const timeZone = await tenantTimeZone(tx, input.tenantId);
        let span: { from: number; to: number } | null = null;
        if (input.from !== undefined || input.to !== undefined) {
          const from = input.from ?? addDays(input.to as string, -(L.maxReadDays - 1));
          span = spanOf(from, input.to ?? addDays(from, L.maxReadDays - 1), timeZone);
          if (!span) return refuse(tx, ctx, input.tenantId, op, null, 'range', 'Choose a span of at most 400 days, the first day first.');
        }
        const [all, visible, place] = await Promise.all([
          tx.exams.exams(input.tenantId, {
            ...(input.termId !== undefined ? { termId: input.termId } : {}),
            ...(input.kind !== undefined ? { kind: input.kind } : {}),
            ...(span ? span : {}),
          }),
          visibleTo(tx, ctx.principal.id, input.tenantId),
          placeFilter(tx, input.tenantId, input),
        ]);
        return ok({ data: { timeZone, exams: all.filter(e => sees(visible, e) && place(e)).map(examView) } });
      }),
  );

  bus.handle(
    'assess.get_calendar',
    async (input: { tenantId: string; from: string; to: string; classId?: string; unitId?: string; roomId?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.get_calendar';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const timeZone = await tenantTimeZone(tx, input.tenantId);
        const span = spanOf(input.from, input.to, timeZone);
        if (!span) return refuse(tx, ctx, input.tenantId, op, null, 'range', 'Choose a span of at most 400 days, the first day first.');
        const all = await tx.exams.exams(input.tenantId, span);
        const visible = await visibleTo(tx, person, input.tenantId);
        let pick: (e: Exam) => boolean;
        if (input.roomId !== undefined) {
          const roomId = input.roomId;
          pick = e => e.rooms.includes(roomId);
        } else if (input.classId !== undefined || input.unitId !== undefined) pick = await placeFilter(tx, input.tenantId, input);
        else {
          // by default the caller's own: the classes they learn or teach in (and their wards')
          const standings = await tx.classroom.standings(input.tenantId);
          const mine = new Set([...standings].filter(([, s]) => s.teacher || s.member).map(([c]) => c));
          const above = new Set<string>();
          for (const c of mine) for (const u of await upFrom(tx, input.tenantId, await unitOfClass(tx, input.tenantId, c))) above.add(u);
          for (const c of visible?.classes ?? []) mine.add(c);
          for (const u of visible?.units ?? []) above.add(u);
          pick = e => (e.classId !== null ? mine.has(e.classId) : e.unitId !== null && above.has(e.unitId));
        }
        const byDay = new Map<string, Record<string, unknown>[]>();
        for (const e of all)
          if (e.day !== null && e.status === 'scheduled' && sees(visible, e) && pick(e))
            byDay.set(e.day, [...(byDay.get(e.day) ?? []), examView(e)]);
        const days = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, exams]) => ({ day, exams }));
        return ok({ data: { timeZone, from: input.from, to: input.to, days } });
      }),
  );

  // ── the item bank ─────────────────────────────────────────────────────────────────────────────────────────────────

  bus.handle('assess.add_items', async (input: { tenantId: string; unitId?: string; items: ItemInput[] }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.add_items';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      if (!(await isStaffMember(tx, input.tenantId))) return notAllowed(tx, ctx, input.tenantId, op, null);
      const unitId = input.unitId ?? null;
      if (unitId !== null && !(await tx.school.unit(input.tenantId, unitId)))
        return refuse(tx, ctx, input.tenantId, op, unitId, 'unit_unknown', 'There is no such unit.');
      const now = d.now();
      // what every item names must be there: the tenant's outcomes
      const named = [...new Set(input.items.flatMap(i => i.outcomes ?? []))];
      const known = new Set((await tx.plans.outcomesById(input.tenantId, named)).map(o => o.id));
      const out: BankItem[] = [];
      for (const [k, it] of input.items.entries()) {
        const at = `items/${String(k)}`;
        const family = cleanFamily(it.family);
        if (family === undefined)
          return refuse(tx, ctx, input.tenantId, op, null, 'item_invalid', 'An item is not complete.', { path: `${at}/family` });
        const unknown = (it.outcomes ?? []).find(o => !known.has(o));
        if (unknown !== undefined)
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            unknown,
            'outcome_unknown',
            'An item names a learning outcome the school does not have.',
            { outcomeId: unknown, path: at },
          );
        const hasContent = CONTENT_KEYS.some(key => it[key] !== undefined);
        const cleaned = hasContent ? cleanContent(it) : null;
        if (cleaned && !cleaned.ok)
          return refuse(tx, ctx, input.tenantId, op, it.itemId ?? null, 'item_invalid', 'An item is not complete.', {
            path: `${at}/${cleaned.path}`,
          });
        const content = cleaned?.ok ? cleaned.value : null;
        if (it.itemId === undefined) {
          if (!content)
            return refuse(tx, ctx, input.tenantId, op, null, 'item_invalid', 'An item is not complete.', { path: `${at}/stem` });
          const item: ExamItem = {
            id: safeId('xi_', d.newId()),
            tenantId: input.tenantId,
            unitId,
            sharedWith: [],
            family,
            status: it.retire ? 'retired' : 'active',
            version: 1,
            createdBy: person,
            createdAt: now,
            updatedBy: person,
            updatedAt: now,
          };
          await tx.exams.addItem(item, { tenantId: item.tenantId, itemId: item.id, version: 1, content, madeBy: person, madeAt: now });
          out.push({ item, content });
          continue;
        }
        const was = await tx.exams.item(input.tenantId, it.itemId);
        if (!was)
          return refuse(tx, ctx, input.tenantId, op, it.itemId, 'item_unknown', 'There is no such item in the bank.', {
            itemId: it.itemId,
          });
        if (it.version !== undefined && it.version !== was.version) return err(stale(was.version));
        const item: ExamItem = {
          ...was,
          family: it.family !== undefined ? family : was.family,
          status: it.retire === undefined ? was.status : it.retire ? 'retired' : 'active',
          version: content ? was.version + 1 : was.version,
          updatedBy: person,
          updatedAt: now,
        };
        const next: ExamItemVersion | undefined = content
          ? { tenantId: item.tenantId, itemId: item.id, version: item.version, content, madeBy: person, madeAt: now }
          : undefined;
        if (!(await tx.exams.saveItem(item, was.version, next))) return notAllowed(tx, ctx, input.tenantId, op, was.id);
        const current = content ?? (await tx.exams.itemVersions(item.tenantId, [{ itemId: item.id, version: item.version }]))[0]?.content;
        if (current) out.push({ item, content: current });
      }
      await audited(
        tx,
        ctx,
        now,
        input.tenantId,
        op,
        unitId,
        out.map(b => b.item.id),
      );
      const events = await emit(tx, [
        event(ctx, 'ItemsAdded', unitId ?? input.tenantId, input.tenantId, {
          tenantId: input.tenantId,
          ...(unitId !== null ? { unitId } : {}),
          items: out.map(b => ({ itemId: b.item.id, version: b.item.version })),
        }),
      ]);
      return ok({ data: { items: out.map(bankItemView) }, events });
    }),
  );

  bus.handle(
    'assess.list_items',
    async (
      input: {
        tenantId: string;
        classId?: string;
        unitId?: string;
        outcomeId?: string;
        level?: string;
        family?: string;
        tag?: string;
        retired?: boolean;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.list_items';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        if (!(await isStaffMember(tx, input.tenantId))) return notAllowed(tx, ctx, input.tenantId, op, null);
        let units: (string | null)[];
        if (input.classId !== undefined) units = await bankUnits(tx, input.tenantId, await unitOfClass(tx, input.tenantId, input.classId));
        else if (input.unitId !== undefined) units = await bankUnits(tx, input.tenantId, input.unitId);
        else units = [null, ...(await tx.school.units(input.tenantId, { archived: false })).map(u => u.id)];
        const bank = await tx.exams.bank(input.tenantId, { units, retired: input.retired ?? false });
        const items = bank.filter(
          b =>
            (input.outcomeId === undefined || b.content.outcomes.includes(input.outcomeId)) &&
            (input.level === undefined || b.content.levels.some(l => l.value === input.level)) &&
            (input.family === undefined || b.item.family === input.family) &&
            (input.tag === undefined || b.content.tags.includes(input.tag)),
        );
        return ok({ data: { items: items.map(bankItemView) } });
      }),
  );

  bus.handle('assess.share_items', async (input: { tenantId: string; itemIds: string[]; add?: string[]; remove?: string[] }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.share_items';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const manager = await isManager(tx, input.tenantId);
      const add = [...new Set(input.add ?? [])];
      const remove = new Set(input.remove ?? []);
      for (const u of add) {
        if (!(await tx.school.unit(input.tenantId, u)))
          return refuse(tx, ctx, input.tenantId, op, u, 'unit_unknown', 'There is no such unit.', { unitId: u });
        if (!manager && !(await mayInUnit(tx, person, input.tenantId, u, 'learner.assess')))
          return refuse(tx, ctx, input.tenantId, op, u, 'share_unit', 'You may share items only with units you assess in.', { unitId: u });
      }
      const now = d.now();
      const out: BankItem[] = [];
      for (const id of [...new Set(input.itemIds)]) {
        const was = await tx.exams.item(input.tenantId, id);
        if (!was) return refuse(tx, ctx, input.tenantId, op, id, 'item_unknown', 'There is no such item in the bank.', { itemId: id });
        const may = manager || was.createdBy === person || (await mayInUnit(tx, person, input.tenantId, was.unitId, 'learner.assess'));
        if (!may) return notAllowed(tx, ctx, input.tenantId, op, id);
        const sharedWith = [...new Set([...was.sharedWith.filter(u => !remove.has(u)), ...add])].filter(u => u !== was.unitId).sort();
        const item: ExamItem = { ...was, sharedWith, updatedBy: person, updatedAt: now };
        if (!(await tx.exams.saveItem(item, was.version))) return notAllowed(tx, ctx, input.tenantId, op, id);
        const content = (await tx.exams.itemVersions(item.tenantId, [{ itemId: id, version: item.version }]))[0]?.content;
        if (content) out.push({ item, content });
      }
      await audited(
        tx,
        ctx,
        now,
        input.tenantId,
        op,
        null,
        out.map(b => b.item.id),
      );
      const events = await emit(tx, [
        event(ctx, 'ItemsShared', input.tenantId, input.tenantId, {
          tenantId: input.tenantId,
          itemIds: out.map(b => b.item.id),
          added: add,
          removed: [...remove],
        }),
      ]);
      return ok({ data: { items: out.map(bankItemView) }, events });
    }),
  );

  // ── the blueprint ─────────────────────────────────────────────────────────────────────────────────────────────────

  /** Drop the variants drawn so far (a change of what they are drawn from): the sittings keep everything else. */
  const dropVariants = async (tx: TenancyTx, e: Exam): Promise<void> => {
    if ((await tx.exams.variants(e.tenantId, e.id)).length) await tx.exams.replaceVariants(e.tenantId, e.id, []);
  };

  bus.handle('assess.define_blueprint', async (input: { tenantId: string; examId: string; revision: number; blueprint: unknown }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.define_blueprint';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      const plan = await planOf(tx, e);
      if (plan.revision !== input.revision) return err(stale(plan.revision));
      if (e.status === 'cancelled') return refuse(tx, ctx, e.tenantId, op, e.id, 'cancelled', 'This exam was called off.');
      if (await begun(tx, e))
        return refuse(tx, ctx, e.tenantId, op, e.id, 'variants_locked', 'The exam has begun: its papers stay as they are.');
      const b = cleanBlueprint(input.blueprint);
      if (!b.ok)
        return refuse(tx, ctx, e.tenantId, op, e.id, 'blueprint_invalid', 'The blueprint is not a valid grid.', {
          path: `blueprint/${b.path}`,
        });
      const ids = [...new Set(b.value.cells.map(c => c.outcomeId))];
      const known = new Set((await tx.plans.outcomesById(e.tenantId, ids)).map(o => o.id));
      const unknown = ids.find(id => !known.has(id));
      if (unknown !== undefined)
        return refuse(
          tx,
          ctx,
          e.tenantId,
          op,
          unknown,
          'outcome_unknown',
          'The blueprint names a learning outcome the school does not have.',
          { outcomeId: unknown },
        );
      if (b.value.unitId !== null && !(await tx.school.unit(e.tenantId, b.value.unitId)))
        return refuse(tx, ctx, e.tenantId, op, b.value.unitId, 'unit_unknown', 'There is no such unit.');
      const now = d.now();
      const next: ExamPlan = { ...plan, blueprint: b.value, updatedBy: person, updatedAt: now, revision: plan.revision + 1 };
      if (!(await tx.exams.savePlan(next, plan.revision))) return err(stale(plan.revision));
      await dropVariants(tx, e);
      await audited(tx, ctx, now, e.tenantId, op, e.id);
      const events = await emit(tx, [
        event(ctx, 'BlueprintDefined', e.id, e.tenantId, {
          tenantId: e.tenantId,
          examId: e.id,
          cells: b.value.cells.length,
          items: b.value.cells.reduce((s, c) => s + c.count, 0),
        }),
      ]);
      return ok({ data: { examId: e.id, blueprint: blueprintView(b.value), revision: next.revision }, events });
    }),
  );

  /** how many variants an exam needs: one per learner, or its seats */
  const variantsWanted = (plan: ExamPlan, learners: number): number =>
    plan.delivery.per === 'seat' ? (plan.delivery.seats ?? Math.max(1, learners)) : Math.max(1, learners);

  bus.handle('assess.check_blueprint', async (input: { tenantId: string; examId: string; variants?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.check_blueprint';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      const plan = await planOf(tx, e);
      const b = plan.blueprint;
      if (!b) return refuse(tx, ctx, e.tenantId, op, e.id, 'blueprint_missing', 'This exam has no blueprint yet.');
      const bank = await tx.exams.bank(e.tenantId, { units: await bankUnits(tx, e.tenantId, b.unitId ?? e.unitId) });
      const variants = input.variants ?? variantsWanted(plan, (await learnersOf(tx, e)).size);
      const report = checkBlueprint(b, bank, variants);
      const outcomes = await tx.plans.outcomesById(e.tenantId, [...new Set(b.cells.map(c => c.outcomeId))]);
      return ok({
        data: {
          examId: e.id,
          levels: b.levels,
          outcomes: outcomes.map(o => ({ id: o.id, ...(o.code !== null ? { code: o.code } : {}), text: o.text })),
          cells: report.cells,
          complete: report.complete,
          distinct: report.distinct,
          ...(report.total !== null ? { total: report.total } : {}),
          variants,
        },
      });
    }),
  );

  // ── delivery and variants ─────────────────────────────────────────────────────────────────────────────────────────

  bus.handle(
    'assess.configure_delivery',
    async (input: { tenantId: string; examId: string; revision: number; delivery: Record<string, unknown> }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.configure_delivery';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
        if (!found.ok) return found;
        const e = found.value.exam;
        const plan = await planOf(tx, e);
        if (plan.revision !== input.revision) return err(stale(plan.revision));
        if (e.status === 'cancelled') return refuse(tx, ctx, e.tenantId, op, e.id, 'cancelled', 'This exam was called off.');
        if (await begun(tx, e))
          return refuse(tx, ctx, e.tenantId, op, e.id, 'variants_locked', 'The exam has begun: its papers stay as they are.');
        const i = input.delivery as Partial<Omit<Delivery, 'oralCheck' | 'releaseAfterApproval'>> & {
          oralCheck?: { minutes: number; percent: number; criteria?: unknown } | null;
          releaseAfterApproval?: boolean;
        };
        if (i.releaseAfterApproval === false)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'delivery_invalid', 'Results are released only after a person approves them.', {
            path: 'delivery/releaseAfterApproval',
          });
        const was = plan.delivery;
        const per = i.per ?? was.per;
        const seats = per === 'seat' ? (i.seats ?? was.seats) : null;
        if (per === 'seat' && seats === null)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'delivery_invalid', 'Say how many seats there are.', { path: 'delivery/seats' });
        if (per === 'learner' && i.seats !== undefined)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'delivery_invalid', 'Seats are for one variant per seat.', {
            path: 'delivery/seats',
          });
        let oralCheck = was.oralCheck;
        if (i.oralCheck !== undefined) {
          if (i.oralCheck === null) oralCheck = null;
          else {
            const criteria = cleanRubric(i.oralCheck.criteria);
            if (!criteria) return refuse(tx, ctx, e.tenantId, op, e.id, 'rubric_invalid', 'The oral check’s rubric is not a valid one.');
            if (!criteria.length) return refuse(tx, ctx, e.tenantId, op, e.id, 'rubric_missing', 'The oral check needs its rubric.');
            oralCheck = { minutes: i.oralCheck.minutes, percent: i.oralCheck.percent, criteria };
          }
        }
        const delivery: Delivery = {
          mode: i.mode ?? was.mode,
          per,
          seats,
          tolerance: i.tolerance ?? was.tolerance,
          shuffleItems: i.shuffleItems ?? was.shuffleItems,
          shuffleOptions: i.shuffleOptions ?? was.shuffleOptions,
          tools: i.tools ? [...new Set(i.tools.map(t => t.trim()))] : was.tools,
          oralCheck,
          releaseAfterApproval: true,
        };
        const now = d.now();
        const next: ExamPlan = { ...plan, delivery, updatedBy: person, updatedAt: now, revision: plan.revision + 1 };
        if (!(await tx.exams.savePlan(next, plan.revision))) return err(stale(plan.revision));
        await dropVariants(tx, e);
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          event(ctx, 'DeliveryConfigured', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            mode: delivery.mode,
            per: delivery.per,
            oralCheck: delivery.oralCheck !== null,
          }),
        ]);
        return ok({ data: { examId: e.id, delivery: deliveryView(delivery), revision: next.revision }, events });
      }),
  );

  /**
   * Whether the caller marks the exam blind and the identities are not revealed yet (review S2-08). Per-learner variants
   * make each paper close to unique, so a marker who could read whose variant is which could match the codes of the
   * marking queue to learners: while the marking is open and blind, the exam's markers read no link between a learner
   * and a variant — no preview by learner, no learners of a variant, no variant of a sitting.
   *
   * Review S2-R2-01: the exam's staff read the same queue as its markers (and a staff member may be a marker), so the
   * rule holds for every caller until the names are revealed, whatever the marking's status: while a blind marking's
   * names are hidden, no staff path links a learner to a variant (and through it to a code).
   */
  const blindMarker = async (tx: TenancyTx, e: Exam): Promise<boolean> => {
    const m = await tx.marking.setup(e.tenantId, e.id);
    return !!m && m.blind && m.revealedAt === null;
  };

  /** The comparability report of an exam's variants (with the bank's difficulty when the bank is given). */
  const reportOf = (
    e: Exam,
    plan: ExamPlan,
    variants: readonly Variant[],
    sittings: readonly Sitting[],
    bank: readonly BankItem[] | null,
  ) => {
    const c = comparability(variants, plan.blueprint, plan.delivery.tolerance);
    const learners = new Map<string, string[]>();
    for (const s of sittings) if (s.variantId !== null) learners.set(s.variantId, [...(learners.get(s.variantId) ?? []), s.learnerId]);
    return {
      examId: e.id,
      generation: plan.generation,
      variants: variants.map(v => variantSummary(v, plan.blueprint, learners.get(v.id) ?? [])),
      ...(bank && plan.blueprint ? { bankDifficulty: bankDifficulty(plan.blueprint, bank) } : {}),
      spread: c.spread,
      pointsSpread: c.pointsSpread,
      tolerance: c.tolerance,
      cellsMatch: c.cellsMatch,
      comparable: c.comparable,
      distinct: c.distinct,
    };
  };

  bus.handle('assess.generate_variants', async (input: { tenantId: string; examId: string; revision: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.generate_variants';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      const plan = await planOf(tx, e);
      if (plan.revision !== input.revision) return err(stale(plan.revision));
      if (e.status === 'cancelled') return refuse(tx, ctx, e.tenantId, op, e.id, 'cancelled', 'This exam was called off.');
      if (await begun(tx, e))
        return refuse(tx, ctx, e.tenantId, op, e.id, 'variants_locked', 'The exam has begun: its papers stay as they are.');
      const b = plan.blueprint;
      if (!b) return refuse(tx, ctx, e.tenantId, op, e.id, 'blueprint_missing', 'This exam has no blueprint yet.');
      const learners = await learnersOf(tx, e);
      if (!learners.size) return refuse(tx, ctx, e.tenantId, op, e.id, 'no_learners', 'No learner sits this exam.');
      const count = variantsWanted(plan, learners.size);
      if (count > L.maxVariants || learners.size > L.maxVariants)
        return refuse(tx, ctx, e.tenantId, op, e.id, 'too_many_variants', 'That is more variants than one exam can have.', {
          max: L.maxVariants,
        });
      const bank = await tx.exams.bank(e.tenantId, { units: await bankUnits(tx, e.tenantId, b.unitId ?? e.unitId) });
      const gaps = checkBlueprint(b, bank, count);
      // the cells a matching of cells to families cannot fill (S2-01): the same search as each variant's draw
      const short = gaps.cells.filter(c => c.unfilled > 0).map(c => ({ outcomeId: c.outcomeId, level: c.level, short: c.unfilled }));
      if (short.length)
        return refuse(tx, ctx, e.tenantId, op, e.id, 'bank_short', 'The bank cannot fill every cell of the blueprint.', {
          cells: short,
        });
      const now = d.now();
      const generation = plan.generation + 1;
      const who: ({ learnerId: string } | { seat: number })[] =
        plan.delivery.per === 'seat'
          ? Array.from({ length: count }, (_, k) => ({ seat: k + 1 }))
          : [...learners.keys()].map(learnerId => ({ learnerId }));
      // every variant is drawn to one marks plan, so all carry the same total (S2-R2-03)
      const marks = marksPlan(b, bank);
      const variants: Variant[] = [];
      for (const [k, w] of who.entries()) {
        const seed = variantSeed(plan.seed, w);
        const items = drawVariant(seed, b, bank, plan.delivery, marks);
        if (!items)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'bank_short', 'The bank cannot fill every cell of the blueprint.', {
            cells: short,
          });
        const t = totalsOf(items);
        variants.push({
          id: safeId('xv_', d.newId()),
          tenantId: e.tenantId,
          examId: e.id,
          classId: e.classId,
          unitId: e.unitId,
          generation,
          number: 'seat' in w ? w.seat : k + 1,
          seed,
          items,
          difficulty: t.difficulty,
          points: t.points,
          generatedBy: person,
          generatedAt: now,
        });
      }
      const c = comparability(variants, b, plan.delivery.tolerance);
      // raw scores compare only when every variant carries the same total marks (S2-09); the marks plan makes them so
      // whenever the grid can be filled (S2-R2-03), and this stays as the invariant's guard
      if (c.pointsSpread > 0)
        return refuse(tx, ctx, e.tenantId, op, e.id, 'points_unequal', 'The variants would carry different total points.', {
          points: c.pointsSpread,
        });
      if (!c.comparable)
        return refuse(
          tx,
          ctx,
          e.tenantId,
          op,
          e.id,
          'not_comparable',
          'The variants would differ in difficulty by more than the tolerance.',
          {
            spread: c.spread,
            tolerance: c.tolerance,
          },
        );
      await tx.exams.replaceVariants(e.tenantId, e.id, variants);
      // each learner's sitting: their own variant (per seat: the seats in the seed's order), and the oral check if chosen
      const check = oralCheckFor(plan.seed, [...learners.keys()], plan.delivery.oralCheck?.percent ?? 0);
      const seated = inSeedOrder(plan.seed, [...learners.keys()], 'seat');
      const sittings: Sitting[] = [];
      for (const [learnerId, classId] of learners) {
        const v =
          plan.delivery.per === 'seat'
            ? variants[seated.indexOf(learnerId) % variants.length]
            : variants.find(x => x.seed === variantSeed(plan.seed, { learnerId }));
        const was = (await tx.exams.sitting(e.tenantId, e.id, learnerId)) ?? newSitting(e, learnerId, classId, person);
        sittings.push(
          await saveSitting(tx, {
            ...was,
            classId,
            variantId: v?.id ?? null,
            oralCheck: check.has(learnerId),
            updatedBy: person,
            updatedAt: now,
          }),
        );
      }
      const next: ExamPlan = { ...plan, generation, updatedBy: person, updatedAt: now, revision: plan.revision + 1 };
      if (!(await tx.exams.savePlan(next, plan.revision))) throw stale(plan.revision);
      await audited(tx, ctx, now, e.tenantId, op, e.id);
      const events = await emit(tx, [
        event(ctx, 'VariantsGenerated', e.id, e.tenantId, {
          tenantId: e.tenantId,
          examId: e.id,
          generation,
          variants: variants.length,
          distinct: c.distinct,
        }),
      ]);
      return ok({
        data: { report: reportOf(e, next, variants, sittings, bank), sittings: sittings.length, oralChecks: check.size },
        events,
      });
    }),
  );

  /** A variant's items as printed: stems with their values, options in the variant's order, the key. */
  const printed = async (tx: TenancyTx, v: Variant): Promise<Record<string, unknown>[]> => {
    const versions = await tx.exams.itemVersions(
      v.tenantId,
      v.items.map(i => ({ itemId: i.itemId, version: i.version })),
    );
    const byRef = new Map(versions.map(x => [`${x.itemId}@${String(x.version)}`, x.content]));
    return v.items.map((i, k) => itemView(i, k + 1, byRef.get(`${i.itemId}@${String(i.version)}`)));
  };
  const itemView = (i: VariantItem, position: number, c: ItemContent | undefined): Record<string, unknown> => ({
    position,
    itemId: i.itemId,
    version: i.version,
    outcomeId: i.outcomeId,
    level: i.level,
    difficulty: i.difficulty,
    points: i.points,
    ...(i.family !== null ? { family: i.family } : {}),
    ...(c
      ? {
          kind: c.kind,
          stem: withValues(c.stem, i.values),
          options: i.order.map(n => c.options[n] ?? ''),
          // a choice's key as the variant's positions; any other as the marking guide with the values
          key:
            c.kind === 'choice'
              ? c.key
                  .split(',')
                  .map(s => String(i.order.indexOf(Number(s.trim()))))
                  .join(',')
              : withValues(c.key, i.values),
        }
      : {}),
    values: i.values,
  });

  bus.handle('assess.preview_variant', async (input: { tenantId: string; examId: string; variantId?: string; learnerId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.preview_variant';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      if ((input.variantId === undefined) === (input.learnerId === undefined))
        return refuse(tx, ctx, e.tenantId, op, e.id, 'one_view', 'Name a variant or a learner.');
      const blind = await blindMarker(tx, e);
      if (blind && input.learnerId !== undefined)
        return refuse(
          tx,
          ctx,
          e.tenantId,
          op,
          e.id,
          'blind_marking',
          'This exam is marked blind: a learner’s paper is shown once the names are revealed.',
        );
      const variantId = input.variantId ?? (await tx.exams.sitting(e.tenantId, e.id, input.learnerId as string))?.variantId ?? null;
      const v = variantId !== null ? await tx.exams.variant(e.tenantId, variantId) : null;
      if (v?.examId !== e.id)
        return refuse(tx, ctx, e.tenantId, op, variantId, 'variant_unknown', 'There is no such variant of this exam.');
      const plan = await planOf(tx, e);
      const learners = blind ? [] : (await tx.exams.sittings(e.tenantId, e.id)).filter(s => s.variantId === v.id).map(s => s.learnerId);
      return ok({ data: { examId: e.id, variant: variantSummary(v, plan.blueprint, learners), items: await printed(tx, v) } });
    }),
  );

  bus.handle('assess.compare_variants', async (input: { tenantId: string; examId: string; a: string; b: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.compare_variants';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      const [a, b] = await Promise.all([tx.exams.variant(e.tenantId, input.a), tx.exams.variant(e.tenantId, input.b)]);
      if (a?.examId !== e.id) return refuse(tx, ctx, e.tenantId, op, input.a, 'variant_unknown', 'There is no such variant of this exam.');
      if (b?.examId !== e.id) return refuse(tx, ctx, e.tenantId, op, input.b, 'variant_unknown', 'There is no such variant of this exam.');
      const plan = await planOf(tx, e);
      const [pa, pb] = await Promise.all([printed(tx, a), printed(tx, b)]);
      const keys = plan.blueprint
        ? plan.blueprint.cells.map(c => ({ outcomeId: c.outcomeId, level: c.level }))
        : [
            ...new Map(
              [...a.items, ...b.items].map(i => [`${i.outcomeId}|${i.level}`, { outcomeId: i.outcomeId, level: i.level }]),
            ).values(),
          ];
      const inCell = (v: Variant, p: Record<string, unknown>[], k: { outcomeId: string; level: string }) =>
        v.items.flatMap((i, n) => (i.outcomeId === k.outcomeId && i.level === k.level ? [p[n] as Record<string, unknown>] : []));
      const cells = keys.map(k => {
        const ia = inCell(a, pa, k);
        const ib = inCell(b, pb, k);
        const inB = new Set(ib.map(x => x['itemId']));
        return { ...k, a: ia, b: ib, same: ia.filter(x => inB.has(x['itemId'])).length };
      });
      const difference = Math.abs(a.difficulty - b.difficulty);
      return ok({
        data: {
          examId: e.id,
          a: variantSummary(a, plan.blueprint, []),
          b: variantSummary(b, plan.blueprint, []),
          cells,
          difference,
          tolerance: plan.delivery.tolerance,
          comparable:
            difference <= plan.delivery.tolerance &&
            plan.blueprint !== null &&
            cellsMatch(a, plan.blueprint) &&
            cellsMatch(b, plan.blueprint),
        },
      });
    }),
  );

  bus.handle('assess.get_variant_report', async (input: { tenantId: string; examId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.get_variant_report';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      const plan = await planOf(tx, e);
      const [variants, sittings] = await Promise.all([tx.exams.variants(e.tenantId, e.id), tx.exams.sittings(e.tenantId, e.id)]);
      const bank = plan.blueprint
        ? await tx.exams.bank(e.tenantId, { units: await bankUnits(tx, e.tenantId, plan.blueprint.unitId ?? e.unitId) })
        : null;
      const blind = await blindMarker(tx, e);
      return ok({ data: reportOf(e, plan, variants, blind ? [] : sittings, bank) });
    }),
  );

  // ── accommodations ────────────────────────────────────────────────────────────────────────────────────────────────

  /** The exam's day for the record's dates: its own, or today in the tenant's zone while it has none. */
  const dayOf = async (tx: TenancyTx, e: Exam): Promise<string> => e.day ?? dayAt(d.now(), await tenantTimeZone(tx, e.tenantId));

  const effectiveView = (e: Exam, s: Sitting, applied: readonly AppliedAccommodation[] | null): Record<string, unknown> => ({
    examId: e.id,
    examTitle: e.title,
    ...(e.day !== null ? { day: e.day } : {}),
    learnerId: s.learnerId,
    minutes: s.minutes,
    ...(s.roomId !== null ? { roomId: s.roomId } : {}),
    accommodated: s.accommodated,
    comparable: s.comparable,
    pending: s.pending,
    accommodations: (applied ?? []).map(appliedView),
    recorded: applied !== null,
  });

  bus.handle(
    'assess.apply_accommodations',
    async (
      input: {
        tenantId: string;
        examId: string;
        learnerIds?: string[];
        decisions?: { learnerId: string; accommodationId: string; decision: 'apply' | 'decline'; roomId?: string }[];
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.apply_accommodations';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
        if (!found.ok) return found;
        let e = found.value.exam;
        if (!d.cipher) return err(noKey());
        if (e.status === 'cancelled') return refuse(tx, ctx, e.tenantId, op, e.id, 'cancelled', 'This exam was called off.');
        const learners = await learnersOf(tx, e);
        const decisions = input.decisions ?? [];
        const asked = [
          ...new Set([...(input.learnerIds ?? (decisions.length ? [] : [...learners.keys()])), ...decisions.map(x => x.learnerId)]),
        ].sort();
        for (const l of asked)
          if (!learners.has(l))
            return refuse(tx, ctx, e.tenantId, op, l, 'not_a_learner', 'That person does not sit this exam.', { learnerId: l });
        for (const l of asked)
          if (!(await readsAccommodations(tx, person, e.tenantId, l)))
            return refuse(tx, ctx, e.tenantId, op, l, 'accommodations_unreadable', 'You may not read this learner’s accommodations.', {
              learnerId: l,
            });
        const now = d.now();
        const day = await dayOf(tx, e);
        const out: Record<string, unknown>[] = [];
        let pending = 0;
        for (const learnerId of asked) {
          const record: Accommodation[] = (await readAccommodations(tx, cipher(), e.tenantId, learnerId))?.accommodations ?? [];
          const was =
            (await tx.exams.sitting(e.tenantId, e.id, learnerId)) ?? newSitting(e, learnerId, learners.get(learnerId) ?? null, person);
          const before = await openApplied(was);
          const mine = decisions.filter(x => x.learnerId === learnerId);
          const byId = new Map<string, Decision>(mine.map(x => [x.accommodationId, { decision: x.decision, by: person, at: now }]));
          const eff = applyTo(e.minutes, day, e.measures, record, before, byId);
          const unknown = mine.find(x => !eff.applied.some(a => a.accommodationId === x.accommodationId));
          if (unknown)
            return refuse(tx, ctx, e.tenantId, op, learnerId, 'decision_invalid', 'That accommodation does not hold for this exam.', {
              learnerId,
              accommodationId: unknown.accommodationId,
            });
          // a room of their own: the one named with the decision, else the one they had
          const roomId = eff.separateRoom ? (mine.find(x => x.roomId !== undefined)?.roomId ?? was.roomId) : null;
          if (roomId !== was.roomId) {
            const oldRoom = was.roomId;
            if (oldRoom !== null && !e.rooms.includes(oldRoom)) {
              const kept = await release(tx, op, person, e, r => r.resourceId === oldRoom);
              e = { ...e, reservations: kept };
            }
            if (roomId !== null) {
              const r = await tx.school.resource(e.tenantId, roomId);
              if (!r || !ROOM_KINDS.has(r.kind)) throw examRule('room_unknown', 'There is no such room.', { roomId });
              if (e.startsAt !== null && !e.rooms.includes(roomId)) {
                const ids = await reserveRooms(tx, person, e, [roomId], e.startsAt, e.startsAt + eff.minutes * MIN);
                if (!Array.isArray(ids)) throw examRule('room_clash', 'That room is booked then.', { roomId });
                e = { ...e, reservations: [...e.reservations, ...ids] };
              }
            }
          }
          const s = await saveSitting(tx, {
            ...was,
            minutes: eff.minutes,
            roomId,
            accommodationsSealed: eff.applied.length
              ? await cipher().seal(JSON.stringify(eff.applied), appliedCtx(e.tenantId, e.id, learnerId))
              : null,
            accommodated: eff.accommodated,
            comparable: eff.comparable,
            pending: eff.pending,
            updatedBy: person,
            updatedAt: now,
          });
          if (eff.pending) pending++;
          out.push(effectiveView(e, s, eff.applied));
        }
        if (e.reservations !== found.value.exam.reservations) {
          const next = { ...e, updatedBy: person, updatedAt: now, revision: found.value.exam.revision + 1 };
          if (!(await tx.exams.saveExam(next, found.value.exam.revision))) throw stale(found.value.exam.revision);
        }
        await audited(tx, ctx, now, e.tenantId, op, e.id, asked);
        const events = await emit(tx, [
          event(ctx, 'AccommodationApplied', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, learnerIds: asked, pending }),
        ]);
        return ok({ data: { examId: e.id, sittings: out }, events });
      }),
  );

  bus.handle(
    'assess.get_effective_accommodations',
    async (input: { tenantId: string; examId?: string; learnerId?: string; from?: string; to?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.get_effective_accommodations';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        if ((input.examId === undefined) === (input.learnerId === undefined))
          return refuse(tx, ctx, input.tenantId, op, null, 'one_view', 'Name an exam or a learner.');
        if (!d.cipher) return err(noKey());
        /** what the caller sees of a sitting's accommodations: they open for whoever may read the learner's record */
        const show = async (e: Exam, s: Sitting, staff: boolean) => {
          const may =
            (staff && (await readsAccommodations(tx, person, e.tenantId, s.learnerId))) ||
            (await ownOrWard(tx, person, e.tenantId, s.learnerId));
          return effectiveView(e, s, may ? await openApplied(s) : null);
        };
        if (input.examId !== undefined) {
          const found = await examFor(tx, ctx, op, input.tenantId, input.examId, false);
          if (!found.ok) return found;
          const { exam: e, staff } = found.value;
          // row-level security: staff read every sitting, a learner their own, a guardian their ward's
          const sittings = await tx.exams.sittings(e.tenantId, e.id);
          const out: Record<string, unknown>[] = [];
          for (const s of sittings) out.push(await show(e, s, staff));
          return ok({ data: { view: 'exam', sittings: out } });
        }
        const learnerId = input.learnerId as string;
        const timeZone = await tenantTimeZone(tx, input.tenantId);
        const from = input.from ?? dayAt(d.now(), timeZone);
        const to = input.to ?? addDays(from, L.maxReadDays - 1);
        if (from > to || daysBetween(from, to) >= L.maxReadDays)
          return refuse(tx, ctx, input.tenantId, op, null, 'range', 'Choose a span of at most 400 days, the first day first.');
        const sittings = await tx.exams.sittingsOf(input.tenantId, learnerId);
        if (
          !sittings.length &&
          !(await ownOrWard(tx, person, input.tenantId, learnerId)) &&
          !(await readsAccommodations(tx, person, input.tenantId, learnerId))
        )
          return notAllowed(tx, ctx, input.tenantId, op, learnerId);
        const out: Record<string, unknown>[] = [];
        for (const s of sittings) {
          const e = await tx.exams.exam(input.tenantId, s.examId);
          if (!e || e.status === 'cancelled' || (e.day !== null && (e.day < from || e.day > to))) continue;
          out.push(await show(e, s, await staffOf(tx, person, e.tenantId, e)));
        }
        return ok({ data: { view: 'learner', sittings: out } });
      }),
  );

  // ── oral and practical sheets ─────────────────────────────────────────────────────────────────────────────────────

  /** The sheet asked (default: the exam's own for an oral or practical one, else the oral check) and its rubric. */
  const sheetOf = (e: Exam, plan: ExamPlan, asked: Sheet | undefined): { sheet: Sheet; criteria: readonly RubricCriterion[] } | null => {
    const sheet = asked ?? (e.kind === 'written' ? 'check' : 'exam');
    const criteria = sheet === 'exam' ? (e.kind === 'written' ? [] : plan.rubric) : (plan.delivery.oralCheck?.criteria ?? []);
    return criteria.length ? { sheet, criteria } : null;
  };
  const sheetView = (
    e: Exam,
    sheet: Sheet,
    criteria: readonly RubricCriterion[],
    sittings: readonly Sitting[],
    marks: readonly CriterionMark[],
    open: (s: Sitting) => boolean,
  ): Record<string, unknown> => ({
    examId: e.id,
    sheet,
    criteria,
    learners: sittings.map(s => {
      const mine = open(s) ? marks.filter(m => m.learnerId === s.learnerId) : [];
      return {
        learnerId: s.learnerId,
        started: s.oralStartedAt !== null,
        ...(s.oralStartedAt !== null ? { startedAt: iso(s.oralStartedAt) } : {}),
        marks: mine.map(m => ({
          criterion: m.criterion,
          level: m.level,
          points: m.points,
          note: m.note,
          markedBy: m.markedBy,
          markedAt: iso(m.markedAt),
        })),
        points: mine.reduce((sum, m) => sum + m.points, 0),
        complete: criteria.every(c => mine.some(m => m.criterion === c.id)),
        comparable: s.comparable,
      };
    }),
    maxPoints: maxPointsOf(criteria),
  });

  bus.handle('assess.start_oral', async (input: { tenantId: string; examId: string; learnerId: string; sheet?: Sheet }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.start_oral';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      if (e.status === 'cancelled') return refuse(tx, ctx, e.tenantId, op, e.id, 'cancelled', 'This exam was called off.');
      const plan = await planOf(tx, e);
      const sh = sheetOf(e, plan, input.sheet);
      if (!sh) return refuse(tx, ctx, e.tenantId, op, e.id, 'rubric_missing', 'This sheet has no rubric yet.');
      const learners = await learnersOf(tx, e);
      const was = await tx.exams.sitting(e.tenantId, e.id, input.learnerId);
      if (!was && !learners.has(input.learnerId))
        return refuse(tx, ctx, e.tenantId, op, input.learnerId, 'not_a_learner', 'That person does not sit this exam.', {
          learnerId: input.learnerId,
        });
      const now = d.now();
      const base = was ?? newSitting(e, input.learnerId, learners.get(input.learnerId) ?? null, person);
      const s = await saveSitting(tx, {
        ...base,
        status: base.status === 'planned' ? 'started' : base.status,
        oralStartedAt: base.oralStartedAt ?? now,
        updatedBy: person,
        updatedAt: now,
      });
      await audited(tx, ctx, now, e.tenantId, op, e.id, [input.learnerId]);
      const events = await emit(tx, [
        event(ctx, 'OralStarted', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, learnerId: input.learnerId, sheet: sh.sheet }),
      ]);
      const marks = await tx.exams.marks(e.tenantId, e.id, { learnerId: input.learnerId, sheet: sh.sheet });
      return ok({ data: sheetView(e, sh.sheet, sh.criteria, [s], marks, () => true), events });
    }),
  );

  bus.handle(
    'assess.mark_criterion',
    async (
      input: {
        tenantId: string;
        examId: string;
        learnerId: string;
        sheet?: Sheet;
        marks: { criterion: string; level: string; note?: string; markedAt?: string }[];
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.mark_criterion';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
        if (!found.ok) return found;
        const e = found.value.exam;
        const plan = await planOf(tx, e);
        const sh = sheetOf(e, plan, input.sheet);
        if (!sh) return refuse(tx, ctx, e.tenantId, op, e.id, 'rubric_missing', 'This sheet has no rubric yet.');
        const s = await tx.exams.sitting(e.tenantId, e.id, input.learnerId);
        if (s?.oralStartedAt == null)
          return refuse(tx, ctx, e.tenantId, op, input.learnerId, 'oral_not_started', 'Start this learner’s oral first.', {
            learnerId: input.learnerId,
          });
        const now = d.now();
        const marks: CriterionMark[] = [];
        for (const [k, m] of input.marks.entries()) {
          const c = sh.criteria.find(x => x.id === m.criterion);
          const level = c?.levels.find(l => l.id === m.level);
          const at = m.markedAt !== undefined ? Date.parse(m.markedAt) : now;
          if (!c || !level || !Number.isFinite(at) || at > now + CLOCK_SLACK || at < s.oralStartedAt - DAY_MS)
            return refuse(tx, ctx, e.tenantId, op, input.learnerId, 'mark_invalid', 'That mark does not fit the rubric.', {
              path: `marks/${String(k)}`,
            });
          marks.push({
            tenantId: e.tenantId,
            examId: e.id,
            classId: s.classId,
            unitId: e.unitId,
            learnerId: s.learnerId,
            sheet: sh.sheet,
            criterion: c.id,
            level: level.id,
            points: level.points,
            note: (m.note ?? '').trim(),
            markedBy: person,
            markedAt: at,
            recordedAt: now,
          });
        }
        const superseded: string[] = [];
        let kept = 0;
        for (const m of marks)
          if (await tx.exams.saveMark(m)) kept++;
          else superseded.push(m.criterion);
        await audited(tx, ctx, now, e.tenantId, op, e.id, [s.learnerId]);
        const events = await emit(tx, [
          event(ctx, 'CriterionMarked', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            learnerId: s.learnerId,
            sheet: sh.sheet,
            criteria: [...new Set(marks.map(m => m.criterion))],
            kept,
          }),
        ]);
        const all = await tx.exams.marks(e.tenantId, e.id, { learnerId: s.learnerId, sheet: sh.sheet });
        return ok({ data: { sheet: sheetView(e, sh.sheet, sh.criteria, [s], all, () => true), kept, superseded }, events });
      }),
  );

  bus.handle('assess.get_oral_sheet', async (input: { tenantId: string; examId: string; learnerId?: string; sheet?: Sheet }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.get_oral_sheet';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, false);
      if (!found.ok) return found;
      const { exam: e, staff } = found.value;
      // the plan is the staff's: a learner's sheet takes its rubric from the header's kind only through the staff's read
      const plan = await tx.exams.plan(e.tenantId, e.id);
      const sheet = input.sheet ?? (e.kind === 'written' ? 'check' : 'exam');
      const sh = plan ? sheetOf(e, plan, sheet) : { sheet, criteria: [] };
      if (!sh) return refuse(tx, ctx, e.tenantId, op, e.id, 'rubric_missing', 'This sheet has no rubric yet.');
      // row-level security: staff read every sitting and mark, a learner their own, a guardian their ward's
      const sittings = (await tx.exams.sittings(e.tenantId, e.id)).filter(
        s =>
          (input.learnerId === undefined || s.learnerId === input.learnerId) &&
          (sheet === 'exam' || s.oralCheck || s.oralStartedAt !== null),
      );
      const marks = await tx.exams.marks(e.tenantId, e.id, {
        ...(input.learnerId !== undefined ? { learnerId: input.learnerId } : {}),
        sheet: sh.sheet,
      });
      // S1-MARK's release: until a person releases an exam's results to a learner, their sheet shows no marks
      const released = staff ? new Set<string>() : await releasedLearners(tx, e.tenantId, e.id);
      return ok({ data: sheetView(e, sh.sheet, sh.criteria, sittings, marks, s => staff || released.has(s.learnerId)) });
    }),
  );
}
