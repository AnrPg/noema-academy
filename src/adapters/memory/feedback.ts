/**
 * FeedbackStore in memory, as cloud/sql/institutions/015_feedback.sql: the generated row rules (policyOf) and the
 * triggers (a rubric fixed once a submission was graded; a grade only for a handed-in submission, a comment only on an
 * existing one, each naming it truly). Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a
 * unit of work's rollback undoes them; they go with their submission.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Grade, InlineComment, Rubric } from '../../contracts/feedback.ts';
import type { Submission } from '../../contracts/submissions.ts';
import type { FeedbackStore } from '../../ports/feedback.ts';

export interface FeedbackTables {
  submissions: Map<string, Submission>;
  rubrics: Map<string, Rubric>;
  grades: Grade[];
  comments: InlineComment[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

/** The grades and comments of submissions that go (the foreign keys' cascade). */
export function dropFeedback(t: FeedbackTables, gone: ReadonlySet<string>): void {
  t.grades = t.grades.filter(g => !gone.has(g.submissionId));
  t.comments = t.comments.filter(c => !gone.has(c.submissionId));
}

export function feedbackFor(db: { t: FeedbackTables }, f: RowFacts): FeedbackStore {
  const pr = policyOf('assignment_rubrics');
  const pg = policyOf('submission_grades');
  const pc = policyOf('submission_comments');
  const rrow = (r: Rubric) => ({ tenant_id: r.tenantId, class_id: r.classId, set_by: r.setBy });
  const members = (submissionId: string) => db.t.submissions.get(submissionId)?.members ?? null;
  const grow = (g: Grade) => ({
    tenant_id: g.tenantId,
    class_id: g.classId,
    learner_id: g.learnerId,
    graded_by: g.gradedBy,
    members: members(g.submissionId),
  });
  const crow = (c: InlineComment) => ({
    tenant_id: c.tenantId,
    class_id: c.classId,
    learner_id: c.learnerId,
    made_by: c.by,
    members: members(c.submissionId),
  });
  const names = (s: Submission | undefined, x: { tenantId: string; classId: string; learnerId: string }) =>
    !!s && s.tenantId === x.tenantId && s.classId === x.classId && s.learnerId === x.learnerId;
  return {
    setRubric(r) {
      const was = db.t.rubrics.get(r.assignmentId);
      if (was) {
        if (pr.update === undefined || !rowAllowed(pr.select, rrow(was), f) || !rowAllowed(pr.update, rrow(was), f))
          return refused('this rubric');
        if (!rowAllowed(pr.updateCheck ?? pr.update, rrow(r), f)) return refused('this rubric');
      } else if (!rowAllowed(pr.insert, rrow(r), f)) return refused('this rubric');
      if (db.t.grades.some(g => g.assignmentId === r.assignmentId))
        return Promise.reject(new Error('a rubric that graded work stays as it is'));
      db.t.rubrics.set(r.assignmentId, r);
      return Promise.resolve();
    },
    rubric(assignmentId) {
      const r = db.t.rubrics.get(assignmentId);
      return Promise.resolve(r && rowAllowed(pr.select, rrow(r), f) ? r : null);
    },
    grade(g) {
      if (!rowAllowed(pg.insert, grow(g), f)) return refused('this grade');
      const s = db.t.submissions.get(g.submissionId);
      if (!names(s, g) || s?.assignmentId !== g.assignmentId || s.status !== 'submitted' || s.version !== g.version)
        return refused('a grade of this submission');
      if (db.t.grades.some(x => x.id === g.id)) return Promise.reject(new Error(`grade ${g.id} exists`));
      // the trigger copies the group's members from the submission
      db.t.grades.push({ ...g, members: s.members ?? null });
      return Promise.resolve();
    },
    grades(submissionId) {
      return Promise.resolve(
        db.t.grades
          .filter(g => g.submissionId === submissionId && rowAllowed(pg.select, grow(g), f))
          .sort((a, b) => b.gradedAt - a.gradedAt || (a.id < b.id ? 1 : -1)),
      );
    },
    latestGrades(assignmentId) {
      const latest = new Map<string, Grade>();
      for (const g of db.t.grades) {
        if (g.assignmentId !== assignmentId || !rowAllowed(pg.select, grow(g), f)) continue;
        const was = latest.get(g.submissionId);
        if (!was || g.gradedAt > was.gradedAt || (g.gradedAt === was.gradedAt && g.id > was.id)) latest.set(g.submissionId, g);
      }
      return Promise.resolve([...latest.values()].sort((a, b) => (a.learnerId < b.learnerId ? -1 : 1)));
    },
    comment(c) {
      if (!rowAllowed(pc.insert, crow(c), f)) return refused('this comment');
      const s = db.t.submissions.get(c.submissionId);
      if (!names(s, c) || c.version < 1 || c.version > (s?.version ?? 0)) return refused('a comment on this submission');
      if (db.t.comments.some(x => x.id === c.id)) return Promise.reject(new Error(`comment ${c.id} exists`));
      db.t.comments.push(c);
      return Promise.resolve();
    },
    comments(submissionId) {
      return Promise.resolve(
        db.t.comments
          .filter(c => c.submissionId === submissionId && rowAllowed(pc.select, crow(c), f))
          .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)),
      );
    },
  };
}
