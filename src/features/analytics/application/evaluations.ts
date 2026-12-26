/**
 * The anonymous course evaluation on the operation bus (plan S1-REP, docs/adr/095): a school's questionnaires
 * (report.save_evaluation_form, list_evaluation_forms), opened for a class for a window (report.open_evaluation,
 * close_evaluation), answered by its learners (report.list_evaluations, get_evaluation, submit_evaluation), read once
 * closed (report.get_evaluation_results) and its free text reviewed by a person (report.list_evaluation_comments,
 * moderate_evaluation_comment). Every call runs as the signed-in person in one unit of work.
 *
 *  · Anonymity: the answer names no one and carries no time; its id is random (never the server's id sequence); who
 *    answered is a separate ledger (a person and an evaluation) that enforces one answer each and cannot be joined to an
 *    answer; the event and the audit entry of a submission name the evaluation only, never what was answered; free text
 *    is kept apart from the rest of the same learner's answers.
 *  · Results are shown once the evaluation is closed (by a person, or its window passed) and at least five learners
 *    answered (the database gives the answers only then, 058); a question fewer than five answered shows no numbers. The
 *    course's teachers read their own course's results; a manager and whoever may manage the unit read them too and the
 *    pooled results of a questionnaire over a part of the school (never course beside course: no ranking of teachers).
 *  · Free text reaches the teacher only once a person (a manager, or whoever may manage the unit — never a teacher of that
 *    course) approved it; no AI reads or summarises it here, and an agent never receives it.
 *  · Switch `course_evaluation` (docs/adr/016): off, refused (switched_off); the data stays.
 */
import { err, ok } from '../../../kernel/result.ts';
import {
  MIN_GROUP,
  SCHOOL_REPORT_LIMITS as L,
  evaluationClosed,
  type Evaluation,
  type EvaluationComment,
  type EvaluationForm,
  type FormStatus,
  type Question,
} from '../../../contracts/school-reports.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { cleanAnswers, cleanQuestions, questionsProblem, resultsOf, windowOk } from '../domain/evaluation.ts';
import { iso, isManager, mayInUnit, notFound, reportKit, safeId, stale, type ReportsDeps } from './report-access.ts';

export interface EvaluationDeps extends ReportsDeps {
  /** random bytes for the ids of answers and texts (default: the platform's CSPRNG) */
  readonly random?: (n: number) => Uint8Array;
}

const formView = (f: EvaluationForm): Record<string, unknown> => ({
  id: f.id,
  unitId: f.unitId,
  title: f.title,
  questions: f.questions,
  status: f.status,
  updatedAt: iso(f.updatedAt),
  revision: f.revision,
});

