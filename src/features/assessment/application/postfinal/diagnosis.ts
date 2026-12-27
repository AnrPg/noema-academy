/**
 * The diagnosis after the score is final on the operation bus (plan LX-EXAM, docs/adr/090): assess.set_diagnosis_map
 * (the misconceptions of an exam's distractors, the outcomes of its rubric's criteria), assess.diagnose (each learner's
 * diagnosis from their final results), assess.approve_diagnosis (a person lets a learner and their guardians see it),
 * assess.get_diagnosis (the report in two columns for a learner, the class, one outcome across the class). Every call runs
 * as the signed-in person in one unit of work, so row-level security applies (src/contracts/authz.ts) and a change commits
 * with its event (ADR 013) and its audit entry.
 *
 *  · Strictly after finalisation: diagnose, approve and every staff view refuse (rule not_final) while the exam's scores
 *    are not final — no diagnosis, probe or help exists before then. The finalisation and the results come from the narrow
 *    port FinalResultsSource (src/ports/exam-results.ts): S1-ASM's sittings and sheets, with S1-MARK's release and
 *    responses plugged in as its MarkingExtension. Nothing here writes a mark, a response or a sitting.
 *  · Who: an exam's staff (a teacher of its class, a role allowing `learner.assess` in its unit or above, the managers) set
 *    the map, diagnose, approve and read every view; a learner reads their own approved report, a guardian their ward's.
 *    People only change anything: an agent's change is refused (person_acts). The diagnosis is worked out by rules (no AI
 *    model), and it reaches a learner or a family only once a person approved it; the suggestions of next work are the
 *    teacher's alone.
 *  · The learner model is fed the existing way (docs/adr/041): an approved diagnosis gives the learner's own read the
 *    events their learning log appends (tutor.exercise_graded per outcome, independent evidence only), when their share
 *    contract lets them through.
 *  · The tenant's switches `exams` and `exam_diagnosis` (docs/adr/016): either off, every one of these is refused with
 *    switched_off; the data stays.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { isFailureSubtype, subtypeOf } from '../../../../contracts/errors/index.ts';
import {
  DIAGNOSIS_LIMITS as L,
  type CriterionLink,
  type DiagnosisMap,
  type DiagnosisRule,
  type DiagnosisView,
  type DistractorTag,
  type Finalisation,
  type LearnerDiagnosis,
  type OutcomeDiagnosis,
  type Suggestion,
} from '../../../../contracts/exam-diagnosis.ts';
import type { Exam } from '../../../../contracts/exams.ts';
import type { LearningOutcome } from '../../../../contracts/planning.ts';
import { holds, type Role } from '../../../../contracts/tenancy.ts';
import type { FinalResultsSource } from '../../../../ports/exam-results.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { audited, check, personFacts, unitFacts } from '../../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { diagnoseSitting, diagnosisLogEvents, outcomeSummaries, twoColumns } from '../../domain/postfinal/diagnosis.ts';

export interface ExamDiagnosisDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the exam's final results: S1-ASM's sittings and sheets with S1-MARK's release and responses (examFinalResults) */
  readonly results: FinalResultsSource;
}

