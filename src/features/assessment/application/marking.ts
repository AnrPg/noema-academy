/**
 * Marking a school's exams on the operation bus (plan S1-MARK, docs/adr/089): the setup and blind marking
 * (assess.assign_markers, record_responses, auto_grade, get_marking_queue, mark, reconcile_marks), the lock and the
 * identities (finalise_marks, reveal_identities), the release to learners with the gradebook (release_results,
 * get_results), appeals (file_appeal, review_appeal, decide_appeal, list_appeals, get_appeal_history) and item analysis
 * (compute_item_analysis, get_item_analysis, list_item_flags, review_item_flag). Every call runs as the signed-in person
 * in one unit of work, so row-level security applies (src/contracts/authz.ts) and a change commits with its events (ADR
 * 013) and its audit entry.
 *
 *  · Who: an exam's staff (a teacher of its class, a role allowing `learner.assess` in its unit or above, the managers) set
 *    up, record, moderate, finalise, reveal, release and analyse; its markers (members of staff named in the setup) mark
 *    what they are given; a learner (or a guardian of a minor) appeals; the reviewer (or a manager) decides.
 *  · Blinding policy: markers work on anonymous codes; no view gives a marker the learner of a code. The exam's staff see
 *    the learners only once the identities are revealed — after the marks are final, or earlier with a reason that is
 *    kept and audited as early. A second marker never sees the first mark while theirs is due.
 *  · State machines: a response unmarked → marked (in the sample: awaiting_second → marked, or disagreement → an agreed
 *    mark); the marking → finalised (locked) → released; an appeal submitted → under_review → upheld | rejected. No mark is
 *    ever overwritten: a new one names the one it replaces, with a reason.
 *  · Nothing reaches a learner or a family without a person: results are released only by assess.release_results, a
 *    person's call (an agent's or a service's change is refused, reason person_acts); automatic marks are the key's, not an
 *    AI's. Teachers are never ranked: no view compares markers or teachers.
 *  · The tenant's switch `exams` (docs/adr/016): off, every one of these is refused with switched_off; the data stays.
 *  · A refusal is input.constraint with params.rule (MARKING_RULES; words inst.exam.marking.problem.<rule> in
 *    i18n/inst-exam), audited with its rule.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import type { Exam, ExamPlan, ItemContent, Sitting, Variant } from '../../../contracts/exams.ts';
import { FULL, type GradeEntry, type Scale } from '../../../contracts/gradebook.ts';
import { underAgeOn } from '../../../contracts/consent.ts';
import {
  MARKING_LIMITS as L,
  MIN_GROUP,
  type Answer,
  type Appeal,
  type AppealStatus,
  type ItemFlag,
  type ItemFlagRecord,
  type ItemStat,
  type MarkingRule,
  type MarkingSetup,
  type Response,
  type ResultItem,
  type Score,
  type Script,
} from '../../../contracts/marking.ts';
import type { RubricCriterion } from '../../../contracts/feedback.ts';
import { holds, type Role, type Tenant } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check, personFacts, unitFacts } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { maxPointsOf, rubricProblem } from '../../assignments/domain/grading.ts';
import { builtinScale, toLabel } from '../../gradebook/domain/scales.ts';
import { withValues } from '../domain/items.ts';
import { analyse, type TakenScript } from '../domain/analysis.ts';
import {
  autoMark,
  cleanAnswer,
  dealPapers,
  effective,
  markersFor,
  newCode,
  roundFor,
  rubricPoints,
  secondSample,
  stateOf,
  validPoints,
  type MarkState,
} from '../domain/marks.ts';

export interface MarkingDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
}

const DAY_MS = 86_400_000;
const MANAGERS: readonly Role[] = ['owner', 'admin'];
const STAFF_ROLES: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const rk = (code: string, position: number): string => `${code}#${String(position)}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
/** a refusal by a rule of marking: params.rule (and what the words need) */
export const markingRule = (rule: MarkingRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';
const sum = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0);

/**
 * S1-ASM's extension point (docs/adr/087): the learners of an exam whose results a person released, as the caller may
 * read them (row-level security gives a learner their own released script and a guardian their ward's; the staff all).
 */
export async function releasedLearners(tx: TenancyTx, tenantId: string, examId: string): Promise<ReadonlySet<string>> {
  return new Set((await tx.marking.scripts(tenantId, examId)).filter(s => s.status === 'released').map(s => s.learnerId));
}

