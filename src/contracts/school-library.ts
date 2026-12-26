/**
 * The institution's library and course copies (plan S1-LIB, docs/adr/078), shared by the operations' schemas
 * (catalog/school-library.ts), the SchoolLibraryStore port and its adapters, and the library feature.
 *
 *  · A library item is material a school shares across its classes: a lesson plan (PD2-PLAN, docs/adr/060), an
 *    assignment with its rubric (phase 2), a Roadmap a class follows, or a whole course — a course template: the plans,
 *    Roadmaps and assignments of a class, each assignment's due time kept as "day n of the term, at hh:mm". It is scoped
 *    to a unit of the school (docs/adr/075) and reaches every class below that unit: a search from a class finds what its
 *    unit and every unit above it share. No item is scoped to nothing but the whole institution (`unitId` null).
 *  · Its content comes in versions. A version is a draft its maker changes until they send it for approval; a person who
 *    may approve in the item's unit (the unit action `library.approve`, held there or above) approves it or returns it
 *    with a note; an approved version is published and replaces the one published before (superseded). Never by its own
 *    maker (four eyes), never by an agent.
 *  · A version is always made from what the school already has (a plan, an assignment, a class's Roadmap or a class's
 *    whole course), never from free text: the content is copied with no learner in it, and nothing an AI wrote unreviewed.
 *  · A course copy puts a class's course (or a course template of the library) into a class for a term of the calendar:
 *    plans and assignments as drafts, Roadmaps attached, every due time moved to the same day of the new term (the next
 *    school day when that one is not). Nothing about learners ever copies: no enrolment, post, submission, grade,
 *    variant, extension, group, review or reteaching lesson.
 */
import type { AssignmentSource, LatePolicy } from './assignments.ts';
import type { RubricCriterion } from './feedback.ts';
import type { PlanPedagogy, PlanPhase } from './planning.ts';

export const LIBRARY_ITEM_ID_PATTERN = '^li_[A-Za-z0-9_-]{6,64}$';
export const COURSE_COPY_ID_PATTERN = '^cc_[A-Za-z0-9_-]{6,64}$';