export function handleEvaluationOperations(bus: OperationBus, d: EvaluationDeps): void {
  const k = reportKit(d, '/noema/report');
  const random = d.random ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));
  const anonId = (prefix: string): string =>
    prefix + [...random(12)].map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.charAt(b & 63)).join('');

  /** whoever runs evaluations in the class's unit: a manager, or a role allowing unit.manage there or above */
  const runs = (tx: TenancyTx, person: string, tenantId: string, unitId: string | null) =>
    mayInUnit(tx, person, tenantId, unitId, 'unit.manage');
  /** may read an evaluation's results: a teacher of its course, or whoever runs evaluations there */
  const reads = async (tx: TenancyTx, person: string, e: Evaluation) =>
    e.teacherIds.includes(person) || (await runs(tx, person, e.tenantId, e.unitId));
  const isLearnerOf = async (tx: TenancyTx, person: string, tenantId: string, classId: string) =>
    (await tx.enrolment.myEnrolments(tenantId)).some(
      x => x.personId === person && x.classId === classId && x.role === 'learner' && x.until === null,
    );
  const isOpen = (e: Evaluation, now: number) => e.status === 'open' && e.opensAt <= now && now < e.closesAt;

  const evaluationView = async (tx: TenancyTx, person: string, e: Evaluation, now: number, staff: boolean) => ({
    id: e.id,
    formId: e.formId,
    title: e.title,
    classId: e.classId,
    opensAt: iso(e.opensAt),
    closesAt: iso(e.closesAt),
    state: isOpen(e, now) ? 'open' : evaluationClosed(e, now) ? 'closed' : 'scheduled',
    ...(staff
      ? { answered: (await tx.schoolReports.answerCount(e.tenantId, e.id)) ?? undefined, teacherIds: e.teacherIds }
      : { done: await tx.schoolReports.answered(e.tenantId, e.id) }),
  });

  /* ── questionnaires ─────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'report.save_evaluation_form',
    async (
      input: {
        tenantId: string;
        formId?: string;
        unitId?: string;
        title: string;
        questions: Question[];
        status?: FormStatus;
        revision: number;
      },
      ctx,
    ) => {
      const op = 'report.save_evaluation_form';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation', { write: true, person: true });
        if (!g.ok) return g;
        const was = input.formId !== undefined ? await tx.schoolReports.form(input.tenantId, input.formId) : null;
        if (input.formId !== undefined && !was) return k.missing(tx, ctx, input.tenantId, op, 'form', input.formId);
        const unitId = was ? was.unitId : (input.unitId ?? null);
        if (unitId !== null && !(await tx.school.unit(input.tenantId, unitId)))
          return k.refuse(tx, ctx, input.tenantId, op, unitId, 'unit_unknown', 'There’s no such unit in your school.');
        if (!(await runs(tx, person, input.tenantId, unitId)) || (unitId === null && !(await isManager(tx, input.tenantId))))
          return k.notAllowed(tx, ctx, input.tenantId, op, unitId);
        if ((was?.revision ?? 0) !== input.revision) return err(stale(was?.revision ?? 0));
        if (!was && (await tx.schoolReports.forms(input.tenantId)).length >= L.maxForms)
          return k.refuse(tx, ctx, input.tenantId, op, null, 'too_many', 'Your school has as many questionnaires as it may keep.', {
            max: L.maxForms,
          });
        const problem = questionsProblem(input.questions);
        if (problem !== null || !input.title.trim())
          return k.refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.formId ?? null,
            'questions',
            'Check the questions: their kinds, words and options.',
            {
              problem: problem ?? 'title',
            },
          );
        const f: EvaluationForm = {
          id: was?.id ?? safeId('evf_', d.newId()),
          tenantId: input.tenantId,
          unitId,
          title: input.title.trim(),
          questions: cleanQuestions(input.questions),
          status: input.status ?? was?.status ?? 'active',
          createdBy: was?.createdBy ?? person,
          createdAt: was?.createdAt ?? now,
          updatedBy: person,
          updatedAt: now,
          revision: input.revision + 1,
        };
        if (!(await tx.schoolReports.saveForm(f, input.revision))) return err(stale(input.revision));
        await audited(tx, ctx, now, input.tenantId, op, f.id, [was ? 'changed' : 'new', f.status]);
        const ids = await k.emit(tx, [
          k.event(ctx, 'noema.report.EvaluationFormSaved.v1', f.id, input.tenantId, {
            tenantId: input.tenantId,
            formId: f.id,
            status: f.status,
          }),
        ]);
        return ok({ data: formView(f), events: ids });
      });
    },
  );

  bus.handle('report.list_evaluation_forms', async (input: { tenantId: string }, ctx) => {
    const op = 'report.list_evaluation_forms';
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation');
      if (!g.ok) return g;
      // the staff read them (row-level security); a learner reads none
      return ok({ data: { forms: (await tx.schoolReports.forms(input.tenantId)).map(formView) } });
    });
  });

  /* ── opening and closing ────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'report.open_evaluation',
    async (input: { tenantId: string; formId: string; classId: string; opensAt?: string; closesAt: string }, ctx) => {
      const op = 'report.open_evaluation';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation', { write: true, person: true });
        if (!g.ok) return g;
        const f = await tx.schoolReports.form(input.tenantId, input.formId);
        if (!f) return k.missing(tx, ctx, input.tenantId, op, 'form', input.formId);
        const space = await tx.classroom.space(input.classId);
        if (!space || space.tenantId !== input.tenantId) return k.missing(tx, ctx, input.tenantId, op, 'class', input.classId);
        const unit = await tx.school.unitOfClass(input.tenantId, input.classId);
        const unitId = unit?.id ?? null;
        if (!(await runs(tx, person, input.tenantId, unitId))) return k.notAllowed(tx, ctx, input.tenantId, op, input.classId);
        if (f.status !== 'active') return k.refuse(tx, ctx, input.tenantId, op, f.id, 'form_retired', 'This questionnaire is retired.');
        const opensAt = input.opensAt !== undefined ? Date.parse(input.opensAt) : now;
        const closesAt = Date.parse(input.closesAt);
        if (!windowOk(opensAt, closesAt, now))
          return k.refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.classId,
            'window',
            'An evaluation closes after it opens, in the future, within 60 days.',
            {
              maxDays: L.maxWindowDays,
            },
          );
        const [members, staff] = await Promise.all([
          tx.classroom.members(input.classId),
          tx.school.classStaff(input.tenantId, input.classId),
        ]);
        const teacherIds = [
          ...new Set([
            space.createdBy,
            ...members.filter(e => e.role === 'teacher').map(e => e.personId),
            ...staff.filter(s => s.role === 'coteacher').map(s => s.personId),
          ]),
        ].sort();
        const e: Evaluation = {
          id: safeId('ev_', d.newId()),
          tenantId: input.tenantId,
          formId: f.id,
          formRevision: f.revision,
          title: f.title,
          questions: f.questions,
          classId: input.classId,
          unitId,
          teacherIds,
          opensAt,
          closesAt,
          status: 'open',
          openedBy: person,
          openedAt: now,
          closedBy: null,
          closedAt: null,
          revision: 1,
        };
        await tx.schoolReports.addEvaluation(e);
        await audited(tx, ctx, now, input.tenantId, op, e.id, [f.id, input.classId]);
        const ids = await k.emit(tx, [
          k.event(ctx, 'noema.report.EvaluationOpened.v1', e.id, input.tenantId, {
            tenantId: input.tenantId,
            evaluationId: e.id,
            formId: f.id,
            classId: input.classId,
          }),
        ]);
        return ok({ data: await evaluationView(tx, person, e, now, true), events: ids });
      });
    },
  );

  bus.handle('report.close_evaluation', async (input: { tenantId: string; evaluationId: string }, ctx) => {
    const op = 'report.close_evaluation';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation', { write: true, person: true });
      if (!g.ok) return g;
      const e = await tx.schoolReports.evaluation(input.tenantId, input.evaluationId);
      if (!e) return k.missing(tx, ctx, input.tenantId, op, 'evaluation', input.evaluationId);
      if (!(await runs(tx, person, input.tenantId, e.unitId))) return k.notAllowed(tx, ctx, input.tenantId, op, e.id);
      if (e.status === 'closed') return k.refuse(tx, ctx, input.tenantId, op, e.id, 'already_closed', 'This evaluation is closed already.');
      const next: Evaluation = {
        ...e,
        status: 'closed',
        closedBy: person,
        closedAt: now,
        closesAt: Math.min(e.closesAt, Math.max(now, e.opensAt + 1)),
      };
      if (!(await tx.schoolReports.saveEvaluation(next, e.revision))) return err(stale(e.revision));
      await audited(tx, ctx, now, input.tenantId, op, e.id);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.report.EvaluationClosed.v1', e.id, input.tenantId, { tenantId: input.tenantId, evaluationId: e.id }),
      ]);
      return ok({ data: await evaluationView(tx, person, { ...next, revision: e.revision + 1 }, now, true), events: ids });
    });
  });

  /* ── answering ──────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle('report.list_evaluations', async (input: { tenantId: string; classId?: string }, ctx) => {
    const op = 'report.list_evaluations';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation');
      if (!g.ok) return g;
      const all = (
        await tx.schoolReports.evaluations(input.tenantId, input.classId !== undefined ? { classIds: [input.classId] } : {})
      ).slice(0, L.maxList);
      const toAnswer = [];
      const staff = [];
      for (const e of all) {
        if (await isLearnerOf(tx, person, input.tenantId, e.classId)) {
          if (e.opensAt <= now) toAnswer.push(await evaluationView(tx, person, e, now, false));
        } else if ((await reads(tx, person, e)) || (await tx.schoolReports.answerCount(e.tenantId, e.id)) !== null)
          staff.push(await evaluationView(tx, person, e, now, true));
      }
      return ok({ data: { toAnswer, staff, at: iso(now) } });
    });
  });

  bus.handle('report.get_evaluation', async (input: { tenantId: string; evaluationId: string }, ctx) => {
    const op = 'report.get_evaluation';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation');
      if (!g.ok) return g;
      const e = await tx.schoolReports.evaluation(input.tenantId, input.evaluationId);
      if (!e) return k.missing(tx, ctx, input.tenantId, op, 'evaluation', input.evaluationId);
      const learner = await isLearnerOf(tx, person, input.tenantId, e.classId);
      return ok({ data: { ...(await evaluationView(tx, person, e, now, !learner)), questions: e.questions } });
    });
  });

  bus.handle(
    'report.submit_evaluation',
    async (input: { tenantId: string; evaluationId: string; answers: Record<string, unknown> }, ctx) => {
      const op = 'report.submit_evaluation';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        // a learner answers for themselves: never an agent, never a service
        const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation', { write: true, person: true });
        if (!g.ok) return g;
        const e = await tx.schoolReports.evaluation(input.tenantId, input.evaluationId);
        if (!e) return k.missing(tx, ctx, input.tenantId, op, 'evaluation', input.evaluationId);
        if (!(await isLearnerOf(tx, person, input.tenantId, e.classId)))
          return k.refuse(tx, ctx, input.tenantId, op, e.id, 'not_learner', 'Only the learners of the course answer its evaluation.');
        if (!isOpen(e, now)) return k.refuse(tx, ctx, input.tenantId, op, e.id, 'not_open', 'This evaluation is not open.');
        if (await tx.schoolReports.answered(input.tenantId, e.id))
          return k.refuse(tx, ctx, input.tenantId, op, e.id, 'already_answered', 'You have answered this evaluation already.');
        const clean = cleanAnswers(e.questions, input.answers);
        if (clean === 'answers')
          return k.refuse(tx, ctx, input.tenantId, op, e.id, 'answers', 'Answer every required question, within its choices.');
        const comments: EvaluationComment[] = clean.texts.map(t => ({
          id: anonId('evc_'),
          tenantId: input.tenantId,
          evaluationId: e.id,
          classId: e.classId,
          unitId: e.unitId,
          questionId: t.questionId,
          body: t.body,
          status: 'pending',
          reviewedBy: null,
          reviewedAt: null,
        }));
        const outcome = await tx.schoolReports.submit(
          input.tenantId,
          e.id,
          { id: anonId('eva_'), tenantId: input.tenantId, evaluationId: e.id, classId: e.classId, values: clean.values },
          comments,
        );
        if (outcome === 'answered')
          return k.refuse(tx, ctx, input.tenantId, op, e.id, 'already_answered', 'You have answered this evaluation already.');
        if (outcome === 'closed') return k.refuse(tx, ctx, input.tenantId, op, e.id, 'not_open', 'This evaluation is not open.');
        // the audit and the event name the evaluation, never an answer
        await audited(tx, ctx, now, input.tenantId, op, e.id);
        const ids = await k.emit(tx, [
          k.event(ctx, 'noema.report.EvaluationSubmitted.v1', e.id, input.tenantId, { tenantId: input.tenantId, evaluationId: e.id }),
        ]);
        return ok({ data: { evaluationId: e.id, done: true }, events: ids });
      });
    },
  );

  /* ── results ────────────────────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle(
    'report.get_evaluation_results',
    async (input: { tenantId: string; evaluationId?: string; formId?: string; unitId?: string }, ctx) => {
      const op = 'report.get_evaluation_results';
      const person = ctx.principal.id;
      const now = d.now();
      const human = ctx.principal.kind !== 'agent' && ctx.principal.kind !== 'service';
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation');
        if (!g.ok) return g;
        if (input.evaluationId !== undefined) {
          const e = await tx.schoolReports.evaluation(input.tenantId, input.evaluationId);
          if (!e || !(await reads(tx, person, e))) {
            await k.denied(tx, ctx, input.tenantId, op, input.evaluationId, 'not_found');
            return err(notFound('evaluation', input.evaluationId));
          }
          const answered = (await tx.schoolReports.answerCount(e.tenantId, e.id)) ?? 0;
          const base = { evaluationId: e.id, title: e.title, classId: e.classId, answered, minGroup: MIN_GROUP };
          if (!evaluationClosed(e, now)) return ok({ data: { ...base, shown: false, reason: 'not_closed' } });
          const answers = await tx.schoolReports.shownAnswers(e.tenantId, e.id, now);
          if (!answers.length) return ok({ data: { ...base, shown: false, reason: 'too_few_answers' } });
          // free text: only the approved, only to a person (an agent never receives it, so no AI summarises it unseen)
          const texts = human ? await tx.schoolReports.shownComments(e.tenantId, e.id, now) : [];
          return ok({
            data: {
              ...base,
              shown: true,
              questions: e.questions,
              results: resultsOf(e.questions, answers, texts),
              ...(human ? {} : { textsWithheld: true }),
            },
          });
        }
        // pooled over a questionnaire, a part of the school: whoever runs evaluations there
        if (input.formId === undefined)
          return k.refuse(tx, ctx, input.tenantId, op, null, 'which', 'Name an evaluation or a questionnaire.');
        const unitId = input.unitId ?? null;
        if (!(await runs(tx, person, input.tenantId, unitId)) || (unitId === null && !(await isManager(tx, input.tenantId))))
          return k.notAllowed(tx, ctx, input.tenantId, op, unitId);
        const f = await tx.schoolReports.form(input.tenantId, input.formId);
        if (!f) return k.missing(tx, ctx, input.tenantId, op, 'form', input.formId);
        const below = unitId === null ? null : new Set((await tx.school.descendants(input.tenantId, unitId)).map(s => s.unitId));
        const evs = (await tx.schoolReports.evaluations(input.tenantId, { formId: f.id })).filter(
          e => below === null || (e.unitId !== null && below.has(e.unitId)),
        );
        // only evaluations shown on their own: a smaller one never adds to a pool (it could be worked out by difference)
        const pooled = [];
        let included = 0;
        for (const e of evs) {
          const a = await tx.schoolReports.shownAnswers(e.tenantId, e.id, now);
          if (a.length) {
            included++;
            pooled.push(...a.map(x => ({ values: x.values })));
          }
        }
        const qs = f.questions.filter(q => q.kind !== 'text');
        return ok({
          data: {
            formId: f.id,
            unitId,
            evaluations: included,
            answered: pooled.length,
            shown: pooled.length > 0,
            questions: qs,
            results: pooled.length ? resultsOf(qs, pooled, []) : [],
          },
        });
      });
    },
  );

  /* ── moderation of free text ────────────────────────────────────────────────────────────────────────────────────── */

  bus.handle('report.list_evaluation_comments', async (input: { tenantId: string; evaluationId?: string }, ctx) => {
    const op = 'report.list_evaluation_comments';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation', { person: true });
      if (!g.ok) return g;
      const pending = await tx.schoolReports.comments(input.tenantId, {
        status: 'pending',
        ...(input.evaluationId !== undefined ? { evaluationId: input.evaluationId } : {}),
      });
      // a teacher of the course never reviews its texts
      const out = [];
      const evs = new Map<string, Evaluation | null>();
      for (const c of pending) {
        if (!evs.has(c.evaluationId)) evs.set(c.evaluationId, await tx.schoolReports.evaluation(input.tenantId, c.evaluationId));
        const e = evs.get(c.evaluationId);
        if (!e || e.teacherIds.includes(person)) continue;
        out.push({ id: c.id, evaluationId: c.evaluationId, classId: c.classId, questionId: c.questionId, body: c.body });
        if (out.length >= L.maxComments) break;
      }
      return ok({ data: { comments: out } });
    });
  });

  bus.handle(
    'report.moderate_evaluation_comment',
    async (input: { tenantId: string; commentId: string; decision: 'approve' | 'reject' }, ctx) => {
      const op = 'report.moderate_evaluation_comment';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'course_evaluation', { write: true, person: true });
        if (!g.ok) return g;
        const c = (await tx.schoolReports.comments(input.tenantId, {})).find(x => x.id === input.commentId);
        if (!c) return k.missing(tx, ctx, input.tenantId, op, 'comment', input.commentId);
        const e = await tx.schoolReports.evaluation(input.tenantId, c.evaluationId);
        if (e?.teacherIds.includes(person))
          return k.refuse(tx, ctx, input.tenantId, op, c.id, 'own_course', 'Someone else reviews what is written about your course.');
        if (c.status !== 'pending')
          return k.refuse(tx, ctx, input.tenantId, op, c.id, 'comment_reviewed', 'This text was reviewed already.');
        const status = input.decision === 'approve' ? 'approved' : 'rejected';
        if (!(await tx.schoolReports.reviewComment(input.tenantId, c.id, status, person, now)))
          return k.refuse(tx, ctx, input.tenantId, op, c.id, 'comment_reviewed', 'This text was reviewed already.');
        await audited(tx, ctx, now, input.tenantId, op, c.id, [status]);
        const ids = await k.emit(tx, [
          k.event(ctx, 'noema.report.EvaluationCommentModerated.v1', c.id, input.tenantId, {
            tenantId: input.tenantId,
            evaluationId: c.evaluationId,
            commentId: c.id,
            status,
          }),
        ]);
        return ok({ data: { id: c.id, status }, events: ids });
      });
    },
  );
}
