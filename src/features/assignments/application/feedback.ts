/**
 * Feedback on the operation bus (plan A1-ASG, part 3, docs/adr/037): assign.set_rubric, assign.get_rubric,
 * assign.grade_with_rubric, assign.comment_inline and assign.get_feedback, and asking for work again
 * (assign.request_resubmission, docs/adr/038), in the caller's unit of work.
 *
 *  · A class's teachers and the tenant's managers set an assignment's rubric (until a submission was graded with it),
 *    grade handed-in work with it, and comment in the work, in their own name. Row-level security keeps the same rules.
 *  · A grade's points are always worked out from the rubric, the levels picked and the late penalty
 *    (src/features/assignments/domain/grading.ts); grading again adds a grade, the newest counts. The learner is told
 *    once for each version (kind assign.graded).
 *  · Peer review (docs/adr/040): a class's teacher asks for 1 to 5 reviews of each handed-in work from the learners who
 *    handed in work, never their own or their group's (assign.assign_peer_reviews); a reviewer reads the work and submits
 *    their review once, with the rubric's levels when it has one (assign.submit_peer_review); the authors read the
 *    reviews of their work, without who wrote them when anonymous (assign.get_peer_feedback). A review never counts as
 *    a grade.
 *  · Asking again keeps what was handed in as an earlier version (with its grades and comments) and opens the next one,
 *    with a due time of its own or none; the learner is told (kind assign.resubmit). At most 20 versions.
 *  · A learner reads the rubric of what was published to them, and their own grade and comments; with the grade, its
 *    event for their learning log (tutor.exercise_graded) when their share contract lets it through (docs/adr/041).
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Assignment } from '../../../contracts/assignments.ts';
import type { Anchor, Choice, Grade, InlineComment, Rubric, RubricCriterion } from '../../../contracts/feedback.ts';
import { MAX_COMMENTS } from '../../../contracts/feedback.ts';
import { MAX_VERSIONS, namesAuthor, neutralName, SUBMISSIONS_BUCKET, type Submission } from '../../../contracts/submissions.ts';
import type { PeerReview } from '../../../contracts/peer.ts';
import type { FileStore } from '../../../ports/files.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { tell } from '../../communication/application/notify.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { addressedTo, mayReadAssignments, mayRunAssignments, type AssignRefusal } from '../domain/assignment.ts';
import { anchorProblem, maxPointsOf, rubricProblem, scaled, scoreOf } from '../domain/grading.ts';
import { peerPlan } from '../domain/peer.ts';
import { gradeLogEvent } from '../domain/learner-log.ts';

export interface FeedbackDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the store of the parts' files, for links a reviewer reads them by (absent or null: no links) */
  readonly files?: FileStore | null;
}

/** how long a link to read a part stays valid */
const DOWNLOAD_TTL_SEC = 600;

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

const rubricView = (r: Rubric): Record<string, unknown> => ({
  assignmentId: r.assignmentId,
  criteria: r.criteria,
  maxPoints: maxPointsOf(r.criteria),
  setBy: r.setBy,
  setAt: iso(r.setAt),
});

/** A grade with each criterion's level named, and the points on the assignment's own scale. */
const gradeView = (g: Grade, r: Rubric | null, a: Assignment): Record<string, unknown> => {
  const out = scaled(g.final, g.maxPoints, a.points);
  return {
    id: g.id,
    submissionId: g.submissionId,
    learnerId: g.learnerId,
    choices: g.choices.map(ch => {
      const c = r?.criteria.find(x => x.id === ch.criterion);
      const l = c?.levels.find(x => x.id === ch.level);
      return {
        criterion: ch.criterion,
        level: ch.level,
        ...(c ? { title: c.title } : {}),
        ...(l ? { label: l.label, points: l.points } : {}),
        ...(ch.comment ? { comment: ch.comment } : {}),
      };
    }),
    comment: g.comment,
    points: g.points,
    maxPoints: g.maxPoints,
    penalty: g.penalty,
    final: g.final,
    ...(out !== null ? { scaled: out, outOf: a.points } : {}),
    gradedBy: g.gradedBy,
    gradedAt: iso(g.gradedAt),
    version: g.version,
  };
};