/** what an item holds: a lesson plan, an assignment, a Roadmap, a whole course (a course template) */
export const LIBRARY_KINDS = ['lesson_plan', 'assignment', 'roadmap', 'course'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/**
 * Where a version stands: a draft (its maker changes it), sent for approval, returned with a note (closed: a new version
 * follows), approved, published (the item's current content) or superseded by a newer published one.
 */
export const VERSION_STATUSES = ['draft', 'submitted', 'returned', 'approved', 'published', 'superseded'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];
/** the statuses of a version still on its way (one at a time per item) */
export const OPEN_VERSION_STATUSES: readonly VersionStatus[] = ['draft', 'submitted', 'approved'];

export const LIBRARY_LIMITS = Object.freeze({
  maxTitle: 120,
  maxSummary: 2000,
  maxNote: 2000,
  maxVersions: 200,
  maxCoursePlans: 200,
  maxCourseAssignments: 200,
  maxCourseRoadmaps: 50,
  maxSearch: 100,
  maxQuery: 120,
});

/** A lesson plan as the library keeps it: its body, never its class, reteaching lesson, review or author. */
export interface PlanBody {
  readonly title: string;
  readonly subject: string | null;
  readonly release: string;
  readonly minutes: number;
  readonly outcomes: readonly string[];
  readonly phases: readonly PlanPhase[];
  readonly pedagogy: PlanPedagogy;
}

/** When an assignment of a course is due: day `day` of the term (0: its first day), at `minute` after local midnight. */
export interface TermDue {
  readonly day: number;
  readonly minute: number;
}

/** An assignment as the library keeps it: never its learners, variants, extensions, groups or submissions. */
export interface AssignmentBody {
  readonly title: string;
  readonly instructions: string;
  readonly source: AssignmentSource;
  readonly latePolicy: LatePolicy;
  readonly points: number | null;
  readonly rubric: readonly RubricCriterion[] | null;
  /** in a course: when it is due in the term; a single assignment of the library: null (its user names the due time) */
  readonly due: TermDue | null;
}

export interface RoadmapRef {
  readonly roadmapId: string;
  readonly title: string;
}

/** A course: the plans, Roadmaps and assignments of a class, its assignments' due times relative to its term. */
export interface CourseBody {
  /** how many days the term it came from had (null: it had no assignment to date) */
  readonly termDays: number | null;
  readonly plans: readonly PlanBody[];
  readonly roadmaps: readonly RoadmapRef[];
  readonly assignments: readonly AssignmentBody[];
}

export type LibraryContent =
  | { readonly kind: 'lesson_plan'; readonly plan: PlanBody }
  | { readonly kind: 'assignment'; readonly assignment: AssignmentBody }
  | { readonly kind: 'roadmap'; readonly roadmap: RoadmapRef }
  | { readonly kind: 'course'; readonly course: CourseBody };

export interface LibraryItem {
  readonly id: string;
  readonly tenantId: string;
  /** the unit it is shared in (and below); null: the whole institution */
  readonly unitId: string | null;
  readonly kind: LibraryKind;
  readonly title: string;
  readonly summary: string | null;
  /** the subject it teaches (a key, as plans name it; null: none) */
  readonly subject: string | null;
  readonly status: 'active' | 'archived';
  /** the version published now (null: none yet) */
  readonly publishedVersion: number | null;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly revision: number;
}

export interface LibraryVersion {
  readonly tenantId: string;
  readonly itemId: string;
  /** the item's unit, kept on the version for its row rules (null: the whole institution) */
  readonly unitId: string | null;
  /** 1, 2, …: one more than the item's last */
  readonly version: number;
  readonly content: LibraryContent;
  /** what changed, in its maker's words */
  readonly note: string | null;
  readonly status: VersionStatus;
  readonly madeBy: string;
  readonly madeAt: number;
  readonly submittedAt: number | null;
  /** who approved or returned it */
  readonly decidedBy: string | null;
  readonly decidedAt: number | null;
  /** the note a returned version carries (and an approval may) */
  readonly decisionNote: string | null;
  readonly publishedBy: string | null;
  readonly publishedAt: number | null;
}

/** Where a course copy comes from: a class (and the term it ran in) or a published course template of the library. */
export type CopySource =
  | { readonly kind: 'class'; readonly classId: string; readonly termId: string | null }
  | { readonly kind: 'library'; readonly itemId: string; readonly version: number };

/** What a course copy made: counted, and the ids it made (ids only: no learner is ever in it). */
export interface CopyMade {
  readonly plans: readonly string[];
  readonly assignments: readonly string[];
  readonly roadmaps: readonly string[];
  readonly rubrics: number;
}

/** A course copied into a class for a term (kept: who copied what, where, when; a copy is not made twice). */
export interface CourseCopy {
  readonly id: string;
  readonly tenantId: string;
  readonly source: CopySource;
  readonly toClassId: string;
  readonly toTermId: string;
  readonly made: CopyMade;
  readonly copiedBy: string;
  readonly copiedAt: number;
}

/** the key that tells one copy's source from another's (a class, or an item's version) */
export const copySourceKey = (s: CopySource): string =>
  s.kind === 'class' ? `class:${s.classId}` : `library:${s.itemId}:${String(s.version)}`;

/**
 * The parts of a course a copy may bring (plan.preview_copy and plan.copy_course_to_term `parts`, the copy's checklist,
 * phase 4's screens): its lesson plans, its Roadmaps, its assignments with their rubrics; all of them when none is named.
 */
export const COPY_PARTS = ['plans', 'roadmaps', 'assignments'] as const;
export type CopyPart = (typeof COPY_PARTS)[number];

/** What a course copy never carries: everything about learners (the answer of plan.preview_copy names them). */
export const NEVER_COPIED = [
  'enrolments',
  'guardians',
  'posts',
  'submissions',
  'grades',
  'feedback',
  'variants',
  'extensions',
  'groups',
  'peer_reviews',
  'reteaching',
  'predictions',
  'class_picture',
] as const;

/** Why a due time moved further than the term's shift: past the term's end, before its start, off a school day. */
export const DUE_ADJUSTMENTS = ['after_term', 'before_term', 'not_school_day'] as const;
export type DueAdjustment = (typeof DUE_ADJUSTMENTS)[number];

/**
 * A refusal by a rule of the library or of a course copy: input.constraint with params.rule. Their words in
 * i18n/inst-library (inst.library.problem.<rule>).
 */
export const LIBRARY_RULES = [
  'erasing',
  'not_staff',
  'unit_unknown',
  'source_unknown',
  'kind_mismatch',
  'source_ai_draft',
  'source_discarded',
  'source_reteach',
  'item_archived',
  'version_open',
  'not_draft',
  'not_submitted',
  'not_approved',
  'not_maker',
  'own_submission',
  'note_required',
  'not_published',
  'use_copy',
  'due_required',
  'due_in_past',
  'term_unknown',
  'not_a_term',
  'too_many',
  'already_copied',
  'same_class',
  'plan_switched_off',
  'person_acts',
] as const;
export type LibraryRule = (typeof LIBRARY_RULES)[number];
