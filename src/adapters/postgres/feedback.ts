/**
 * FeedbackStore over cloud/sql/institutions/015_feedback.sql (plan A1-ASG, part 3), in the tenancy transaction
 * (row-level security and the triggers decide). Statements are parameterised.
 */
import type { Anchor, Choice, Grade, InlineComment, Rubric, RubricCriterion } from '../../contracts/feedback.ts';
import type { FeedbackStore } from '../../ports/feedback.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface RubricRow {
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  criteria: RubricCriterion[];
  set_by: string;
  set_at: number | string;
}
const rubricOf = (r: RubricRow): Rubric => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  criteria: r.criteria,
  setBy: r.set_by,
  setAt: Number(r.set_at),
});

interface GradeRow {
  id: string;
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  submission_id: string;
  learner_id: string;
  choices: Choice[];
  comment: string;
  points: number | string;
  max_points: number | string;
  penalty: number;
  final: number | string;
  graded_by: string;
  graded_at: number | string;
  version: number;
  members?: string[] | null;
}
const gradeOf = (r: GradeRow): Grade => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  submissionId: r.submission_id,
  learnerId: r.learner_id,
  choices: r.choices,
  comment: r.comment,
  points: Number(r.points),
  maxPoints: Number(r.max_points),
  penalty: r.penalty,
  final: Number(r.final),
  gradedBy: r.graded_by,
  gradedAt: Number(r.graded_at),
  version: r.version,
  members: r.members ?? null,
});
const GRADE =
  'id, tenant_id, class_id, assignment_id, submission_id, learner_id, choices, comment, points, max_points, penalty, final, graded_by, graded_at, version';
/** what a read returns: the columns written, and the group's members the trigger copied from the submission */
const GRADE_READ = `${GRADE}, members`;

interface CommentRow {
  id: string;
  tenant_id: string;
  class_id: string;
  submission_id: string;
  learner_id: string;
  anchor: Anchor;
  body: string;
  made_by: string;
  made_at: number | string;
  version: number;
}
const commentOf = (r: CommentRow): InlineComment => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  submissionId: r.submission_id,
  learnerId: r.learner_id,
  anchor: r.anchor,
  body: r.body,
  by: r.made_by,
  at: Number(r.made_at),
  version: r.version,
});

export function pgFeedbackStore(tx: SqlClient): FeedbackStore {
  return {
    async setRubric(r) {
      await tx.query(
        `insert into inst.assignment_rubrics (tenant_id, class_id, assignment_id, criteria, set_by, set_at)
         values ($1, $2, $3, ($4::text)::jsonb, $5, $6)
         on conflict (assignment_id) do update set criteria = excluded.criteria, set_by = excluded.set_by, set_at = excluded.set_at`,
        [r.tenantId, r.classId, r.assignmentId, JSON.stringify(r.criteria), r.setBy, r.setAt],
      );
    },
    async rubric(assignmentId) {
      const rows = await tx.query<RubricRow>(
        'select tenant_id, class_id, assignment_id, criteria, set_by, set_at from inst.assignment_rubrics where assignment_id = $1',
        [assignmentId],
      );
      return rows[0] ? rubricOf(rows[0]) : null;
    },
    async grade(g) {
      await tx.query(
        `insert into inst.submission_grades (${GRADE})
         values ($1, $2, $3, $4, $5, $6, ($7::text)::jsonb, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          g.id,
          g.tenantId,
          g.classId,
          g.assignmentId,
          g.submissionId,
          g.learnerId,
          JSON.stringify(g.choices),
          g.comment,
          g.points,
          g.maxPoints,
          g.penalty,
          g.final,
          g.gradedBy,
          g.gradedAt,
          g.version,
        ],
      );
    },
    async grades(submissionId) {
      const rows = await tx.query<GradeRow>(
        `select ${GRADE_READ} from inst.submission_grades where submission_id = $1 order by graded_at desc, id desc`,
        [submissionId],
      );
      return rows.map(gradeOf);
    },
    async latestGrades(assignmentId) {
      const rows = await tx.query<GradeRow>(
        `select distinct on (submission_id) ${GRADE_READ} from inst.submission_grades where assignment_id = $1
          order by submission_id, graded_at desc, id desc`,
        [assignmentId],
      );
      return rows.map(gradeOf).sort((a, b) => (a.learnerId < b.learnerId ? -1 : 1));
    },
    async comment(c) {
      await tx.query(
        `insert into inst.submission_comments (id, tenant_id, class_id, submission_id, learner_id, anchor, body, made_by, made_at, version)
         values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, $8, $9, $10)`,
        [c.id, c.tenantId, c.classId, c.submissionId, c.learnerId, JSON.stringify(c.anchor), c.body, c.by, c.at, c.version],
      );
    },
    async comments(submissionId) {
      const rows = await tx.query<CommentRow>(
        `select id, tenant_id, class_id, submission_id, learner_id, anchor, body, made_by, made_at, version
           from inst.submission_comments where submission_id = $1 order by made_at, id`,
        [submissionId],
      );
      return rows.map(commentOf);
    },
  };
}