/** what a notification of a version is about: the submission for version 1 (as it always was), then each version */
const versionSource = (s: Pick<Submission, 'id' | 'version'>): string => (s.version === 1 ? s.id : `${s.id}:v${String(s.version)}`);

const commentView = (c: InlineComment): Record<string, unknown> => ({
  id: c.id,
  submissionId: c.submissionId,
  anchor: c.anchor,
  body: c.body,
  by: c.by,
  at: iso(c.at),
  version: c.version,
});

interface Ref {
  readonly tenantId: string;
  readonly assignmentId: string;
}

export function handleFeedbackOperations(bus: OperationBus, d: FeedbackDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/assign',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noAssignment = (id: string): NoemaError =>
    new NoemaError('state.not_found', `no assignment ${id}`, { params: { entity: 'assignment' } });
  const noSubmission = (): NoemaError => new NoemaError('state.not_found', 'no submission', { params: { entity: 'submission' } });
  const noRubric = (): NoemaError => new NoemaError('state.not_found', 'no rubric', { params: { entity: 'rubric' } });
  const refusal = (action: string, no: AssignRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

  /** a change by a teacher of the assignment's class or a manager, in an active tenant, while their data is not erased */
  const teaching = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, input: Ref) => {
    const writable = await tx.classroom.writable(input.tenantId);
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    if (!m || !tenant) return { error: noTenant() } as const;
    const a = await tx.assign.get(input.assignmentId);
    if (!a || a.tenantId !== input.tenantId) {
      await denied(tx, ctx, now, input.tenantId, action, input.assignmentId, 'not_found');
      return { error: noAssignment(input.assignmentId) } as const;
    }
    const no = mayRunAssignments(ctx.principal.id, tenant, m, await tx.classroom.standing(input.tenantId, a.classId));
    if (no) {
      await denied(tx, ctx, now, input.tenantId, action, a.id, no);
      return { error: refusal(action, no) } as const;
    }
    if (!writable) {
      await denied(tx, ctx, now, input.tenantId, action, a.id, 'erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') } as const;
    }
    return { assignment: a } as const;
  };

  /** who reads: a teacher of the class or a manager (all of it), or a learner it was published to (their own) */
  const reading = async (tx: TenancyTx, person: string, input: Ref) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    const no = mayReadAssignments(person, tenant, m);
    if (no) return { error: refusal('assign.read', no) } as const;
    const a = await tx.assign.get(input.assignmentId);
    if (!a || a.tenantId !== input.tenantId) return { error: noAssignment(input.assignmentId) } as const;
    const teacher = (!!m && holds(m, MANAGERS)) || (await tx.classroom.standing(input.tenantId, a.classId)).teacher;
    if (teacher) return { assignment: a, teacher: true } as const;
    const inClass = (await tx.classroom.members(a.classId)).some(e => e.personId === person && e.role === 'learner' && e.until === null);
    if (a.status !== 'published' || !addressedTo(a, person) || !inClass) return { error: noAssignment(a.id) } as const;
    return { assignment: a, teacher: false } as const;
  };

  bus.handle('assign.set_rubric', async (input: Ref & { criteria: readonly RubricCriterion[] }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const t = await teaching(tx, ctx, now, 'assign.set_rubric', input);
      if ('error' in t) return err(t.error);
      const a = t.assignment;
      const criteria: RubricCriterion[] = input.criteria.map(c => ({
        id: c.id,
        title: c.title,
        levels: c.levels.map(l => ({
          id: l.id,
          label: l.label,
          points: l.points,
          description: (l as { description?: string }).description ?? '',
        })),
      }));
      const bad = rubricProblem(criteria);
      if (bad)
        return err(
          rule(`rubric_${bad}`, 'a rubric: unique ids, 2 to 10 levels a criterion, points in halves, each criterion worth something'),
        );
      if ((await tx.feedback.latestGrades(a.id)).length)
        return err(rule('graded_already', 'work was graded with this rubric: it stays as it is'));
      const r: Rubric = { tenantId: a.tenantId, classId: a.classId, assignmentId: a.id, criteria, setBy: ctx.principal.id, setAt: now };
      await tx.feedback.setRubric(r);
      await audited(tx, ctx, now, a.tenantId, 'assign.set_rubric', a.id, [String(criteria.length)]);
      const e = event(ctx, 'noema.assign.RubricSet.v1', a.id, a.tenantId, { assignmentId: a.id, tenantId: a.tenantId });
      await tx.outbox.append([e]);
      return ok({ data: rubricView(r), events: [e.id] });
    });
  });

  bus.handle('assign.get_rubric', async (input: Ref, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const who = await reading(tx, ctx.principal.id, input);
      if ('error' in who) return err(who.error);
      const r = await tx.feedback.rubric(who.assignment.id);
      return r ? ok({ data: rubricView(r) }) : err(noRubric());
    }),
  );

  bus.handle('assign.grade_with_rubric', async (input: Ref & { learnerId: string; choices: readonly Choice[]; comment?: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const t = await teaching(tx, ctx, now, 'assign.grade_with_rubric', input);
      if ('error' in t) return err(t.error);
      const a = t.assignment;
      const r = await tx.feedback.rubric(a.id);
      if (!r) return err(rule('no_rubric', 'set the assignment’s rubric first'));
      const s = await tx.submit.of(a.id, input.learnerId);
      if (!s) return err(noSubmission());
      if (s.status !== 'submitted') return err(rule('not_handed_in', 'the work has not been handed in'));
      const score = scoreOf(r.criteria, input.choices, s.penalty);
      if (score === 'choices') return err(rule('choices', 'pick one level of the rubric for every criterion'));
      const g: Grade = {
        id: safeId('gr_', d.newId()),
        tenantId: a.tenantId,
        classId: a.classId,
        assignmentId: a.id,
        submissionId: s.id,
        learnerId: s.learnerId,
        choices: r.criteria.map(c => {
          const ch = input.choices.find(x => x.criterion === c.id) as Choice;
          return { criterion: c.id, level: ch.level, comment: (ch as { comment?: string }).comment ?? '' };
        }),
        comment: input.comment ?? '',
        ...score,
        gradedBy: ctx.principal.id,
        gradedAt: now,
        version: s.version,
      };
      const before = (await tx.feedback.grades(s.id)).filter(x => x.version === s.version);
      await tx.feedback.grade(g);
      await audited(tx, ctx, now, a.tenantId, 'assign.grade_with_rubric', s.id, [s.learnerId]);
      // the learner hears of it once for each version, however often it is graded again
      await tell(tx, {
        tenantId: a.tenantId,
        kind: 'assign.graded',
        params: { assignmentId: a.id, classId: a.classId },
        source: versionSource(s),
        by: ctx.principal.id,
        at: now,
        to: [...(s.members ?? [s.learnerId])],
        newId: d.newId,
      });
      const e = event(ctx, 'noema.assign.SubmissionGraded.v1', s.id, a.tenantId, {
        submissionId: s.id,
        assignmentId: a.id,
        gradeId: g.id,
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: { ...gradeView(g, r, a), regraded: before.length > 0 }, events: [e.id] });
    });
  });

  bus.handle('assign.comment_inline', async (input: Ref & { learnerId: string; anchor: Anchor; body: string; version?: number }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const t = await teaching(tx, ctx, now, 'assign.comment_inline', input);
      if ('error' in t) return err(t.error);
      const a = t.assignment;
      const s = await tx.submit.of(a.id, input.learnerId);
      if (!s) return err(noSubmission());
      // on the version handed in last (the current one while open is not handed in yet), or an earlier one named
      const version = input.version ?? (s.status === 'submitted' ? s.version : s.version - 1);
      const earlier = version < s.version ? (await tx.submit.versions(s.id)).find(v => v.version === version) : null;
      if (version < 1 || version > s.version || earlier === undefined) return err(rule('version', 'no such version of this work'));
      const [all, comments] = await Promise.all([tx.submit.parts(s.id), tx.feedback.comments(s.id)]);
      const parts = all.filter(p => p.version === version);
      const anchor = normalAnchor(input.anchor);
      if (anchorProblem(anchor, earlier ? earlier.text : s.text, parts))
        return err(rule('anchor', 'the comment must sit inside the text, a photo or a recording of this work'));
      if (comments.length >= MAX_COMMENTS)
        return err(rule('too_many_comments', `at most ${String(MAX_COMMENTS)} comments on one piece of work`));
      const c: InlineComment = {
        id: safeId('cm_', d.newId()),
        tenantId: a.tenantId,
        classId: a.classId,
        submissionId: s.id,
        learnerId: s.learnerId,
        anchor,
        body: input.body,
        by: ctx.principal.id,
        at: now,
        version,
      };
      await tx.feedback.comment(c);
      await audited(tx, ctx, now, a.tenantId, 'assign.comment_inline', s.id, [s.learnerId]);
      const e = event(ctx, 'noema.assign.InlineCommentAdded.v1', c.id, a.tenantId, {
        commentId: c.id,
        submissionId: s.id,
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: commentView(c), events: [e.id] });
    });
  });

  bus.handle('assign.request_resubmission', async (input: Ref & { learnerId: string; reason?: string; dueAt?: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const t = await teaching(tx, ctx, now, 'assign.request_resubmission', input);
      if ('error' in t) return err(t.error);
      const a = t.assignment;
      const s = await tx.submit.of(a.id, input.learnerId);
      if (!s) return err(noSubmission());
      if (s.status !== 'submitted') return err(rule('not_handed_in', 'the work has not been handed in'));
      if (s.version >= MAX_VERSIONS)
        return err(rule('too_many_versions', `a piece of work is asked for again at most ${String(MAX_VERSIONS - 1)} times`));
      const due = input.dueAt !== undefined ? Date.parse(input.dueAt) : null;
      if (due !== null && due <= now) return err(rule('due_in_past', 'the new due time must be later than now'));
      const reason = input.reason ?? '';
      const version = await tx.submit.reopen({ submission: s, by: ctx.principal.id, reason, nextDueAt: due, at: now });
      if (version === null) return err(rule('not_handed_in', 'the work has not been handed in'));
      await audited(tx, ctx, now, a.tenantId, 'assign.request_resubmission', s.id, [s.learnerId, `v${String(version)}`]);
      await tell(tx, {
        tenantId: a.tenantId,
        kind: 'assign.resubmit',
        params: { assignmentId: a.id, classId: a.classId },
        source: versionSource({ id: s.id, version }),
        by: ctx.principal.id,
        at: now,
        to: [...(s.members ?? [s.learnerId])],
        newId: d.newId,
      });
      const e = event(ctx, 'noema.assign.ResubmissionRequested.v1', s.id, a.tenantId, {
        submissionId: s.id,
        assignmentId: a.id,
        version,
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({
        data: {
          assignmentId: a.id,
          submissionId: s.id,
          learnerId: s.learnerId,
          version,
          reason,
          ...(due !== null ? { dueAt: iso(due) } : {}),
        },
        events: [e.id],
      });
    });
  });

  /** a review as its reader sees it: who wrote it only for the teachers, or when it is not anonymous */
  const reviewView = (x: PeerReview, r: Rubric | null, showReviewer: boolean): Record<string, unknown> => ({
    id: x.id,
    submissionId: x.submissionId,
    status: x.status,
    anonymous: x.anonymous,
    ...(showReviewer || !x.anonymous ? { reviewerId: x.reviewerId } : {}),
    choices: x.choices.map(ch => {
      const c = r?.criteria.find(y => y.id === ch.criterion);
      const l = c?.levels.find(y => y.id === ch.level);
      return {
        criterion: ch.criterion,
        level: ch.level,
        ...(c ? { title: c.title } : {}),
        ...(l ? { label: l.label, points: l.points } : {}),
        ...(ch.comment ? { comment: ch.comment } : {}),
      };
    }),
    comment: x.comment,
    ...(x.submittedAt !== null ? { submittedAt: iso(x.submittedAt) } : {}),
  });

  bus.handle('assign.assign_peer_reviews', async (input: Ref & { perWork: number; anonymous?: boolean }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const t = await teaching(tx, ctx, now, 'assign.assign_peer_reviews', input);
      if ('error' in t) return err(t.error);
      const a = t.assignment;
      if ((await tx.peer.reviews(a.id)).length)
        return err(rule('assigned_already', 'peer reviews of this assignment are assigned already'));
      const works = (await tx.submit.forAssignment(a.id))
        .filter(s => s.status === 'submitted')
        .map(s => ({
          submissionId: s.id,
          version: s.version,
          authors: [...(s.members ?? []).filter(m => m !== s.learnerId), s.learnerId],
        }));
      const plan = peerPlan(works, input.perWork, `${a.id}:${d.newId()}`);
      if (plan === 'too_few') return err(rule('too_few', `more than ${String(input.perWork)} pieces of handed-in work are needed`));
      const anonymous = input.anonymous ?? true;
      const reviews: PeerReview[] = plan.map(p => ({
        id: safeId('pr_', d.newId()),
        tenantId: a.tenantId,
        classId: a.classId,
        assignmentId: a.id,
        submissionId: p.submissionId,
        reviewerId: p.reviewerId,
        authors: works.find(w => w.submissionId === p.submissionId)?.authors ?? [],
        anonymous,
        status: 'assigned',
        choices: [],
        comment: '',
        assignedBy: ctx.principal.id,
        assignedAt: now,
        submittedAt: null,
        version: works.find(w => w.submissionId === p.submissionId)?.version ?? 1,
      }));
      await tx.peer.assign(reviews);
      await audited(tx, ctx, now, a.tenantId, 'assign.assign_peer_reviews', a.id, [
        String(reviews.length),
        anonymous ? 'anonymous' : 'named',
      ]);
      // each reviewer hears of it once
      await tell(tx, {
        tenantId: a.tenantId,
        kind: 'assign.peer_review',
        params: { assignmentId: a.id, classId: a.classId },
        source: a.id,
        by: ctx.principal.id,
        at: now,
        to: [...new Set(reviews.map(x => x.reviewerId))],
        newId: d.newId,
      });
      const e = event(ctx, 'noema.assign.PeerReviewsAssigned.v1', a.id, a.tenantId, {
        assignmentId: a.id,
        reviewIds: reviews.map(x => x.id),
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: { assignmentId: a.id, reviews: reviews.length, perWork: input.perWork, anonymous }, events: [e.id] });
    });
  });

  bus.handle('assign.submit_peer_review', async (input: Ref & { reviewId: string; choices?: readonly Choice[]; comment?: string }, ctx) => {
    const now = d.now();
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const who = await reading(tx, person, input);
      if ('error' in who) return err(who.error);
      const a = who.assignment;
      if (!(await tx.classroom.writable(input.tenantId))) return err(rule('erasing', 'your data in this tenant is being erased'));
      const x = (await tx.peer.reviews(a.id)).find(y => y.id === input.reviewId && y.reviewerId === person);
      if (!x) return err(new NoemaError('state.not_found', 'no such review', { params: { entity: 'review' } }));
      if (x.status !== 'assigned') return err(rule('submitted_already', 'the review was submitted already'));
      const r = await tx.feedback.rubric(a.id);
      const choices = (input.choices ?? []).map(c => ({
        criterion: c.criterion,
        level: c.level,
        comment: (c as { comment?: string }).comment ?? '',
      }));
      const comment = input.comment ?? '';
      if (r ? scoreOf(r.criteria, choices, 0) === 'choices' : choices.length > 0)
        return err(rule('choices', 'pick one level of the rubric for every criterion'));
      if (!r && !comment.trim()) return err(rule('comment', 'say something about the work'));
      if (!(await tx.peer.submit({ id: x.id, choices, comment, at: now })))
        return err(rule('submitted_already', 'the review was submitted already'));
      await audited(tx, ctx, now, a.tenantId, 'assign.submit_peer_review', x.id, [x.submissionId]);
      const e = event(ctx, 'noema.assign.PeerReviewSubmitted.v1', x.id, a.tenantId, {
        reviewId: x.id,
        submissionId: x.submissionId,
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: reviewView({ ...x, status: 'submitted', choices, comment, submittedAt: now }, r, true), events: [e.id] });
    });
  });

  bus.handle('assign.get_peer_feedback', async (input: Ref & { learnerId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const person = ctx.principal.id;
      const who = await reading(tx, person, input);
      if ('error' in who) return err(who.error);
      const a = who.assignment;
      const learner = input.learnerId ?? person;
      if (learner !== person && !who.teacher) return err(noSubmission());
      const [r, all, s] = await Promise.all([tx.feedback.rubric(a.id), tx.peer.reviews(a.id), tx.submit.of(a.id, learner)]);
      // on the learner's work: the submitted ones (all of them for the teachers); its authors read them through
      // feedbackOn, which never names the writer of an anonymous one
      const received = who.teacher
        ? all.filter(x => x.submissionId === s?.id)
        : (await tx.peer.feedbackOn(a.id)).filter(x => x.submissionId === s?.id);
      const mine = all.filter(x => x.reviewerId === learner);
      const toReview = await Promise.all(
        mine.map(async x => {
          // the work, for the reviewer themselves; an anonymous review names no file as its author did, and a file kept
          // where the path still names its author (sent before S2-01) is not linked
          const w = learner === person ? await tx.peer.work(x.id) : null;
          const parts = w
            ? await Promise.all(
                w.parts.map(async (p, i) => ({
                  id: p.id,
                  kind: p.kind,
                  name: x.anonymous ? neutralName(p, i) : p.name,
                  mime: p.mime,
                  size: p.size,
                  ...(d.files && p.status === 'uploaded' && !(x.anonymous && namesAuthor(p.path))
                    ? { url: await d.files.signDownload(SUBMISSIONS_BUCKET, p.path, DOWNLOAD_TTL_SEC) }
                    : {}),
                })),
              )
            : [];
          return {
            ...reviewView(x, r, true),
            ...(w ? { work: { text: w.submission.text, results: w.submission.results, parts } } : {}),
          };
        }),
      );
      return ok({
        data: {
          assignmentId: a.id,
          learnerId: learner,
          ...(r ? { rubric: rubricView(r) } : {}),
          received: received.map(x => reviewView(x, r, who.teacher)),
          toReview,
        },
      });
    }),
  );

  bus.handle('assign.get_feedback', async (input: Ref & { learnerId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const person = ctx.principal.id;
      const who = await reading(tx, person, input);
      if ('error' in who) return err(who.error);
      const a = who.assignment;
      const learner = input.learnerId ?? person;
      // someone else's feedback: only for the class's teachers and the tenant's managers
      if (learner !== person && !who.teacher) return err(noSubmission());
      const s: Submission | null = await tx.submit.of(a.id, learner);
      if (!s) return err(noSubmission());
      const [r, grades, comments] = await Promise.all([tx.feedback.rubric(a.id), tx.feedback.grades(s.id), tx.feedback.comments(s.id)]);
      const latest = grades[0];
      // the learner's own grade, for their learning log, when their share contract lets it through (docs/adr/041)
      const logEvent = latest && learner === person ? gradeLogEvent(a, latest, person, await tx.share.mine(a.tenantId)) : null;
      return ok({
        data: {
          assignmentId: a.id,
          submissionId: s.id,
          learnerId: s.learnerId,
          ...(r ? { rubric: rubricView(r) } : {}),
          ...(latest ? { grade: gradeView(latest, r, a) } : {}),
          // the teachers see every grade given; the learner the one that counts
          ...(who.teacher ? { history: grades.slice(1).map(g => gradeView(g, r, a)) } : {}),
          comments: comments.map(commentView),
          ...(logEvent ? { logEvent } : {}),
        },
      });
    }),
  );
}

/** Only the anchor's own fields, page and end set to null when not given. */
function normalAnchor(a: Anchor): Anchor {
  if (a.kind === 'text') return { kind: 'text', start: a.start, end: a.end };
  if (a.kind === 'time') return { kind: 'time', partId: a.partId, startMs: a.startMs, endMs: a.endMs ?? null };
  return { kind: 'region', partId: a.partId, page: a.page ?? null, x: a.x, y: a.y, w: a.w, h: a.h };
}
