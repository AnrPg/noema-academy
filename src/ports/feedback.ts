/**
 * FeedbackStore (plan A1-ASG, part 3, docs/adr/037): an assignment's rubric, the grades of its submissions and the
 * comments in them. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level
 * security (generated from src/contracts/authz.ts) decides what that person reads and writes: a class's teachers and
 * the tenant's managers set the rubric, grade and comment; a learner reads their own, and the rubric of what was
 * published to them.
 */
import type { Grade, InlineComment, Rubric } from '../contracts/feedback.ts';

export interface FeedbackStore {
  /** Set (or replace) an assignment's rubric; refused once a submission of it was graded. */
  setRubric(r: Rubric): Promise<void>;
  rubric(assignmentId: string): Promise<Rubric | null>;
  /** Record a grade (a new one; the newest counts). */
  grade(g: Grade): Promise<void>;
  /** The grades of a submission, the newest first. */
  grades(submissionId: string): Promise<readonly Grade[]>;
  /** The newest grade of each submission of an assignment the person may see. */
  latestGrades(assignmentId: string): Promise<readonly Grade[]>;
  comment(c: InlineComment): Promise<void>;
  /** The comments of a submission, in the order they were made. */
  comments(submissionId: string): Promise<readonly InlineComment[]>;
}
