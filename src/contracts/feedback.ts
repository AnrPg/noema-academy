/**
 * Feedback on submissions (plan A1-ASG, part 3, docs/adr/037), context C7: an assignment's rubric, the grades a teacher
 * gives with it, and comments anchored in a submission. Shared by the operations' schemas, the FeedbackStore port and
 * its adapters, and the assignments feature.
 *
 *  · A rubric is a list of criteria, each with levels worth points. A grade picks one level per criterion; its points,
 *    the most it could have had, the late penalty and the final points are always worked out again from the rubric and
 *    the choices, never typed in.
 *  · A grade may be given again: the newest counts, the older ones stay on record.
 *  · A comment is anchored to a stretch of the submission's text, a region of a photo or a page, or a moment of a
 *    recording.
 */

export const GRADE_ID_PATTERN = '^gr_[A-Za-z0-9_-]{6,64}$';
export const COMMENT_ID_PATTERN = '^cm_[A-Za-z0-9_-]{6,64}$';
/** a criterion's or a level's own id, chosen by the teacher */
export const RUBRIC_KEY_PATTERN = '^[A-Za-z0-9_-]{1,40}$';
export const MAX_CRITERIA = 30;
export const MIN_LEVELS = 2;
export const MAX_LEVELS = 10;
export const MAX_LEVEL_POINTS = 1000;
export const MAX_RUBRIC_TEXT = 200;
export const MAX_LEVEL_TEXT = 1000;
export const MAX_GRADE_COMMENT = 10_000;
export const MAX_COMMENT = 5_000;
/** most comments on one submission */
export const MAX_COMMENTS = 500;

export interface RubricLevel {
  readonly id: string;
  readonly label: string;
  /** points, in steps of a half */
  readonly points: number;
  readonly description: string;
}

export interface RubricCriterion {
  readonly id: string;
  readonly title: string;
  readonly levels: readonly RubricLevel[];
}

export interface Rubric {
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly criteria: readonly RubricCriterion[];
  readonly setBy: string;
  readonly setAt: number;
}

/** The level a grade picks for a criterion, with a comment on it. */
export interface Choice {
  readonly criterion: string;
  readonly level: string;
  readonly comment: string;
}

export interface Grade {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly submissionId: string;
  readonly learnerId: string;
  readonly choices: readonly Choice[];
  readonly comment: string;
  /** the points of the levels picked, the most the rubric gives, the late penalty in percent, and what is left */
  readonly points: number;
  readonly maxPoints: number;
  readonly penalty: number;
  readonly final: number;
  readonly gradedBy: string;
  readonly gradedAt: number;
  /** the submission's version it grades */
  readonly version: number;
  /** a group's members, as its submission names them (filled by the store; absent for one learner's work) */
  readonly members?: readonly string[] | null;
}

/** Where a comment sits: a stretch of the text, a region of a part (fractions of its width and height), a moment. */
export type Anchor =
  | { readonly kind: 'text'; readonly start: number; readonly end: number }
  | {
      readonly kind: 'region';
      readonly partId: string;
      readonly page: number | null;
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | { readonly kind: 'time'; readonly partId: string; readonly startMs: number; readonly endMs: number | null };
export const ANCHOR_KINDS = ['text', 'region', 'time'] as const;

export interface InlineComment {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly submissionId: string;
  readonly learnerId: string;
  readonly anchor: Anchor;
  readonly body: string;
  readonly by: string;
  readonly at: number;
  /** the submission's version it is on */
  readonly version: number;
}
