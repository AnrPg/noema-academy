/**
 * The gradebook (plan G1-BOOK, docs/adr/045), context C8: shared by the operations' schemas, the GradebookStore port and
 * its adapters, and the gradebook feature.
 *
 *  · A class's gradebook names categories with weights (homework 30, tests 70), the scale its grades are read in, and
 *    the mastery threshold of its learning outcomes (0.75–0.95, 0.85 unless set).
 *  · A grade entry is a learner's score in a category, as a fraction in basis points (0–10 000, never a float), with
 *    what the teacher wrote (17/20, B+), from an assignment's grade or typed in, tagged with the outcomes it shows.
 *    Entries are never changed: a correction is a new entry that replaces an earlier one.
 *  · The final grade is always worked out from the entries (category means, weighted), never stored by itself.
 *  · Locking a period: entries dated before it are corrected or added only with a reason, which the audit keeps.
 *  · Scales are plugins (docs/adr/020): the built-in ones (0–20, 0–10, percent, A–F, ECTS) and a tenant's own (bands of
 *    labels, or numbers from a minimum to a maximum).
 */

export const ENTRY_ID_PATTERN = '^ge_[A-Za-z0-9_-]{6,64}$';
export const SCALE_ID_PATTERN = '^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$';
export const CATEGORY_KEY_PATTERN = '^[a-z0-9_-]{1,40}$';
export const OUTCOME_KEY_PATTERN = '^[A-Za-z0-9_.:-]{1,80}$';
/** a whole fraction: 10 000 basis points */
export const FULL = 10_000;
export const MAX_CATEGORIES = 20;
export const MAX_OUTCOMES = 20;
export const MAX_BANDS = 20;
export const MAX_RAW = 40;
export const MAX_REASON = 500;
export const MAX_NAME = 80;
export const DEFAULT_MASTERY = 8_500;
export const MIN_MASTERY = 7_500;
export const MAX_MASTERY = 9_500;

export interface Category {
  readonly key: string;
  readonly name: string;
  /** a whole number; weights are relative (30 and 70 are 30 % and 70 %) */
  readonly weight: number;
}

export interface Gradebook {
  readonly tenantId: string;
  readonly classId: string;
  readonly categories: readonly Category[];
  readonly scale: string;
  /** basis points */
  readonly mastery: number;
  /** entries dated before it are locked (null: none) */
  readonly lockedUntil: number | null;
  readonly setBy: string;
  readonly setAt: number;
}

/** A band of a scale: its label, from `min` basis points up to the next band's. */
export interface Band {
  readonly label: string;
  readonly min: number;
}

/** A scale: labels by bands, or numbers from `min` to `max` (in steps of `step` hundredths), passing at `pass`. */
export type ScaleDef =
  | { readonly kind: 'bands'; readonly bands: readonly Band[]; readonly pass: string }
  | { readonly kind: 'numeric'; readonly min: number; readonly max: number; readonly pass: number; readonly decimals: number };

export interface Scale {
  readonly id: string;
  /** null: a built-in scale */
  readonly tenantId: string | null;
  readonly name: string;
  readonly def: ScaleDef;
  readonly createdBy: string;
  readonly createdAt: number;
}

export interface GradeEntry {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  readonly category: string;
  /** basis points, 0–10 000 */
  readonly score: number;
  /** what the teacher wrote, in the class's scale */
  readonly raw: string;
  readonly outcomes: readonly string[];
  /** the assignment it came from (null: typed in) */
  readonly assignmentId: string | null;
  /** when the work was done (epoch ms): the period it belongs to */
  readonly takenAt: number;
  /** the entry it corrects (null: a new one) */
  readonly replaces: string | null;
  readonly reason: string;
  readonly recordedBy: string;
  readonly recordedAt: number;
}