/* ── views ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

const setupView = (s: MarkingSetup): Record<string, unknown> => ({
  examId: s.examId,
  blind: s.blind,
  allocation: s.allocation,
  markers: s.markers,
  rules: s.rules,
  rubrics: s.rubrics,
  ...(s.second ? { second: s.second } : {}),
  appealDays: s.appealDays,
  status: s.status,
  revealed: s.revealedAt !== null,
  ...(s.revealedAt !== null ? { revealedAt: iso(s.revealedAt) } : {}),
  revealedEarly: s.revealedEarly,
  ...(s.finalisedAt !== null ? { finalisedAt: iso(s.finalisedAt) } : {}),
  ...(s.releasedAt !== null ? { releasedAt: iso(s.releasedAt) } : {}),
  ...(s.category !== null ? { category: s.category } : {}),
  revision: s.revision,
});

const appealView = (a: Appeal): Record<string, unknown> => ({
  id: a.id,
  examId: a.examId,
  learnerId: a.learnerId,
  position: a.position,
  reason: a.reason,
  filedBy: a.filedBy,
  filedAt: iso(a.filedAt),
  status: a.status,
  ...(a.reviewerId !== null ? { reviewerId: a.reviewerId } : {}),
  sameMarker: a.sameMarker,
  before: a.before,
  ...(a.after !== null ? { after: a.after } : {}),
  ...(a.decision ? { decision: a.decision } : {}),
  ...(a.decidedBy !== null ? { decidedBy: a.decidedBy } : {}),
  ...(a.decidedAt !== null ? { decidedAt: iso(a.decidedAt) } : {}),
  revision: a.revision,
});

const flagView = (f: ItemFlagRecord): Record<string, unknown> => ({
  itemId: f.itemId,
  version: f.version,
  examId: f.examId,
  flag: f.flag,
  value: f.value,
  status: f.status,
  note: f.note,
  raisedAt: iso(f.raisedAt),
  ...(f.reviewedBy !== null ? { reviewedBy: f.reviewedBy } : {}),
  ...(f.reviewedAt !== null ? { reviewedAt: iso(f.reviewedAt) } : {}),
});

const scoreView = (s: Score, current: string | null, withMarker: boolean): Record<string, unknown> => ({
  id: s.id,
  round: s.round,
  points: s.points,
  ...(s.levels !== null ? { levels: s.levels } : {}),
  note: s.note,
  reason: s.reason,
  ...(s.replaces !== null ? { replaces: s.replaces } : {}),
  current: s.id === current,
  ...(withMarker ? { markedBy: s.markedBy } : {}),
  markedAt: iso(s.markedAt),
});

interface Progress {
  responses: number;
  unmarked: number;
  awaitingSecond: number;
  disagreements: number;
  marked: number;
}
const progressOf = (states: readonly MarkState[]): Progress => ({
  responses: states.length,
  unmarked: states.filter(s => s.state === 'unmarked').length,
  awaitingSecond: states.filter(s => s.state === 'awaiting_second').length,
  disagreements: states.filter(s => s.state === 'disagreement').length,
  marked: states.filter(s => s.state === 'marked').length,
});

export function handleMarkingOperations(bus: OperationBus, d: MarkingDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: type.startsWith('noema.grade.') ? '/noema/grade' : '/noema/assess',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const assessEvent = (ctx: CallContext, name: string, subject: string, tenant: string, data: unknown): CloudEvent =>
    event(ctx, `noema.assess.${name}.v1`, subject, tenant, data);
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
    rule: MarkingRule,
    message: string,
    extra: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(markingRule(rule, message, extra));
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

  /** The gate: a member (else not found), the switch `exams` on, a change a person's, not while being erased. */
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
      return err(markingRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    return ok(member.value.tenant as Tenant);
  };

  /* ── who may ────────────────────────────────────────────────────────────────────────────────────────────────────── */

  const isManager = async (tx: TenancyTx, tenantId: string): Promise<boolean> => holds(await tx.tenancy.myMembership(tenantId), MANAGERS);
  const isStaffMember = async (tx: TenancyTx, tenantId: string): Promise<boolean> =>
    holds(await tx.tenancy.myMembership(tenantId), STAFF_ROLES);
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
  /** an exam's staff (S1-ASM): a manager, a teacher of its class, a role allowing learner.assess in its unit or above */
  const staffOf = async (tx: TenancyTx, person: string, e: Exam): Promise<boolean> =>
    (await isManager(tx, e.tenantId)) ||
    (e.classId !== null && (await tx.classroom.standing(e.tenantId, e.classId)).teacher) ||
    (await mayInUnit(tx, person, e.tenantId, e.unitId, 'learner.assess'));
  /**
   * Who of `people` cannot mark: anyone the caller sees who is not an active member of staff (a learner, a guardian, a
   * former member), and, for a manager or staff member who sees everyone, anyone who is no member at all. A teacher sees
   * only the people of their classes; a colleague they cannot see is taken as named, and row-level security gives a
   * marker the answers only while they are an active member of staff (authz examMarker).
   */
  const notStaff = async (tx: TenancyTx, tenantId: string, person: string, people: readonly string[]): Promise<string[]> => {
    const staff = new Set<string>();
    const seen = new Set<string>();
    const mine = await tx.tenancy.myMembership(tenantId);
    const seesAll = mine?.status === 'active' && holds(mine, STAFF_ROLES) && !(mine.roles.length === 1 && mine.roles[0] === 'teacher');
    let after: { at: number; personId: string } | undefined;
    for (let page = 0; page < 40; page++) {
      const list = await tx.tenancy.members(tenantId, { limit: 500, ...(after ? { after } : {}) });
      for (const m of list) {
        if (!people.includes(m.personId)) continue;
        seen.add(m.personId);
        if (m.status === 'active' && holds(m, STAFF_ROLES)) staff.add(m.personId);
      }
      const last = list.at(-1);
      if (!last || list.length < 500) break;
      after = { at: last.createdAt, personId: last.personId };
    }
    if (people.includes(person)) {
      seen.add(person);
      if (mine?.status === 'active' && holds(mine, STAFF_ROLES)) staff.add(person);
    }
    return people.filter(p => (seen.has(p) && !staff.has(p)) || (seesAll && !seen.has(p)));
  };

  /** The exam, whether the caller is its staff, and its setup as they may read it (or the refusal). */
  const load = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    examId: string,
  ): Promise<Result<{ exam: Exam; staff: boolean; setup: MarkingSetup | null }>> => {
    const exam = await tx.exams.exam(tenantId, examId);
    if (!exam) return err(notFound('exam', examId));
    const [staff, setup] = await Promise.all([staffOf(tx, ctx.principal.id, exam), tx.marking.setup(tenantId, examId)]);
    return ok({ exam, staff, setup });
  };
  const planOf = async (tx: TenancyTx, e: Exam): Promise<ExamPlan> => {
    const p = await tx.exams.plan(e.tenantId, e.id);
    if (!p) throw new NoemaError('invariant.failed', `exam ${e.id} has no plan`);
    return p;
  };
  const saveSetup = async (tx: TenancyTx, s: MarkingSetup, expected: number): Promise<MarkingSetup> => {
    if (!(await tx.marking.saveSetup(s, expected))) throw stale(expected);
    return { ...s, revision: expected + 1 };
  };
  const saveScript = async (tx: TenancyTx, s: Script): Promise<Script> => {
    if (!(await tx.marking.saveScript(s, s.revision))) throw stale(s.revision);
    return { ...s, revision: s.revision + 1 };
  };

  /** every response's scores, by code#position */
  const scoresBy = (scores: readonly Score[]): Map<string, Score[]> => {
    const out = new Map<string, Score[]>();
    for (const s of scores) out.set(rk(s.code, s.position), [...(out.get(rk(s.code, s.position)) ?? []), s]);
    return out;
  };
  const threshold = (s: MarkingSetup): number => s.second?.threshold ?? L.defaultThreshold;
  const contentOf = async (tx: TenancyTx, tenantId: string, refs: readonly { itemId: string; version: number }[]) => {
    const unique = [...new Map(refs.map(r => [`${r.itemId}@${String(r.version)}`, r])).values()];
    const versions = await tx.exams.itemVersions(tenantId, unique);
    return new Map(versions.map(v => [`${v.itemId}@${String(v.version)}`, v.content]));
  };

  /** points from a mark: rubric levels (the item's rubric) or points in halves up to the item's */
  const pointsOf = (
    setup: MarkingSetup,
    r: Response,
    m: { points?: number; levels?: Record<string, string> },
  ): { points: number; levels: Record<string, string> | null } | null => {
    if (m.levels !== undefined) {
      const rubric = setup.rubrics.find(x => x.itemId === r.itemId);
      const p = rubric ? rubricPoints(rubric.criteria, m.levels) : null;
      return p !== null && validPoints(p, r.max) ? { points: p, levels: m.levels } : null;
    }
    return m.points !== undefined && validPoints(m.points, r.max) ? { points: m.points, levels: null } : null;
  };

  const newScore = (
    r: Response,
    round: Score['round'],
    p: { points: number; levels: Record<string, string> | null },
    person: string,
    extra: { note?: string | undefined; reason?: string | undefined; replaces?: string | null },
  ): Score => ({
    id: safeId('xk_', d.newId()),
    tenantId: r.tenantId,
    examId: r.examId,
    classId: r.classId,
    unitId: r.unitId,
    code: r.code,
    position: r.position,
    round,
    points: p.points,
    levels: p.levels,
    note: (extra.note ?? '').trim(),
    replaces: extra.replaces ?? null,
    reason: (extra.reason ?? '').trim(),
    markers: r.markers,
    markedBy: person,
    markedAt: d.now(),
  });

  /** the gradebook's scale of a class's book (built-in or the tenant's own) */
  const scaleOf = async (tx: TenancyTx, tenantId: string, id: string): Promise<Scale | null> => {
    const b = builtinScale(id);
    if (b) return b;
    const s = await tx.gradebook.scale(id);
    return s && s.tenantId === tenantId ? s : null;
  };
  /** may the caller write grades in a class (a teacher of it, or a manager: the gradebook's row rules) */
  const writesGrades = async (tx: TenancyTx, tenantId: string, classId: string): Promise<boolean> =>
    (await isManager(tx, tenantId)) || (await tx.classroom.standing(tenantId, classId)).teacher;

  /* ── the setup ──────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'assess.assign_markers',
    async (
      input: {
        tenantId: string;
        examId: string;
        revision?: number;
        blind?: boolean;
        allocation?: MarkingSetup['allocation'];
        markers: string[];
        rules?: { outcomeId: string; level: string; markers: string[] }[];
        rubrics?: { itemId: string; criteria: RubricCriterion[] }[];
        second?: { percent: number; threshold: number } | null;
        appealDays?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.assign_markers';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup: was } = found.value;
        if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (e.kind !== 'written')
          return refuse(tx, ctx, e.tenantId, op, e.id, 'not_written', 'Oral and practical exams are marked on their sheets.');
        if (was && input.revision !== was.revision) return err(stale(was.revision));
        if (was && was.status !== 'marking')
          return refuse(tx, ctx, e.tenantId, op, e.id, 'locked', 'The marks are final: nothing changes now.');
        const plan = await planOf(tx, e);
        const rules = (input.rules ?? []).map(r => ({ outcomeId: r.outcomeId, level: r.level, markers: [...new Set(r.markers)] }));
        const pool = [...new Set(input.markers)];
        const everyone = [...new Set([...pool, ...rules.flatMap(r => r.markers)])];
        const stranger = (await notStaff(tx, e.tenantId, person, everyone))[0];
        if (stranger !== undefined)
          return refuse(tx, ctx, e.tenantId, op, stranger, 'marker_invalid', 'A marker is a member of staff.', {
            personId: stranger,
          });
        const cells = new Set((plan.blueprint?.cells ?? []).map(c => `${c.outcomeId}|${c.level}`));
        const ruleKeys = rules.map(r => `${r.outcomeId}|${r.level}`);
        const badRule = ruleKeys.findIndex((k, i) => ruleKeys.indexOf(k) !== i || (plan.blueprint !== null && !cells.has(k)));
        if (badRule >= 0)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'rule_invalid', 'Each rule names a cell of the blueprint once.', {
            path: `rules/${String(badRule)}`,
          });
        const [variants, sittings] = await Promise.all([tx.exams.variants(e.tenantId, e.id), tx.exams.sittings(e.tenantId, e.id)]);
        const points = new Map(variants.flatMap(v => v.items.map(i => [i.itemId, i.points] as const)));
        const rubrics = input.rubrics ?? was?.rubrics ?? [];
        for (const [k, r] of rubrics.entries()) {
          const max = points.get(r.itemId);
          if (max === undefined || rubricProblem(r.criteria) !== null || maxPointsOf(r.criteria) !== max)
            return refuse(
              tx,
              ctx,
              e.tenantId,
              op,
              r.itemId,
              'rubric_invalid',
              'A rubric is for an item of this exam and gives its points.',
              {
                path: `rubrics/${String(k)}`,
                itemId: r.itemId,
              },
            );
        }
        const sat = sittings.filter(s => s.variantId !== null && s.status !== 'absent');
        if (!sat.length) return refuse(tx, ctx, e.tenantId, op, e.id, 'no_variants', 'No learner has a paper of this exam yet.');
        const now = d.now();
        const next: MarkingSetup = {
          tenantId: e.tenantId,
          examId: e.id,
          classId: e.classId,
          unitId: e.unitId,
          blind: input.blind ?? was?.blind ?? true,
          allocation: input.allocation ?? was?.allocation ?? 'question',
          markers: everyone,
          rules,
          rubrics,
          second: input.second !== undefined ? input.second : (was?.second ?? null),
          appealDays: input.appealDays ?? was?.appealDays ?? L.defaultAppealDays,
          status: 'marking',
          revealedAt: was?.revealedAt ?? null,
          revealedBy: was?.revealedBy ?? null,
          revealedEarly: was?.revealedEarly ?? false,
          revealedReason: was?.revealedReason ?? '',
          finalisedAt: null,
          finalisedBy: null,
          releasedAt: null,
          releasedBy: null,
          category: null,
          updatedBy: person,
          updatedAt: now,
          revision: was?.revision ?? 0,
        };
        const setup = await saveSetup(tx, next, was?.revision ?? 0);
        // every sitting with a paper gets its script under a code drawn at random
        const scripts = [...(await tx.marking.scripts(e.tenantId, e.id))];
        const taken = new Set(scripts.map(s => s.code));
        const has = new Set(scripts.map(s => s.learnerId));
        for (const s of sat) {
          if (has.has(s.learnerId)) continue;
          const code = newCode(d.random, taken);
          taken.add(code);
          const script: Script = {
            tenantId: e.tenantId,
            examId: e.id,
            classId: s.classId,
            unitId: e.unitId,
            learnerId: s.learnerId,
            code,
            variantId: s.variantId,
            status: 'marking',
            items: [],
            total: null,
            max: null,
            comparable: s.comparable,
            entries: [],
            releasedAt: null,
            appealUntil: null,
            updatedBy: person,
            updatedAt: now,
            revision: 0,
          };
          scripts.push(await saveScript(tx, script));
        }
        // the responses so far follow the new setup: their markers and the sample marked twice
        const codes = scripts.map(s => s.code);
        const sample = secondSample(plan.seed, codes, setup.second?.percent ?? 0);
        const papers = dealPapers(plan.seed, codes, setup.markers);
        for (const r of await tx.marking.responses(e.tenantId, e.id)) {
          const markers = markersFor(setup, r, papers.get(r.code) ?? null);
          const second = sample.has(r.code);
          if (second === r.second && markers.join() === r.markers.join()) continue;
          if (!(await tx.marking.saveResponse({ ...r, markers, second, recordedBy: person, recordedAt: now }, r.revision)))
            throw stale(r.revision);
        }
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          assessEvent(ctx, 'MarkersAssigned', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            blind: setup.blind,
            allocation: setup.allocation,
            markers: setup.markers.length,
            second: setup.second !== null,
          }),
        ]);
        return ok({ data: { setup: setupView(setup), scripts: scripts.length }, events });
      }),
  );

  bus.handle(
    'assess.record_responses',
    async (
      input: { tenantId: string; examId: string; responses: { learnerId: string; position: number; answer?: Answer | null }[] },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.record_responses';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup } = found.value;
        if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (!setup) return refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.');
        if (setup.status !== 'marking') return refuse(tx, ctx, e.tenantId, op, e.id, 'locked', 'The marks are final: nothing changes now.');
        const plan = await planOf(tx, e);
        const [scripts, variants, existing, scores] = await Promise.all([
          tx.marking.scripts(e.tenantId, e.id),
          tx.exams.variants(e.tenantId, e.id),
          tx.marking.responses(e.tenantId, e.id),
          tx.marking.scores(e.tenantId, e.id),
        ]);
        const byLearner = new Map(scripts.map(s => [s.learnerId, s]));
        const byVariant = new Map<string, Variant>(variants.map(v => [v.id, v]));
        const responses = new Map(existing.map(r => [rk(r.code, r.position), r]));
        const marked = new Set(scores.map(s => rk(s.code, s.position)));
        const codes = scripts.map(s => s.code);
        const sample = secondSample(plan.seed, codes, setup.second?.percent ?? 0);
        const papers = dealPapers(plan.seed, codes, setup.markers);
        const refs = input.responses.flatMap(x => {
          const s = byLearner.get(x.learnerId);
          const i = s?.variantId ? byVariant.get(s.variantId)?.items[x.position - 1] : undefined;
          return i ? [{ itemId: i.itemId, version: i.version }] : [];
        });
        const contents = await contentOf(tx, e.tenantId, refs);
        const now = d.now();
        const touched = new Set<string>();
        for (const [k, x] of input.responses.entries()) {
          const s = byLearner.get(x.learnerId);
          const v = s?.variantId ? byVariant.get(s.variantId) : undefined;
          if (!s || !v)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'not_a_learner', 'That person has no paper of this exam.', {
              path: `responses/${String(k)}`,
            });
          const vi = v.items[x.position - 1];
          if (!vi)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'position_unknown', 'The paper has no item there.', {
              path: `responses/${String(k)}`,
              position: x.position,
            });
          const c = contents.get(`${vi.itemId}@${String(vi.version)}`);
          const kind = c?.kind ?? 'open';
          const a = cleanAnswer(kind, c?.options.length ?? 0, x.answer ?? null, L.maxAnswer);
          if (a === 'invalid')
            return refuse(tx, ctx, e.tenantId, op, e.id, 'answer_invalid', 'That answer does not fit the item.', {
              path: `responses/${String(k)}/answer`,
            });
          const key = rk(s.code, x.position);
          if (marked.has(key))
            return refuse(tx, ctx, e.tenantId, op, e.id, 'marked_already', 'That answer has a mark already: it stays as it was.', {
              path: `responses/${String(k)}`,
            });
          const was = responses.get(key);
          const r: Response = {
            tenantId: e.tenantId,
            examId: e.id,
            classId: s.classId,
            unitId: e.unitId,
            code: s.code,
            position: x.position,
            itemId: vi.itemId,
            version: vi.version,
            kind,
            outcomeId: vi.outcomeId,
            level: vi.level,
            max: vi.points,
            values: vi.values,
            order: vi.order,
            answer: a,
            markers: markersFor(setup, vi, papers.get(s.code) ?? null),
            second: sample.has(s.code),
            recordedBy: person,
            recordedAt: now,
            revision: was?.revision ?? 0,
          };
          if (!(await tx.marking.saveResponse(r, was?.revision ?? 0))) throw stale(was?.revision ?? 0);
          responses.set(key, { ...r, revision: (was?.revision ?? 0) + 1 });
          touched.add(s.code);
        }
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          assessEvent(ctx, 'ResponsesRecorded', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            responses: input.responses.length,
            scripts: touched.size,
          }),
        ]);
        return ok({ data: { recorded: input.responses.length, scripts: touched.size }, events });
      }),
  );

  bus.handle('assess.auto_grade', async (input: { tenantId: string; examId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.auto_grade';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await load(tx, ctx, op, input.tenantId, input.examId);
      if (!found.ok) return found;
      const { exam: e, staff, setup } = found.value;
      if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
      if (!setup) return refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.');
      if (setup.status !== 'marking') return refuse(tx, ctx, e.tenantId, op, e.id, 'locked', 'The marks are final: nothing changes now.');
      const [responses, scores] = await Promise.all([tx.marking.responses(e.tenantId, e.id), tx.marking.scores(e.tenantId, e.id)]);
      const by = scoresBy(scores);
      const contents = await contentOf(tx, e.tenantId, responses);
      let marked = 0;
      let left = 0;
      for (const r of responses) {
        if (stateOf(r, by.get(rk(r.code, r.position)) ?? [], threshold(setup)).state !== 'unmarked') continue;
        const c = contents.get(`${r.itemId}@${String(r.version)}`);
        const p = c ? autoMark(r, c) : null;
        if (p === null) {
          left++;
          continue;
        }
        await tx.marking.addScore(newScore(r, 'auto', { points: p, levels: null }, person, {}));
        marked++;
      }
      const now = d.now();
      await audited(tx, ctx, now, e.tenantId, op, e.id);
      const events = await emit(tx, [
        assessEvent(ctx, 'AutoGradeProduced', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, marked, left }),
      ]);
      return ok({ data: { marked, left }, events });
    }),
  );

  /* ── the queue ──────────────────────────────────────────────────────────────────────────────────────────────────── */

  /** A response as a marker reads it: the stem with its values, the options in the learner's order, the key, the answer. */
  const responseView = (
    r: Response,
    c: ItemContent | undefined,
    setup: MarkingSetup,
    st: MarkState,
    mine: Score | null,
    all: readonly Score[] | null,
    learnerId: string | null,
  ): Record<string, unknown> => ({
    code: r.code,
    ...(learnerId !== null ? { learnerId } : {}),
    position: r.position,
    itemId: r.itemId,
    version: r.version,
    kind: r.kind,
    max: r.max,
    ...(c
      ? {
          stem: withValues(c.stem, r.values),
          options: r.order.map(n => c.options[n] ?? ''),
          key:
            c.kind === 'choice'
              ? c.key
                  .split(',')
                  .map(s => String(r.order.indexOf(Number(s.trim()))))
                  .join(',')
              : withValues(c.key, r.values),
        }
      : {}),
    ...(setup.rubrics.some(x => x.itemId === r.itemId) ? { rubric: setup.rubrics.find(x => x.itemId === r.itemId)?.criteria } : {}),
    answer: r.answer,
    state: st.state,
    ...(all !== null && st.points !== null ? { points: st.points } : {}),
    ...(mine ? { mine: scoreView(mine, st.current?.id ?? null, false) } : {}),
    ...(all !== null ? { scores: effective(all).map(s => scoreView(s, st.current?.id ?? null, true)) } : {}),
  });

  bus.handle(
    'assess.get_marking_queue',
    async (
      input: {
        tenantId: string;
        examId: string;
        view: 'questions' | 'question' | 'papers' | 'paper';
        itemId?: string;
        code?: string;
        state?: MarkState['state'];
        mine?: boolean;
        limit?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.get_marking_queue';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup } = found.value;
        if (!setup)
          return staff
            ? refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.')
            : notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (!staff && !(setup.markers.includes(person) && (await isStaffMember(tx, e.tenantId))))
          return notAllowed(tx, ctx, e.tenantId, op, e.id);
        if ((input.view === 'question' && input.itemId === undefined) || (input.view === 'paper' && input.code === undefined))
          return refuse(tx, ctx, e.tenantId, op, e.id, 'one_view', 'Name the question or the paper to open.');
        // row-level security: the staff read every response and score, a marker those given to them
        const [responses, scores] = await Promise.all([tx.marking.responses(e.tenantId, e.id), tx.marking.scores(e.tenantId, e.id)]);
        const by = scoresBy(scores);
        // the learners of the codes: the staff's, once revealed (or when the marking is not blind)
        const showNames = staff && (!setup.blind || setup.revealedAt !== null);
        const names = showNames
          ? new Map((await tx.marking.scripts(e.tenantId, e.id)).map(s => [s.code, s.learnerId]))
          : new Map<string, string>();
        const rows = responses.map(r => {
          const own = by.get(rk(r.code, r.position)) ?? [];
          const st = stateOf(r, own, threshold(setup));
          const given = r.markers.includes(person);
          // is it waiting for the caller: unmarked, or the sample's second mark by someone who did not give the first
          const due = given && (st.state === 'unmarked' || (st.state === 'awaiting_second' && st.first?.markedBy !== person));
          const mine =
            effective(own)
              .filter(s => s.markedBy === person)
              .at(-1) ?? null;
          return { r, st, own, given, due, mine };
        });
        const pick = rows.filter(x => (input.state === undefined || x.st.state === input.state) && (!input.mine || x.given));
        const limit = input.limit ?? 100;
        const base = { setup: setupView(setup), staff, progress: progressOf(rows.map(x => x.st)) };
        if (input.view === 'questions' || input.view === 'papers') {
          const key = (x: (typeof rows)[number]) => (input.view === 'questions' ? x.r.itemId : x.r.code);
          const groups = new Map<string, typeof rows>();
          for (const x of pick) groups.set(key(x), [...(groups.get(key(x)) ?? []), x]);
          const list = [...groups].map(([k, xs]) => {
            const first = (xs[0] as (typeof rows)[number]).r;
            return {
              ...(input.view === 'questions'
                ? { itemId: k, outcomeId: first.outcomeId, level: first.level, kind: first.kind, max: first.max }
                : { code: k, ...(names.has(k) ? { learnerId: names.get(k) } : {}) }),
              ...progressOf(xs.map(x => x.st)),
              mine: xs.filter(x => x.due).length,
            };
          });
          return ok({ data: { ...base, [input.view]: list.slice(0, limit) } });
        }
        const chosen = pick
          .filter(x => (input.view === 'question' ? x.r.itemId === input.itemId : x.r.code === input.code))
          .slice(0, limit);
        const contents = await contentOf(
          tx,
          e.tenantId,
          chosen.map(x => x.r),
        );
        return ok({
          data: {
            ...base,
            responses: chosen.map(x =>
              responseView(
                x.r,
                contents.get(`${x.r.itemId}@${String(x.r.version)}`),
                setup,
                // a marker never sees another's mark while theirs is due — the exam's staff included (S2-03): the
                // first mark, the points that stand and every score stay hidden until the caller's own mark is in
                staff && !x.due ? x.st : { ...x.st, points: null },
                x.mine,
                staff && !x.due ? x.own : null,
                names.get(x.r.code) ?? null,
              ),
            ),
          },
        });
      }),
  );

  /* ── marks ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'assess.mark',
    async (
      input: {
        tenantId: string;
        examId: string;
        marks: { code: string; position: number; points?: number; levels?: Record<string, string>; note?: string; reason?: string }[];
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.mark';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup } = found.value;
        if (!setup)
          return staff
            ? refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.')
            : notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (!staff && !(setup.markers.includes(person) && (await isStaffMember(tx, e.tenantId))))
          return notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (setup.status !== 'marking') return refuse(tx, ctx, e.tenantId, op, e.id, 'locked', 'The marks are final: nothing changes now.');
        const [responses, scores] = await Promise.all([tx.marking.responses(e.tenantId, e.id), tx.marking.scores(e.tenantId, e.id)]);
        const byKey = new Map(responses.map(r => [rk(r.code, r.position), r]));
        const by = scoresBy(scores);
        const out: Record<string, unknown>[] = [];
        for (const [k, m] of input.marks.entries()) {
          const at = { path: `marks/${String(k)}` };
          const r = byKey.get(rk(m.code, m.position));
          if (!r) return refuse(tx, ctx, e.tenantId, op, e.id, 'position_unknown', 'There is no such answer to mark.', at);
          if (!staff && !r.markers.includes(person))
            return refuse(tx, ctx, e.tenantId, op, e.id, 'not_your_response', 'That answer is not given to you to mark.', at);
          const p = pointsOf(setup, r, m);
          if (!p) return refuse(tx, ctx, e.tenantId, op, e.id, 'mark_invalid', 'That mark does not fit the item.', at);
          const own = by.get(rk(r.code, r.position)) ?? [];
          const round = roundFor(r, own, person);
          if (round === 'done')
            return refuse(tx, ctx, e.tenantId, op, e.id, 'not_your_response', 'That answer is not given to you to mark.', at);
          const live = effective(own);
          const prior =
            round === 'second'
              ? live.filter(s => s.round === 'second').at(-1)
              : live.filter(s => s.round === 'first' || s.round === 'auto').at(-1);
          if (round === 'second' && prior && prior.markedBy !== person)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'not_your_response', 'That answer is not given to you to mark.', at);
          if (round === 'second' && live.some(s => (s.round === 'first' || s.round === 'auto') && s.markedBy === person))
            return refuse(tx, ctx, e.tenantId, op, e.id, 'second_same_marker', 'A second mark comes from another marker.', at);
          if (prior && !(m.reason ?? '').trim())
            return refuse(
              tx,
              ctx,
              e.tenantId,
              op,
              e.id,
              'reason_required',
              'Say why the mark changes: the earlier one stays in its history.',
              at,
            );
          const s = newScore(r, round, p, person, { note: m.note, reason: m.reason, replaces: prior?.id ?? null });
          await tx.marking.addScore(s);
          const next = [...own, s];
          by.set(rk(r.code, r.position), next);
          out.push({ code: r.code, position: r.position, round, state: stateOf(r, next, threshold(setup)).state });
        }
        const now = d.now();
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          assessEvent(ctx, 'ResponseMarked', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, marks: out.length }),
        ]);
        const progress = progressOf(responses.map(r => stateOf(r, by.get(rk(r.code, r.position)) ?? [], threshold(setup))));
        return ok({ data: { marked: out, progress }, events });
      }),
  );

  bus.handle(
    'assess.reconcile_marks',
    async (
      input: {
        tenantId: string;
        examId: string;
        marks: { code: string; position: number; points?: number; levels?: Record<string, string>; reason: string }[];
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.reconcile_marks';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup } = found.value;
        if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (!setup) return refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.');
        if (setup.status !== 'marking') return refuse(tx, ctx, e.tenantId, op, e.id, 'locked', 'The marks are final: nothing changes now.');
        const [responses, scores] = await Promise.all([tx.marking.responses(e.tenantId, e.id), tx.marking.scores(e.tenantId, e.id)]);
        const byKey = new Map(responses.map(r => [rk(r.code, r.position), r]));
        const by = scoresBy(scores);
        for (const [k, m] of input.marks.entries()) {
          const at = { path: `marks/${String(k)}` };
          const r = byKey.get(rk(m.code, m.position));
          if (!r) return refuse(tx, ctx, e.tenantId, op, e.id, 'position_unknown', 'There is no such answer to mark.', at);
          const own = by.get(rk(r.code, r.position)) ?? [];
          if (stateOf(r, own, threshold(setup)).state !== 'disagreement')
            return refuse(tx, ctx, e.tenantId, op, e.id, 'no_disagreement', 'Its two marks agree: there is nothing to moderate.', at);
          const p = pointsOf(setup, r, m);
          if (!p) return refuse(tx, ctx, e.tenantId, op, e.id, 'mark_invalid', 'That mark does not fit the item.', at);
          const s = newScore(r, 'moderation', p, person, { reason: m.reason });
          await tx.marking.addScore(s);
          by.set(rk(r.code, r.position), [...own, s]);
        }
        const now = d.now();
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          assessEvent(ctx, 'MarksReconciled', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, marks: input.marks.length }),
        ]);
        const progress = progressOf(responses.map(r => stateOf(r, by.get(rk(r.code, r.position)) ?? [], threshold(setup))));
        return ok({ data: { reconciled: input.marks.length, progress }, events });
      }),
  );

  /* ── the lock, the identities, the release ─────────────────────────────────────────────────────────────────────── */

  const blankSetup = (e: Exam, person: string): MarkingSetup => ({
    tenantId: e.tenantId,
    examId: e.id,
    classId: e.classId,
    unitId: e.unitId,
    blind: false,
    allocation: 'question',
    markers: [],
    rules: [],
    rubrics: [],
    second: null,
    appealDays: L.defaultAppealDays,
    status: 'marking',
    revealedAt: null,
    revealedBy: null,
    revealedEarly: false,
    revealedReason: '',
    finalisedAt: null,
    finalisedBy: null,
    releasedAt: null,
    releasedBy: null,
    category: null,
    updatedBy: person,
    updatedAt: d.now(),
    revision: 0,
  });

  bus.handle('assess.finalise_marks', async (input: { tenantId: string; examId: string; revision?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.finalise_marks';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await load(tx, ctx, op, input.tenantId, input.examId);
      if (!found.ok) return found;
      const { exam: e, staff } = found.value;
      if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
      let setup = found.value.setup;
      if (!setup && e.kind === 'written') return refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.');
      if (setup && input.revision !== undefined && input.revision !== setup.revision) return err(stale(setup.revision));
      if (setup && setup.status !== 'marking')
        return refuse(tx, ctx, e.tenantId, op, e.id, 'locked', 'The marks are final: nothing changes now.');
      const now = d.now();
      const sittings = new Map<string, Sitting>((await tx.exams.sittings(e.tenantId, e.id)).map(s => [s.learnerId, s]));
      let finals = 0;
      if (e.kind === 'written') {
        const [scripts, responses, scores, variants] = await Promise.all([
          tx.marking.scripts(e.tenantId, e.id),
          tx.marking.responses(e.tenantId, e.id),
          tx.marking.scores(e.tenantId, e.id),
          tx.exams.variants(e.tenantId, e.id),
        ]);
        const by = scoresBy(scores);
        const st = new Map(
          responses.map(r => [rk(r.code, r.position), stateOf(r, by.get(rk(r.code, r.position)) ?? [], threshold(setup as MarkingSetup))]),
        );
        const p = progressOf([...st.values()]);
        if (p.disagreements)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'disagreement', 'Some answers still need an agreed mark.', {
            disagreements: p.disagreements,
          });
        const sizes = new Map(variants.map(v => [v.id, v.items.length]));
        const partial = scripts.filter(s => {
          const n = responses.filter(r => r.code === s.code).length;
          return n > 0 && n < (sizes.get(s.variantId ?? '') ?? 0);
        }).length;
        if (p.unmarked || p.awaitingSecond || partial)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'unmarked', 'Some answers are not recorded or marked yet.', {
            unmarked: p.unmarked,
            awaitingSecond: p.awaitingSecond,
            scripts: partial,
          });
        for (const s of scripts) {
          const mine = responses.filter(r => r.code === s.code);
          // a script with no answer recorded was not sat: it has no result
          if (!mine.length) continue;
          const items: ResultItem[] = mine.map(r => ({
            position: r.position,
            itemId: r.itemId,
            version: r.version,
            points: st.get(rk(r.code, r.position))?.points ?? 0,
            max: r.max,
          }));
          await saveScript(tx, {
            ...s,
            status: 'final',
            items,
            total: sum(items.map(i => i.points)),
            max: sum(items.map(i => i.max)),
            comparable: sittings.get(s.learnerId)?.comparable ?? s.comparable,
            updatedBy: person,
            updatedAt: now,
          });
          finals++;
        }
      } else {
        // an oral or practical exam: the results of its sheets (every criterion marked)
        const plan = await planOf(tx, e);
        const marks = await tx.exams.marks(e.tenantId, e.id, { sheet: 'exam' });
        const max = maxPointsOf(plan.rubric);
        const learners = [...new Set(marks.map(m => m.learnerId))].sort();
        const incomplete = learners.filter(l => !plan.rubric.every(c => marks.some(m => m.learnerId === l && m.criterion === c.id))).length;
        if (!learners.length || incomplete)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'unmarked', 'Some answers are not recorded or marked yet.', { scripts: incomplete });
        if (!setup) setup = await saveSetup(tx, blankSetup(e, person), 0);
        const scripts = new Map((await tx.marking.scripts(e.tenantId, e.id)).map(s => [s.learnerId, s]));
        const taken = new Set([...scripts.values()].map(s => s.code));
        for (const l of learners) {
          const s = sittings.get(l);
          const total = sum(marks.filter(m => m.learnerId === l).map(m => m.points));
          const was = scripts.get(l);
          const code = was?.code ?? newCode(d.random, taken);
          taken.add(code);
          await saveScript(tx, {
            tenantId: e.tenantId,
            examId: e.id,
            classId: s?.classId ?? e.classId,
            unitId: e.unitId,
            learnerId: l,
            code,
            variantId: null,
            status: 'final',
            items: [],
            total,
            max,
            comparable: s?.comparable ?? true,
            entries: [],
            releasedAt: null,
            appealUntil: null,
            updatedBy: person,
            updatedAt: now,
            revision: was?.revision ?? 0,
          });
          finals++;
        }
      }
      const cur = setup as MarkingSetup;
      const next = await saveSetup(
        tx,
        { ...cur, status: 'finalised', finalisedAt: now, finalisedBy: person, updatedBy: person, updatedAt: now },
        cur.revision,
      );
      await audited(tx, ctx, now, e.tenantId, op, e.id);
      const events = await emit(tx, [
        assessEvent(ctx, 'ScoreFinalised', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, scripts: finals }),
      ]);
      return ok({ data: { setup: setupView(next), scripts: finals }, events });
    }),
  );

  bus.handle('assess.reveal_identities', async (input: { tenantId: string; examId: string; reason?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.reveal_identities';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await load(tx, ctx, op, input.tenantId, input.examId);
      if (!found.ok) return found;
      const { exam: e, staff, setup } = found.value;
      if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
      if (!setup) return refuse(tx, ctx, e.tenantId, op, e.id, 'not_set_up', 'Set up the marking first.');
      if (setup.revealedAt !== null) return ok({ data: { setup: setupView(setup), early: setup.revealedEarly } });
      const early = setup.status === 'marking';
      const reason = (input.reason ?? '').trim();
      if (early && !reason)
        return refuse(tx, ctx, e.tenantId, op, e.id, 'reason_required', 'Before the marks are final, say why the names are needed.');
      const now = d.now();
      const next = await saveSetup(
        tx,
        {
          ...setup,
          revealedAt: now,
          revealedBy: person,
          revealedEarly: early,
          revealedReason: early ? reason : '',
          updatedBy: person,
          updatedAt: now,
        },
        setup.revision,
      );
      // an early reveal is in the audit as such (the reason stays with the setup: the audit keeps codes, not free text)
      await audited(tx, ctx, now, e.tenantId, op, e.id, early ? ['early'] : []);
      const events = await emit(tx, [
        assessEvent(ctx, 'IdentitiesRevealed', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, early }),
      ]);
      return ok({ data: { setup: setupView(next), early }, events });
    }),
  );

  bus.handle(
    'assess.release_results',
    async (input: { tenantId: string; examId: string; revision: number; category: string; reason?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.release_results';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup } = found.value;
        if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
        if (!setup) return refuse(tx, ctx, e.tenantId, op, e.id, 'not_finalised', 'Finalise the marks first.');
        if (setup.revision !== input.revision) return err(stale(setup.revision));
        if (setup.status === 'released') return refuse(tx, ctx, e.tenantId, op, e.id, 'released_already', 'These results are out already.');
        if (setup.status !== 'finalised') return refuse(tx, ctx, e.tenantId, op, e.id, 'not_finalised', 'Finalise the marks first.');
        const now = d.now();
        const scripts = (await tx.marking.scripts(e.tenantId, e.id)).filter(s => s.status === 'final');
        const takenAt = e.startsAt ?? setup.finalisedAt ?? now;
        const reason = (input.reason ?? '').trim();
        const books = new Map<string, { scale: Scale; locked: boolean }>();
        for (const c of [...new Set(scripts.map(s => s.classId).filter((x): x is string => x !== null))].sort()) {
          if (!(await writesGrades(tx, e.tenantId, c)))
            return refuse(tx, ctx, e.tenantId, op, c, 'gradebook_not_yours', 'You may not write grades in that class.', { classId: c });
          const book = await tx.gradebook.book(e.tenantId, c);
          if (!book) return refuse(tx, ctx, e.tenantId, op, c, 'gradebook_missing', 'That class has no gradebook yet.', { classId: c });
          if (!book.categories.some(x => x.key === input.category))
            return refuse(tx, ctx, e.tenantId, op, c, 'category_unknown', 'The gradebook has no such category.', { classId: c });
          const scale = await scaleOf(tx, e.tenantId, book.scale);
          if (!scale) throw new NoemaError('invariant.failed', `no scale ${book.scale}`);
          const locked = book.lockedUntil !== null && takenAt < book.lockedUntil;
          if (locked && !reason)
            return refuse(tx, ctx, e.tenantId, op, c, 'gradebook_locked', 'That period of the gradebook is locked: say why.', {
              classId: c,
            });
          books.set(c, { scale, locked });
        }
        const events: CloudEvent[] = [];
        let entries = 0;
        const until = now + setup.appealDays * DAY_MS;
        for (const s of scripts) {
          const book = s.classId !== null ? books.get(s.classId) : undefined;
          let ids = s.entries;
          if (book && s.classId !== null) {
            const score = s.max && s.max > 0 ? Math.max(0, Math.min(FULL, Math.round(((s.total ?? 0) / s.max) * FULL))) : 0;
            const entry: GradeEntry = {
              id: safeId('ge_', d.newId()),
              tenantId: e.tenantId,
              classId: s.classId,
              learnerId: s.learnerId,
              category: input.category,
              score,
              raw: toLabel(book.scale.def, score),
              outcomes: [],
              assignmentId: null,
              takenAt,
              replaces: null,
              reason: book.locked ? reason : '',
              recordedBy: person,
              recordedAt: now,
            };
            await tx.gradebook.record(entry);
            ids = [...ids, entry.id];
            entries++;
            events.push(
              event(ctx, 'noema.grade.GradeRecorded.v1', entry.id, e.tenantId, {
                tenantId: e.tenantId,
                classId: entry.classId,
                learnerId: entry.learnerId,
                entryId: entry.id,
              }),
            );
          }
          await saveScript(tx, {
            ...s,
            status: 'released',
            entries: ids,
            releasedAt: now,
            appealUntil: until,
            updatedBy: person,
            updatedAt: now,
          });
        }
        const next = await saveSetup(
          tx,
          {
            ...setup,
            status: 'released',
            releasedAt: now,
            releasedBy: person,
            category: input.category,
            revealedAt: setup.revealedAt ?? now,
            revealedBy: setup.revealedBy ?? person,
            updatedBy: person,
            updatedAt: now,
          },
          setup.revision,
        );
        await audited(tx, ctx, now, e.tenantId, op, e.id, books.size && [...books.values()].some(b => b.locked) ? ['locked_period'] : []);
        const ids = await emit(tx, [
          assessEvent(ctx, 'ResultsReleased', e.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, scripts: scripts.length, entries }),
          ...events,
        ]);
        return ok({ data: { setup: setupView(next), released: scripts.length, entries }, events: ids });
      }),
  );

  const resultView = (s: Script, e: Exam | null, names: boolean, codes = true): Record<string, unknown> => ({
    examId: s.examId,
    ...(e ? { examTitle: e.title } : {}),
    ...(codes ? { code: s.code } : {}),
    ...(names ? { learnerId: s.learnerId } : {}),
    status: s.status,
    ...(s.total !== null ? { total: s.total } : {}),
    ...(s.max !== null ? { max: s.max } : {}),
    comparable: s.comparable,
    items: s.items,
    released: s.status === 'released',
    ...(s.appealUntil !== null ? { appealUntil: iso(s.appealUntil) } : {}),
  });

  bus.handle('assess.get_results', async (input: { tenantId: string; examId?: string; learnerId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.get_results';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      if (input.examId === undefined && input.learnerId === undefined)
        return refuse(tx, ctx, input.tenantId, op, null, 'one_view', 'Name an exam or a learner.');
      if (input.examId !== undefined) {
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff, setup } = found.value;
        // review S2-R2-01: while a blind marking's names are hidden, the staff's results link no learner to a code — no
        // results of one learner (the filter would name the learner of the code it answers with), and no codes at all
        // (the queue is where the codes are read; a result's code would pair with what else is known of a learner)
        const blind = staff && setup !== null && setup.blind && setup.revealedAt === null;
        if (blind && input.learnerId !== undefined)
          return refuse(
            tx,
            ctx,
            e.tenantId,
            op,
            e.id,
            'blind_marking',
            'This exam is marked blind: a learner’s result is shown once the names are revealed.',
          );
        // row-level security: the staff read every script, a learner their own released one, a guardian their ward's
        const scripts = (await tx.marking.scripts(e.tenantId, e.id)).filter(
          s => input.learnerId === undefined || s.learnerId === input.learnerId,
        );
        const names = !staff || (setup !== null && !blind);
        return ok({ data: { view: 'exam', results: scripts.map(s => resultView(s, e, names, !blind)) } });
      }
      const learnerId = input.learnerId as string;
      const out: Record<string, unknown>[] = [];
      for (const s of await tx.marking.scriptsOf(input.tenantId, learnerId)) {
        if (s.status !== 'released') continue;
        out.push(resultView(s, await tx.exams.exam(input.tenantId, s.examId), true));
      }
      return ok({ data: { view: 'learner', results: out } });
    }),
  );

  /* ── appeals ────────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'assess.file_appeal',
    async (input: { tenantId: string; examId: string; learnerId?: string; position: number; reason: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.file_appeal';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const learnerId = input.learnerId ?? person;
        if (learnerId !== person) {
          // a guardian files for a learner under the age of consent (I1-CONS's rule)
          const facts = await personFacts(tx, input.tenantId);
          const guardian = facts.relations.some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === learnerId);
          const minor = underAgeOn(await tx.consent.underAge(input.tenantId, learnerId), iso(d.now()).slice(0, 10));
          if (!guardian || !minor) return notAllowed(tx, ctx, input.tenantId, op, learnerId);
        }
        const e = await tx.exams.exam(input.tenantId, input.examId);
        if (!e) return err(notFound('exam', input.examId));
        // row-level security: the learner and their guardians read the script once released
        const s = await tx.marking.script(e.tenantId, e.id, learnerId);
        if (s?.status !== 'released')
          return refuse(tx, ctx, e.tenantId, op, e.id, 'not_released', 'There is no released result to appeal.');
        const now = d.now();
        if (s.appealUntil !== null && now > s.appealUntil)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'window_closed', 'The time to appeal is over.', { until: iso(s.appealUntil) });
        const item = s.items.find(i => i.position === input.position);
        if (!item)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'position_unknown', 'The paper has no item there.', { position: input.position });
        const open = (await tx.marking.appeals(e.tenantId, { examId: e.id, learnerId })).some(
          a => a.position === input.position && (a.status === 'submitted' || a.status === 'under_review'),
        );
        if (open) return refuse(tx, ctx, e.tenantId, op, e.id, 'appeal_open', 'That item has an appeal open already.');
        const a: Appeal = {
          id: safeId('xa_', d.newId()),
          tenantId: e.tenantId,
          examId: e.id,
          classId: s.classId,
          unitId: s.unitId,
          learnerId,
          position: input.position,
          reason: input.reason.trim(),
          filedBy: person,
          filedAt: now,
          status: 'submitted',
          reviewerId: null,
          sameMarker: false,
          before: item.points,
          after: null,
          scoreId: null,
          decision: '',
          decidedBy: null,
          decidedAt: null,
          updatedBy: person,
          updatedAt: now,
          revision: 0,
        };
        if (!(await tx.marking.saveAppeal(a, 0))) throw stale(0);
        await audited(tx, ctx, now, e.tenantId, op, a.id);
        const events = await emit(tx, [
          assessEvent(ctx, 'AppealFiled', a.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, appealId: a.id, position: a.position }),
        ]);
        return ok({ data: { appeal: appealView({ ...a, revision: 1 }) }, events });
      }),
  );

  /** An appeal with its exam, and the response it is about (the staff's read). */
  const appealFor = async (tx: TenancyTx, tenantId: string, appealId: string) => {
    const a = await tx.marking.appeal(tenantId, appealId);
    if (!a) return null;
    const e = await tx.exams.exam(tenantId, a.examId);
    return e ? { a, e } : null;
  };
  const responseOf = async (tx: TenancyTx, a: Appeal) => {
    const s = await tx.marking.script(a.tenantId, a.examId, a.learnerId);
    if (!s) return null;
    const r = (await tx.marking.responses(a.tenantId, a.examId, s.code)).find(x => x.position === a.position) ?? null;
    const scores = await tx.marking.scores(a.tenantId, a.examId, { code: s.code, position: a.position });
    return { s, r, scores };
  };

  bus.handle('assess.review_appeal', async (input: { tenantId: string; appealId: string; revision: number; reviewerId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.review_appeal';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await appealFor(tx, input.tenantId, input.appealId);
      if (!found) return err(notFound('appeal', input.appealId));
      const { a, e } = found;
      if (!(await staffOf(tx, person, e))) return notAllowed(tx, ctx, e.tenantId, op, a.id);
      if (a.revision !== input.revision) return err(stale(a.revision));
      if (a.status !== 'submitted' && a.status !== 'under_review')
        return refuse(tx, ctx, e.tenantId, op, a.id, 'appeal_state', 'That appeal is decided already.');
      const setup = await tx.marking.setup(e.tenantId, e.id);
      const reviewer = input.reviewerId ?? person;
      if (reviewer !== person && !(setup?.markers.includes(reviewer) ?? false))
        return refuse(tx, ctx, e.tenantId, op, a.id, 'reviewer_invalid', 'The reviewer is you or one of the exam’s markers.');
      const x = await responseOf(tx, a);
      const markedBy = new Set((x?.scores ?? []).filter(s => s.round !== 'auto').map(s => s.markedBy));
      // a different marker reviews where there is one: the exam's markers and the caller who did not mark it
      const others = [...new Set([...(setup?.markers ?? []), person])].filter(p => !markedBy.has(p));
      if (markedBy.has(reviewer) && others.length)
        return refuse(tx, ctx, e.tenantId, op, a.id, 'same_marker', 'Someone who did not mark it reviews it.', { others: others.length });
      const now = d.now();
      const next: Appeal = {
        ...a,
        status: 'under_review',
        reviewerId: reviewer,
        sameMarker: markedBy.has(reviewer),
        updatedBy: person,
        updatedAt: now,
      };
      if (!(await tx.marking.saveAppeal(next, a.revision))) return err(stale(a.revision));
      await audited(tx, ctx, now, e.tenantId, op, a.id, next.sameMarker ? ['same_marker'] : []);
      const events = await emit(tx, [
        assessEvent(ctx, 'AppealUnderReview', a.id, e.tenantId, {
          tenantId: e.tenantId,
          examId: e.id,
          appealId: a.id,
          sameMarker: next.sameMarker,
        }),
      ]);
      return ok({ data: { appeal: appealView({ ...next, revision: a.revision + 1 }) }, events });
    }),
  );

  bus.handle(
    'assess.decide_appeal',
    async (
      input: {
        tenantId: string;
        appealId: string;
        revision: number;
        decision: 'uphold' | 'reject';
        points?: number;
        levels?: Record<string, string>;
        reason: string;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.decide_appeal';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await appealFor(tx, input.tenantId, input.appealId);
        if (!found) return err(notFound('appeal', input.appealId));
        const { a, e } = found;
        if (!(await staffOf(tx, person, e))) return notAllowed(tx, ctx, e.tenantId, op, a.id);
        if (a.revision !== input.revision) return err(stale(a.revision));
        if (a.status !== 'under_review')
          return refuse(tx, ctx, e.tenantId, op, a.id, 'appeal_state', 'Take the appeal under review first.');
        // a member of the exam's staff who took it under review decides it themselves (or a manager does); the review of
        // a marker they named is decided by the exam's staff, who write the result and the gradebook
        if (a.reviewerId !== person && a.reviewerId === a.updatedBy && !(await isManager(tx, e.tenantId)))
          return refuse(tx, ctx, e.tenantId, op, a.id, 'not_reviewer', 'Its reviewer decides it (or a manager).');
        const reason = input.reason.trim();
        const now = d.now();
        const events: CloudEvent[] = [];
        let next: Appeal = { ...a, decision: reason, decidedBy: person, decidedAt: now, updatedBy: person, updatedAt: now };
        let result: Record<string, unknown> | null = null;
        if (input.decision === 'reject') next = { ...next, status: 'rejected' };
        else {
          const setup = await tx.marking.setup(e.tenantId, e.id);
          const x = await responseOf(tx, a);
          if (!setup || !x) throw new NoemaError('invariant.failed', `appeal ${a.id} has no script`);
          const { s, r, scores } = x;
          let p: { points: number; levels: Record<string, string> | null } | null;
          if (r) p = pointsOf(setup, r, input);
          else {
            // an oral or practical exam: the result as a whole (no item of a paper)
            p = input.points !== undefined && validPoints(input.points, s.max ?? 0) ? { points: input.points, levels: null } : null;
          }
          if (!p) return refuse(tx, ctx, e.tenantId, op, a.id, 'mark_invalid', 'That mark does not fit the item.');
          let scoreId: string | null = null;
          if (r) {
            const current = stateOf(r, scores, threshold(setup)).current;
            const sc = newScore(r, 'appeal', p, person, { reason, replaces: current?.id ?? null });
            await tx.marking.addScore(sc);
            scoreId = sc.id;
          }
          const items = s.items.map(i => (i.position === a.position ? { ...i, points: (p as { points: number }).points } : i));
          const total = r ? sum(items.map(i => i.points)) : p.points;
          let entries = s.entries;
          const last = s.entries.at(-1);
          if (s.status === 'released' && s.classId !== null && last !== undefined) {
            if (!(await writesGrades(tx, e.tenantId, s.classId)))
              return refuse(tx, ctx, e.tenantId, op, s.classId, 'gradebook_not_yours', 'You may not write grades in that class.', {
                classId: s.classId,
              });
            const book = await tx.gradebook.book(e.tenantId, s.classId);
            const old = (await tx.gradebook.entries(s.classId, s.learnerId)).find(x2 => x2.id === last);
            const scale = book ? await scaleOf(tx, e.tenantId, book.scale) : null;
            if (book && old && scale) {
              const score = s.max && s.max > 0 ? Math.max(0, Math.min(FULL, Math.round((total / s.max) * FULL))) : 0;
              const entry: GradeEntry = {
                ...old,
                id: safeId('ge_', d.newId()),
                score,
                raw: toLabel(scale.def, score),
                replaces: old.id,
                reason,
                recordedBy: person,
                recordedAt: now,
              };
              await tx.gradebook.record(entry);
              entries = [...entries, entry.id];
              events.push(
                event(ctx, 'noema.grade.GradeRecorded.v1', entry.id, e.tenantId, {
                  tenantId: e.tenantId,
                  classId: entry.classId,
                  learnerId: entry.learnerId,
                  entryId: entry.id,
                  replaces: old.id,
                }),
              );
            }
          }
          const saved = await saveScript(tx, { ...s, items, total, entries, updatedBy: person, updatedAt: now });
          result = resultView(saved, e, true);
          next = { ...next, status: 'upheld', after: p.points, scoreId };
        }
        if (!(await tx.marking.saveAppeal(next, a.revision))) return err(stale(a.revision));
        await audited(tx, ctx, now, e.tenantId, op, a.id, [next.status]);
        const ids = await emit(tx, [
          assessEvent(ctx, 'AppealResolved', a.id, e.tenantId, { tenantId: e.tenantId, examId: e.id, appealId: a.id, status: next.status }),
          ...events,
        ]);
        return ok({ data: { appeal: appealView({ ...next, revision: a.revision + 1 }), ...(result ? { result } : {}) }, events: ids });
      }),
  );

  bus.handle('assess.list_appeals', async (input: { tenantId: string; examId?: string; learnerId?: string; status?: AppealStatus }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.list_appeals';
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      // row-level security: the staff of each exam, its reviewer, the learner and their guardians
      const all = await tx.marking.appeals(input.tenantId, {
        ...(input.examId !== undefined ? { examId: input.examId } : {}),
        ...(input.learnerId !== undefined ? { learnerId: input.learnerId } : {}),
      });
      const counts = { submitted: 0, under_review: 0, upheld: 0, rejected: 0 };
      for (const a of all) counts[a.status]++;
      return ok({ data: { appeals: all.filter(a => input.status === undefined || a.status === input.status).map(appealView), counts } });
    }),
  );

  bus.handle('assess.get_appeal_history', async (input: { tenantId: string; appealId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.get_appeal_history';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const found = await appealFor(tx, input.tenantId, input.appealId);
      if (!found) return err(notFound('appeal', input.appealId));
      const { a, e } = found;
      // the marks' history is the staff's and the reviewer's; the learner sees the mark before and after on the appeal
      if (!(await staffOf(tx, person, e)) && a.reviewerId !== person) return ok({ data: { appeal: appealView(a), marks: [] } });
      const x = await responseOf(tx, a);
      const setup = await tx.marking.setup(e.tenantId, e.id);
      const current = x?.r && setup ? (stateOf(x.r, x.scores, threshold(setup)).current?.id ?? null) : null;
      return ok({ data: { appeal: appealView(a), marks: (x?.scores ?? []).map(s => scoreView(s, current, true)) } });
    }),
  );

  /* ── item analysis ──────────────────────────────────────────────────────────────────────────────────────────────── */

  /** the figure behind a flag */
  const valueOf = (s: ItemStat, f: ItemFlag): number =>
    f === 'too_easy' || f === 'too_hard'
      ? (s.p ?? 0)
      : f === 'distractor_unused'
        ? s.options.filter(o => !o.key && o.chosen === 0).length
        : (s.pointBiserial ?? 0);

  bus.handle('assess.compute_item_analysis', async (input: { tenantId: string; examId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.compute_item_analysis';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await load(tx, ctx, op, input.tenantId, input.examId);
      if (!found.ok) return found;
      const { exam: e, staff, setup } = found.value;
      if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
      if (setup?.status !== 'finalised' && setup?.status !== 'released')
        return refuse(tx, ctx, e.tenantId, op, e.id, 'not_finalised', 'Finalise the marks first.');
      const [scripts, responses, variants] = await Promise.all([
        tx.marking.scripts(e.tenantId, e.id),
        tx.marking.responses(e.tenantId, e.id),
        tx.exams.variants(e.tenantId, e.id),
      ]);
      const contents = await contentOf(tx, e.tenantId, responses);
      const taken: TakenScript[] = scripts
        .filter(s => s.status !== 'marking' && s.items.length)
        .map(s => ({
          variantId: s.variantId,
          items: responses
            .filter(r => r.code === s.code)
            .map(r => {
              const c = contents.get(`${r.itemId}@${String(r.version)}`);
              const right =
                c?.kind === 'choice'
                  ? c.key
                      .split(',')
                      .map(x => Number(x.trim()))
                      .filter(n => Number.isInteger(n))
                  : [];
              return {
                itemId: r.itemId,
                version: r.version,
                kind: r.kind,
                outcomeId: r.outcomeId,
                level: r.level,
                difficulty: c?.difficulty ?? 3,
                points: s.items.find(i => i.position === r.position)?.points ?? 0,
                max: r.max,
                options: c?.options.length ?? 0,
                right,
                chosen: (r.answer?.choices ?? []).map(p => r.order[p] ?? -1).filter(n => n >= 0),
              };
            }),
        }));
      const a = analyse(taken, variants);
      const now = d.now();
      const run = ((await tx.marking.latestAnalysis(e.tenantId, e.id))?.run ?? 0) + 1;
      await tx.marking.addAnalysis({
        tenantId: e.tenantId,
        examId: e.id,
        classId: e.classId,
        unitId: e.unitId,
        run,
        scripts: taken.length,
        suppressed: a.suppressed,
        items: a.items,
        variants: a.variants,
        computedBy: person,
        computedAt: now,
      });
      // the flags on the items' versions: raised (a reviewed one keeps its review), or cleared when no longer raised
      const before = await tx.marking.flags(e.tenantId, { examId: e.id });
      const raised = new Set<string>();
      let flags = 0;
      for (const s of a.items)
        for (const f of s.flags) {
          raised.add(`${s.itemId}@${String(s.version)}|${f}`);
          const was = before.find(x => x.itemId === s.itemId && x.version === s.version && x.flag === f);
          await tx.marking.saveFlag({
            tenantId: e.tenantId,
            itemId: s.itemId,
            version: s.version,
            examId: e.id,
            flag: f,
            value: valueOf(s, f),
            status: was && was.status !== 'cleared' ? was.status : 'open',
            note: was?.note ?? '',
            raisedBy: was?.raisedBy ?? person,
            raisedAt: was?.raisedAt ?? now,
            reviewedBy: was?.reviewedBy ?? null,
            reviewedAt: was?.reviewedAt ?? null,
          });
          flags++;
        }
      for (const x of before)
        if (x.status === 'open' && !raised.has(`${x.itemId}@${String(x.version)}|${x.flag}`))
          await tx.marking.saveFlag({ ...x, status: 'cleared' });
      await audited(tx, ctx, now, e.tenantId, op, e.id);
      const events = await emit(tx, [
        assessEvent(ctx, 'ItemAnalysisComputed', e.id, e.tenantId, {
          tenantId: e.tenantId,
          examId: e.id,
          run,
          flags,
          suppressed: a.suppressed,
        }),
      ]);
      return ok({ data: { run, scripts: taken.length, suppressed: a.suppressed, flags }, events });
    }),
  );

  bus.handle(
    'assess.get_item_analysis',
    async (
      input: {
        tenantId: string;
        examId: string;
        view?: 'table' | 'item' | 'variants';
        itemId?: string;
        flagged?: boolean;
        sort?: 'blueprint' | 'p' | 'discrimination';
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.get_item_analysis';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const found = await load(tx, ctx, op, input.tenantId, input.examId);
        if (!found.ok) return found;
        const { exam: e, staff } = found.value;
        if (!staff) return notAllowed(tx, ctx, e.tenantId, op, e.id);
        const view = input.view ?? 'table';
        if (view === 'item' && input.itemId === undefined)
          return refuse(tx, ctx, e.tenantId, op, e.id, 'one_view', 'Name the item to open.');
        const a = await tx.marking.latestAnalysis(e.tenantId, e.id);
        if (!a) return err(notFound('analysis', e.id));
        const flags = await tx.marking.flags(e.tenantId, { examId: e.id });
        const review = (s: ItemStat) =>
          flags.filter(f => f.itemId === s.itemId && f.version === s.version).map(f => ({ flag: f.flag, status: f.status }));
        const plan = await planOf(tx, e);
        const cellOrder = new Map((plan.blueprint?.cells ?? []).map((c, k) => [`${c.outcomeId}|${c.level}`, k]));
        let items = a.items.filter(s => (view !== 'item' || s.itemId === input.itemId) && (!input.flagged || s.flags.length > 0));
        const sort = input.sort ?? 'blueprint';
        items = [...items].sort((x, y) =>
          sort === 'p'
            ? (x.p ?? Infinity) - (y.p ?? Infinity) || x.itemId.localeCompare(y.itemId)
            : sort === 'discrimination'
              ? (x.pointBiserial ?? Infinity) - (y.pointBiserial ?? Infinity) || x.itemId.localeCompare(y.itemId)
              : (cellOrder.get(`${x.outcomeId}|${x.level}`) ?? 1e9) - (cellOrder.get(`${y.outcomeId}|${y.level}`) ?? 1e9) ||
                x.itemId.localeCompare(y.itemId),
        );
        const nulls = (s: ItemStat) => ({
          ...s,
          p: s.p ?? undefined,
          pointBiserial: s.pointBiserial ?? undefined,
          upperLower: s.upperLower ?? undefined,
          review: review(s),
        });
        return ok({
          data: {
            examId: e.id,
            run: a.run,
            computedAt: iso(a.computedAt),
            scripts: a.scripts,
            suppressed: a.suppressed,
            minGroup: MIN_GROUP,
            ...(view !== 'variants' ? { items: items.map(nulls) } : {}),
            ...(view === 'variants' ? { variants: a.variants.map(v => ({ ...v, mean: v.mean ?? undefined })) } : {}),
          },
        });
      }),
  );

  bus.handle(
    'assess.list_item_flags',
    async (input: { tenantId: string; itemId?: string; examId?: string; status?: ItemFlagRecord['status'] }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.list_item_flags';
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        if (!(await isStaffMember(tx, input.tenantId))) return notAllowed(tx, ctx, input.tenantId, op, null);
        const flags = await tx.marking.flags(input.tenantId, {
          ...(input.itemId !== undefined ? { itemIds: [input.itemId] } : {}),
          ...(input.examId !== undefined ? { examId: input.examId } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        });
        return ok({ data: { flags: flags.map(flagView) } });
      }),
  );

  bus.handle(
    'assess.review_item_flag',
    async (
      input: {
        tenantId: string;
        itemId: string;
        version: number;
        examId: string;
        flag: ItemFlag;
        decision: 'accepted' | 'dismissed';
        note?: string;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.review_item_flag';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!(await isStaffMember(tx, input.tenantId))) return notAllowed(tx, ctx, input.tenantId, op, null);
        const f = (await tx.marking.flags(input.tenantId, { itemIds: [input.itemId], examId: input.examId })).find(
          x => x.version === input.version && x.flag === input.flag,
        );
        if (!f) return refuse(tx, ctx, input.tenantId, op, input.itemId, 'flag_unknown', 'There is no such flag on that item.');
        const now = d.now();
        const next: ItemFlagRecord = { ...f, status: input.decision, note: (input.note ?? '').trim(), reviewedBy: person, reviewedAt: now };
        await tx.marking.saveFlag(next);
        await audited(tx, ctx, now, input.tenantId, op, input.itemId, [input.flag, input.decision]);
        const events = await emit(tx, [
          assessEvent(ctx, 'ItemFlagReviewed', input.itemId, input.tenantId, {
            tenantId: input.tenantId,
            itemId: input.itemId,
            version: input.version,
            examId: input.examId,
            flag: input.flag,
            status: input.decision,
          }),
        ]);
        return ok({ data: { flag: flagView(next) }, events });
      }),
  );
}