const MANAGERS: readonly Role[] = ['owner', 'admin'];
const iso = (t: number): string => new Date(t).toISOString();
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const forbidden = (action: string, reason = 'not_allowed'): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
/** a refusal by a rule of the diagnosis: params.rule (and what the words need) */
export const diagnosisRule = (rule: DiagnosisRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/* ── views ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

const outcomeView = (o: OutcomeDiagnosis, staff: boolean): Record<string, unknown> => ({
  outcomeId: o.outcomeId,
  state: o.state,
  ...(o.independent ? { independent: o.independent } : {}),
  ...(o.supported ? { supported: o.supported } : {}),
  misconceptions: o.misconceptions.map(m => ({
    misconception: m.misconception,
    ...(m.subtype !== null ? { subtype: m.subtype } : {}),
    support: m.support,
    families: m.families,
    ...(staff ? { positions: m.positions } : {}),
  })),
  ...(o.nextStep !== null ? { nextStep: o.nextStep } : {}),
});

const outcomeWords = (o: LearningOutcome): Record<string, unknown> => ({
  id: o.id,
  ...(o.code !== null ? { code: o.code } : {}),
  text: o.text,
  ...(o.subject !== null ? { subject: o.subject } : {}),
});

const suggestionView = (s: Suggestion): Record<string, unknown> => ({ ...s });

/** The report of one learner in two columns (view A). */
const learnerReport = (d: LearnerDiagnosis, staff: boolean, current: Finalisation | null): Record<string, unknown> => {
  const cols = twoColumns(d);
  const byId = new Map(d.outcomes.map(o => [o.outcomeId, o]));
  const byCriterion = new Map(d.criteria.map(c => [c.criterion, c]));
  const cell = (x: { outcomeId: string } | { criterion: string }): Record<string, unknown> => {
    if ('outcomeId' in x) return { outcome: outcomeView(byId.get(x.outcomeId) as OutcomeDiagnosis, staff) };
    const c = byCriterion.get(x.criterion);
    return { criterion: c ? { ...c } : { criterion: x.criterion } };
  };
  return {
    examId: d.examId,
    learnerId: d.learnerId,
    ...(d.classId !== null ? { classId: d.classId } : {}),
    status: d.status,
    round: d.round,
    finalisedAt: iso(d.finalisedAt),
    comparable: d.comparable,
    strengths: cols.strengths.map(cell),
    nextSteps: cols.nextSteps.map(cell),
    outcomes: d.outcomes.map(o => outcomeView(o, staff)),
    ...(d.note !== null ? { note: d.note } : {}),
    ...(d.approvedAt !== null ? { approvedAt: iso(d.approvedAt) } : {}),
    ...(staff && d.approvedBy !== null ? { approvedBy: d.approvedBy } : {}),
    ...(staff ? { computedAt: iso(d.computedAt), stale: current !== null && current.round !== d.round } : {}),
    revision: d.revision,
  };
};

export function handleExamDiagnosisOperations(bus: OperationBus, d: ExamDiagnosisDeps): void {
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
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    rule: DiagnosisRule,
    message: string,
    extra: Record<string, unknown> = {},
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, target, rule);
    return err(diagnosisRule(rule, message, extra));
  };

  /** Member of the tenant, both switches on, and a change only a person's who is not being erased. */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<true>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'exams')) || !(await featureOn(tx, tenantId, 'exam_diagnosis'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && automated(ctx)) {
      await denied(tx, ctx, tenantId, op, null, 'person_acts');
      return err(forbidden(op, 'person_acts'));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(diagnosisRule('erasing', 'Your data in this institution is being erased: nothing is written in your name now.'));
    }
    return ok(true);
  };

  /** an exam's staff, as S1-ASM's: a manager, a teacher of its class, a role allowing learner.assess in its unit or above */
  const staffOf = async (tx: TenancyTx, person: string, e: Exam): Promise<boolean> => {
    if (holds(await tx.tenancy.myMembership(e.tenantId), MANAGERS)) return true;
    if (e.classId !== null && (await tx.classroom.standing(e.tenantId, e.classId)).teacher) return true;
    if (e.unitId === null) return false;
    const unit = await unitFacts(tx, e.tenantId, e.unitId, person);
    return !!unit && unit.grants.some(g => g.actions.includes('learner.assess'));
  };
  const ownOrWard = async (tx: TenancyTx, person: string, tenantId: string, learnerId: string): Promise<boolean> => {
    if (person === learnerId) return true;
    const facts = await personFacts(tx, tenantId);
    return facts.relations.some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === learnerId);
  };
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
    const staff = await staffOf(tx, ctx.principal.id, exam);
    if (staffOnly && !staff) {
      await denied(tx, ctx, tenantId, op, examId, 'not_allowed');
      return err(forbidden(op));
    }
    return ok({ exam, staff });
  };
  /** the exam's finalisation, or the refusal: nothing runs before the score is final */
  const finalOf = async (tx: TenancyTx, ctx: CallContext, op: string, e: Exam): Promise<Result<Finalisation>> => {
    const f = e.status === 'cancelled' ? null : await d.results.finalisation(tx, e.tenantId, e.id);
    if (!f)
      return refuse(
        tx,
        ctx,
        e.tenantId,
        op,
        e.id,
        'not_final',
        'This exam’s scores aren’t final yet: diagnosis opens once a person releases them.',
      );
    return ok(f);
  };

  /** suggestions of next work for outcomes: items mapped to them, published lesson plans of the library that serve them */
  const suggestionsFor = async (tx: TenancyTx, e: Exam, outcomeIds: readonly string[]): Promise<Map<string, Suggestion[]>> => {
    const out = new Map<string, Suggestion[]>(outcomeIds.map(o => [o, []]));
    if (!outcomeIds.length) return out;
    const push = (o: string, s: Suggestion) => {
      const xs = out.get(o);
      if (xs && xs.length < L.maxSuggestions) xs.push(s);
    };
    for (const m of await tx.plans.maps(e.tenantId, outcomeIds))
      if (m.kind === 'item' && m.subject !== null && m.item !== null)
        push(m.outcomeId, { kind: 'practice_item', outcomeId: m.outcomeId, subject: m.subject, item: m.item });
    const unitId = e.unitId ?? (e.classId !== null ? ((await tx.school.unitOfClass(e.tenantId, e.classId))?.id ?? null) : null);
    const units: (string | null)[] = [null, ...(unitId === null ? [] : (await tx.school.ancestors(e.tenantId, unitId)).map(a => a.unitId))];
    const items = await tx.library.items(e.tenantId, {
      unitIds: units,
      kind: 'lesson_plan',
      published: true,
      archived: false,
      limit: L.maxLibrary,
    });
    const wanted = new Set(outcomeIds);
    for (const it of items) {
      if (it.publishedVersion === null) continue;
      const v = await tx.library.version(e.tenantId, it.id, it.publishedVersion);
      if (v?.content.kind !== 'lesson_plan') continue;
      for (const o of v.content.plan.outcomes)
        if (wanted.has(o)) push(o, { kind: 'library_plan', outcomeId: o, libraryItemId: it.id, title: it.title });
    }
    return out;
  };
  const wordsOf = async (tx: TenancyTx, tenantId: string, ids: readonly string[]): Promise<LearningOutcome[]> =>
    ids.length ? [...(await tx.plans.outcomesById(tenantId, [...new Set(ids)].sort()))] : [];

  /* ── assess.set_diagnosis_map ───────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'assess.set_diagnosis_map',
    async (
      input: {
        tenantId: string;
        examId: string;
        distractors?: { itemId: string; version: number; option: number; misconception: string; subtype?: string }[];
        criteria?: { criterion: string; outcomes: string[] }[];
        revision?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.set_diagnosis_map';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
        if (!found.ok) return found;
        const e = found.value.exam;
        const was = await tx.examDiagnosis.map(e.tenantId, e.id);
        if (input.revision !== undefined && input.revision !== (was?.revision ?? 0)) return err(stale(was?.revision ?? 0));
        // distractors: a wrong option of a choice item's version, once each; a subtype of the error ontology that is a learner's
        const given = input.distractors ?? (was?.distractors as DistractorTag[] | undefined) ?? [];
        const versions = await tx.exams.itemVersions(e.tenantId, [
          ...new Map(given.map(t => [`${t.itemId}|${String(t.version)}`, { itemId: t.itemId, version: t.version }])).values(),
        ]);
        const seen = new Set<string>();
        const distractors: DistractorTag[] = [];
        for (const [i, t] of given.entries()) {
          const path = `distractors/${String(i)}`;
          const v = versions.find(x => x.itemId === t.itemId && x.version === t.version);
          if (!v) return refuse(tx, ctx, e.tenantId, op, e.id, 'item_unknown', 'There’s no such item in the bank.', { path });
          const right = new Set(v.content.key.split(',').map(s => Number(s.trim())));
          if (v.content.kind !== 'choice' || t.option >= v.content.options.length || right.has(t.option))
            return refuse(tx, ctx, e.tenantId, op, e.id, 'option_unknown', 'That option isn’t a wrong option of a choice item.', { path });
          const sub = t.subtype ?? null;
          if (sub !== null && (!isFailureSubtype(sub) || subtypeOf(sub)?.learner === false))
            return refuse(tx, ctx, e.tenantId, op, e.id, 'subtype_unknown', 'That isn’t a kind of learner’s error the ontology knows.', {
              path,
            });
          const k = `${t.itemId}|${String(t.version)}|${String(t.option)}`;
          if (seen.has(k)) return refuse(tx, ctx, e.tenantId, op, e.id, 'map_invalid', 'An option is tagged twice.', { path });
          seen.add(k);
          distractors.push({ itemId: t.itemId, version: t.version, option: t.option, misconception: t.misconception, subtype: sub });
        }
        // criteria: of the exam's own rubric, each once, linked to outcomes the school has
        const links = input.criteria ?? (was?.criteria as CriterionLink[] | undefined) ?? [];
        const plan = await tx.exams.plan(e.tenantId, e.id);
        const rubric = new Set((plan?.rubric ?? []).map(c => c.id));
        const known = new Set(
          (
            await wordsOf(
              tx,
              e.tenantId,
              links.flatMap(c => c.outcomes),
            )
          ).map(o => o.id),
        );
        const criteria: CriterionLink[] = [];
        for (const [i, c] of links.entries()) {
          const path = `criteria/${String(i)}`;
          if (!rubric.has(c.criterion) || criteria.some(x => x.criterion === c.criterion))
            return refuse(tx, ctx, e.tenantId, op, e.id, 'criterion_unknown', 'That criterion isn’t in this exam’s rubric.', { path });
          const bad = c.outcomes.find(o => !known.has(o));
          if (bad !== undefined)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'outcome_unknown', 'There’s no such learning outcome in your school.', {
              path,
              outcomeId: bad,
            });
          criteria.push({ criterion: c.criterion, outcomes: [...new Set(c.outcomes)].sort() });
        }
        const now = d.now();
        const next: DiagnosisMap = {
          tenantId: e.tenantId,
          examId: e.id,
          classId: e.classId,
          unitId: e.unitId,
          distractors,
          criteria,
          updatedBy: person,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.examDiagnosis.saveMap(next, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
        await audited(tx, ctx, now, e.tenantId, op, e.id);
        const events = await emit(tx, [
          event(ctx, 'DiagnosisMapSet', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            distractors: distractors.length,
            criteria: criteria.length,
            revision: next.revision,
          }),
        ]);
        return ok({
          data: { examId: e.id, distractors, criteria: criteria.map(c => ({ ...c })), revision: next.revision },
          events,
        });
      }),
  );

  /* ── assess.diagnose ────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle('assess.diagnose', async (input: { tenantId: string; examId: string; learnerIds?: string[] }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assess.diagnose';
      const person = ctx.principal.id;
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
      if (!found.ok) return found;
      const e = found.value.exam;
      const f = await finalOf(tx, ctx, op, e);
      if (!f.ok) return f;
      const results = await d.results.results(tx, e.tenantId, e.id);
      const wanted = input.learnerIds ? new Set(input.learnerIds) : null;
      if (wanted) {
        const missing = [...wanted].find(l => !results.some(r => r.learnerId === l));
        if (missing !== undefined)
          return refuse(tx, ctx, e.tenantId, op, missing, 'not_a_learner', 'That person has no final results at this exam.', {
            learnerId: missing,
          });
      }
      const map = await tx.examDiagnosis.map(e.tenantId, e.id);
      const now = d.now();
      const learners: { learnerId: string; status: string }[] = [];
      let made = 0,
        unchanged = 0,
        withdrawn = 0;
      for (const r of results) {
        if (wanted && !wanted.has(r.learnerId)) continue;
        const body = diagnoseSitting(r, map);
        const was = await tx.examDiagnosis.diagnosis(e.tenantId, e.id, r.learnerId);
        const sameAsBefore =
          was !== null &&
          was.round === f.value.round &&
          same([was.outcomes, was.criteria, was.comparable], [body.outcomes, body.criteria, body.comparable]);
        if (sameAsBefore) {
          unchanged++;
          learners.push({ learnerId: r.learnerId, status: was.status });
          continue;
        }
        if (was?.status === 'approved') withdrawn++;
        const next: LearnerDiagnosis = {
          tenantId: e.tenantId,
          examId: e.id,
          classId: r.classId,
          unitId: r.unitId,
          learnerId: r.learnerId,
          finalisedAt: f.value.finalisedAt,
          round: f.value.round,
          ...body,
          status: 'draft',
          note: null,
          computedBy: person,
          computedAt: now,
          approvedBy: null,
          approvedAt: null,
          updatedBy: person,
          updatedAt: now,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.examDiagnosis.saveDiagnosis(next, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
        made++;
        learners.push({ learnerId: r.learnerId, status: 'draft' });
      }
      await audited(tx, ctx, now, e.tenantId, op, e.id, [`round:${String(f.value.round)}`]);
      const events = await emit(tx, [
        event(ctx, 'ExamDiagnosed', e.id, e.tenantId, {
          tenantId: e.tenantId,
          examId: e.id,
          round: f.value.round,
          diagnosed: made,
          unchanged,
          withdrawn,
        }),
      ]);
      return ok({
        data: {
          examId: e.id,
          round: f.value.round,
          finalisedAt: iso(f.value.finalisedAt),
          diagnosed: made,
          unchanged,
          withdrawn,
          learners,
        },
        events,
      });
    }),
  );

  /* ── assess.approve_diagnosis ───────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'assess.approve_diagnosis',
    async (input: { tenantId: string; examId: string; learners: { learnerId: string; note?: string }[] }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.approve_diagnosis';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, true);
        if (!found.ok) return found;
        const e = found.value.exam;
        const f = await finalOf(tx, ctx, op, e);
        if (!f.ok) return f;
        const now = d.now();
        const approved: string[] = [];
        for (const [i, x] of input.learners.entries()) {
          const was = await tx.examDiagnosis.diagnosis(e.tenantId, e.id, x.learnerId);
          if (!was)
            return refuse(
              tx,
              ctx,
              e.tenantId,
              op,
              x.learnerId,
              'not_diagnosed',
              'There’s no diagnosis for that learner yet: run it first.',
              {
                path: `learners/${String(i)}`,
              },
            );
          if (was.round !== f.value.round)
            return refuse(
              tx,
              ctx,
              e.tenantId,
              op,
              x.learnerId,
              'finalisation_moved',
              'The scores were finalised again since: run the diagnosis again first.',
              {
                path: `learners/${String(i)}`,
              },
            );
          const note = x.note?.trim() ? x.note.trim() : was.note;
          const next: LearnerDiagnosis = {
            ...was,
            status: 'approved',
            note,
            approvedBy: person,
            approvedAt: now,
            updatedBy: person,
            updatedAt: now,
            revision: was.revision + 1,
          };
          if (!(await tx.examDiagnosis.saveDiagnosis(next, was.revision))) return err(stale(was.revision));
          approved.push(x.learnerId);
        }
        await audited(tx, ctx, now, e.tenantId, op, e.id, approved);
        const events = await emit(tx, [
          event(ctx, 'ExamDiagnosisApproved', e.id, e.tenantId, {
            tenantId: e.tenantId,
            examId: e.id,
            round: f.value.round,
            learnerIds: approved,
          }),
        ]);
        return ok({ data: { examId: e.id, round: f.value.round, approved }, events });
      }),
  );

  /* ── assess.get_diagnosis ───────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'assess.get_diagnosis',
    async (input: { tenantId: string; examId: string; view?: DiagnosisView; learnerId?: string; outcomeId?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'assess.get_diagnosis';
        const person = ctx.principal.id;
        const g = await gate(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const found = await examFor(tx, ctx, op, input.tenantId, input.examId, false);
        if (!found.ok) return found;
        const { exam: e, staff } = found.value;
        const view = input.view ?? (staff ? 'class' : 'learner');

        if (!staff) {
          // a learner, a guardian: their own (their ward's) report, approved by a person, without the staff's suggestions
          const learnerId = input.learnerId ?? person;
          if (view !== 'learner')
            return refuse(tx, ctx, e.tenantId, op, e.id, 'view_invalid', 'Only the report of one learner is yours to read.');
          if (!(await ownOrWard(tx, person, e.tenantId, learnerId))) return err(notFound('diagnosis', learnerId));
          const dg = await tx.examDiagnosis.diagnosis(e.tenantId, e.id, learnerId);
          if (dg?.status !== 'approved') return err(notFound('diagnosis', learnerId));
          // an upheld appeal regraded their marks after this report was made: it no longer matches the released results
          // (review S2-11), so the family reads it again once a person approves the new one
          if (await d.results.regradedAfter(tx, e.tenantId, e.id, learnerId, dg.finalisedAt)) return err(notFound('diagnosis', learnerId));
          const words = await wordsOf(
            tx,
            e.tenantId,
            dg.outcomes.map(o => o.outcomeId),
          );
          const logEvents =
            learnerId === person
              ? diagnosisLogEvents(
                  dg,
                  new Map(words.filter(w => w.subject !== null).map(w => [w.id, w.subject as string])),
                  await tx.share.mine(e.tenantId),
                )
              : [];
          return ok({
            data: {
              view: 'learner',
              report: learnerReport(dg, false, null),
              outcomes: words.map(outcomeWords),
              ...(logEvents.length ? { logEvents } : {}),
            },
          });
        }

        const f = await finalOf(tx, ctx, op, e);
        if (!f.ok) return f;
        if (view === 'learner') {
          if (input.learnerId === undefined)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'view_invalid', 'Name the learner whose report you want.');
          const dg = await tx.examDiagnosis.diagnosis(e.tenantId, e.id, input.learnerId);
          if (!dg) return err(notFound('diagnosis', input.learnerId));
          const steps = dg.outcomes.filter(o => o.nextStep !== null).map(o => o.outcomeId);
          const sugg = await suggestionsFor(tx, e, steps);
          const words = await wordsOf(
            tx,
            e.tenantId,
            dg.outcomes.map(o => o.outcomeId),
          );
          return ok({
            data: {
              view,
              report: learnerReport(dg, true, f.value),
              outcomes: words.map(outcomeWords),
              suggestions: [...sugg.values()].flat().map(suggestionView),
            },
          });
        }
        const all = await tx.examDiagnosis.diagnoses(e.tenantId, e.id);
        const summaries = outcomeSummaries(all);
        if (view === 'outcome') {
          if (input.outcomeId === undefined)
            return refuse(tx, ctx, e.tenantId, op, e.id, 'view_invalid', 'Name the learning outcome you want to see.');
          const oid = input.outcomeId;
          const summary = summaries.find(s => s.outcomeId === oid);
          if (!summary) return err(notFound('outcome', oid));
          const sugg = await suggestionsFor(tx, e, [oid]);
          const words = await wordsOf(tx, e.tenantId, [oid]);
          return ok({
            data: {
              view,
              examId: e.id,
              round: f.value.round,
              outcome: words[0] ? outcomeWords(words[0]) : { id: oid, text: oid },
              summary,
              learners: all.flatMap(dg => {
                const o = dg.outcomes.find(x => x.outcomeId === oid);
                return o
                  ? [{ learnerId: dg.learnerId, status: dg.status, stale: dg.round !== f.value.round, ...outcomeView(o, true) }]
                  : [];
              }),
              suggestions: (sugg.get(oid) ?? []).map(suggestionView),
            },
          });
        }
        // the class (view B): each outcome's states and misconceptions, each learner's states and steps
        const steps = summaries.filter(s => Object.keys(s.nextSteps).length > 0).map(s => s.outcomeId);
        const sugg = await suggestionsFor(tx, e, steps);
        const words = await wordsOf(
          tx,
          e.tenantId,
          summaries.map(s => s.outcomeId),
        );
        return ok({
          data: {
            view: 'class',
            examId: e.id,
            round: f.value.round,
            finalisedAt: iso(f.value.finalisedAt),
            outcomes: words.map(outcomeWords),
            summaries,
            learners: all.map(dg => ({
              learnerId: dg.learnerId,
              ...(dg.classId !== null ? { classId: dg.classId } : {}),
              status: dg.status,
              stale: dg.round !== f.value.round,
              comparable: dg.comparable,
              states: Object.fromEntries(dg.outcomes.map(o => [o.outcomeId, o.state])),
              strengths: twoColumns(dg).strengths.length,
              nextSteps: twoColumns(dg).nextSteps.length,
            })),
            suggestions: [...sugg.values()].flat().map(suggestionView),
          },
        });
      }),
  );
}
