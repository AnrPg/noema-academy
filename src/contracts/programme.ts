/**
 * The school's learning aggregates (plan LX-INST, docs/adr/096), shared by the operation's schemas
 * (catalog/programme.ts), the ProgrammeLearningStore and ProgrammeWork ports and their adapters, and the analytics feature.
 *
 *  · What a school's managers and the heads of its units see: per learning outcome (PD2-PLAN, lo_…), how many classes of a
 *    unit teach it (a step of their syllabus, D1-SYL; a published lesson plan, PD2-PLAN), set work on it (a published
 *    assignment, A1-ASG) and examine it (an exam's blueprint, S1-ASM), and where the unit's learners stand on it: the
 *    person-approved diagnoses of final exams (LX-EXAM) and the answers learners share under their share contracts
 *    (E1-SHARE, as the class picture reads them), mapped to outcomes by the school's outcome maps; with its progress week
 *    by week over the term and the gaps it shows.
 *  · A read model the worker works out (059_programme_learning.sql): counts only, never a learner's id. Results are kept
 *    per unit above the classes (the school, its sections, departments and other units), never per class or per
 *    teacher, so no teacher is ranked or compared by their learners' results.
 *  · Every result cell needs K learners (5) and evidence from classes no single teacher teaches all of; a cell that would
 *    let a reader work out a smaller group by subtracting it from another (a unit minus the units below it, two units
 *    sharing a few learners) is held back too (`differencing`). The trend follows one fixed group of learners (those with
 *    evidence at the end of the window) week by week, so two weeks never differ by who is counted.
 *  · Rules with fixed thresholds, no model and no AI: nothing here is a conclusion about a person.
 */

/** the fewest learners a result cell is counted over before it is shown (the owner's rule for every aggregate) */
export const PROGRAMME_K = 5;

/**
 * The views: the goal coverage table (A, the owner's choice and the default), the heat map of units × outcomes and the
 * trend over the term; and the owner's B and C of "School-wide learning" (phase-4 review round 1, S3-04): the
 * misconceptions that persist across the unit's classes (from LX-EXAM's approved diagnoses, the distractors chosen) and
 * the pedagogy policies in force over the window with the change of the unit's mastery while each was (ADR 064's policy
 * runtime). The screen's three tabs (C) are coverage, misconceptions and policies.
 */
export const PROGRAMME_VIEWS = ['coverage', 'heatmap', 'trend', 'misconceptions', 'policies'] as const;
export type ProgrammeView = (typeof PROGRAMME_VIEWS)[number];

/** Where a learner stands on an outcome (as LX-EXAM's diagnosis says it; no evidence is not counted). */
export const PROGRAMME_STATES = ['mastered', 'developing', 'not_yet'] as const;
export type ProgrammeState = (typeof PROGRAMME_STATES)[number];

/** Why a result cell is held back. */
export const HIDDEN_REASONS = ['few_learners', 'one_teacher', 'differencing'] as const;
export type HiddenReason = (typeof HIDDEN_REASONS)[number];

/** What an outcome lacks in a unit (fixed thresholds; a suggestion for a person to look at). */
export const GAP_KINDS = ['not_taught', 'not_assessed', 'no_evidence', 'low_mastery'] as const;
export type GapKind = (typeof GAP_KINDS)[number];

/** Why a call is refused (input.constraint, params.rule): each has its words in i18n/inst-programme (inst.programme.problem.<rule>). */
export const PROGRAMME_RULES = ['outcome_unknown', 'framework_unknown', 'class_unit', 'cursor_unknown'] as const;
export type ProgrammeRule = (typeof PROGRAMME_RULES)[number];

export const PROGRAMME_LIMITS = Object.freeze({
  /** the most outcomes one run works out (by framework, code, made, id); the run says when it is cut */
  maxOutcomes: 2000,
  /** the most shared answers one run reads (the newest are kept) */
  maxAnswers: 200_000,
  /** the most approved diagnoses one run reads (the newest are kept) */
  maxDiagnoses: 50_000,
  /** the longest window, in weeks (a term of 400 days has 58) */
  maxWeeks: 60,
  /** the window without a term in the school's calendar: the last so many weeks */
  defaultWeeks: 16,
  /** the most rows one run keeps (coverage and result cells); beyond, the trend of single outcomes is left out first */
  maxCells: 300_000,
  /** a run is worked out again once a day … */
  refreshEveryMs: 24 * 3_600_000,
  /** … or when a refresh is asked for, but never twice within an hour */
  minGapMs: 3_600_000,
  /** one pass of the worker takes batches of tenants for at most this long (it runs every 15 minutes; S1-03) */
  passMs: 10 * 60_000,
  /** a run older than this is shown as stale */
  staleMs: 72 * 3_600_000,
  /** a page of outcomes */
  pageDefault: 50,
  pageMax: 200,
  /** practice decides a state only over this many items mapped to the outcome, or more */
  practiceMinItems: 2,
  /** a learner's last answers on an outcome's items: mastered from this share right, developing from the next (basis points), as LX-EXAM */
  masteredBp: 8000,
  developingBp: 5000,
  /** an outcome is a gap of `low_mastery` in a unit when fewer than this share of its learners master it (basis points) */
  lowMasteryBp: 5000,
});

/** A run: the window the worker read and what it found. One per tenant, replaced at every refresh. */
export interface ProgrammeRun {
  readonly tenantId: string;
  /** the window, LocalDays of the tenant (both included) */
  readonly from: string;
  readonly to: string;
  /** weeks of the window (the last may be short) */
  readonly weeks: number;
  readonly timeZone: string;
  /** whether the window is a term of the school's calendar */
  readonly term: boolean;
  readonly units: number;
  readonly outcomes: number;
  /** result cells shown and held back (at the end of the window) */
  readonly shown: number;
  readonly hidden: number;
  /** something was left out by a limit (outcomes, answers, diagnoses, rows) */
  readonly cut: boolean;
  readonly computedAt: number;
  /** a refresh asked for since (null: none) */
  readonly requestedAt: number | null;
}

/** How many classes of a unit cover an outcome, each way. A class unit's row says 0 or 1 (its own class). */
export interface CoverageRow {
  readonly tenantId: string;
  readonly unitId: string;
  readonly outcomeId: string;
  /** active classes of the unit (and every unit below it) */
  readonly classes: number;
  /** classes with a step of their syllabus in an item's subject mapped to the outcome */
  readonly syllabus: number;
  /** classes with a published lesson plan serving the outcome */
  readonly planned: number;
  /** classes that teach it one way or the other: their syllabus or a lesson plan */
  readonly taught: number;
  /** classes with a published assignment on an item mapped to the outcome */
  readonly assigned: number;
  /** classes with an exam (theirs or their unit's) whose blueprint names the outcome */
  readonly examined: number;
}

/**
 * A result cell: a unit above the classes, an outcome ('' for every outcome together) and a week of the window (1 … weeks;
 * the last week is the state at the end of the window). Counts of the cohort — the learners with evidence at the end of
 * the window — and, for '' (every outcome), of pairs of a learner and an outcome. A held-back cell keeps its reason only.
 */
export interface ResultCell {
  readonly tenantId: string;
  readonly unitId: string;
  /** '': every outcome together */
  readonly outcomeId: string;
  readonly week: number;
  /** learners of the cohort */
  readonly n: number;
  /** what is counted: n for an outcome; pairs (learner × outcome) for '' */
  readonly counted: number;
  readonly mastered: number;
  readonly developing: number;
  readonly notYet: number;
  /** not yet any evidence that week */
  readonly none: number;
  /** at the end of the window, how many states came from an exam, how many from practice */
  readonly exams: number;
  readonly practice: number;
  readonly hidden: HiddenReason | null;
}

/**
 * A misconception of a unit above the classes (phase-4 review S3-04): a code a staff member tagged distractors with
 * (LX-EXAM), over the learners of the unit's classes with a person-approved diagnosis in the window. `seen`: learners
 * whose diagnoses showed it at some exam of the window; `still`: those whose latest diagnosis still shows it (after the
 * teaching in between); `classes` of `ofClasses` (the unit's classes with a diagnosis) where it was seen. Held back like a
 * result cell: fewer than K learners seen, only one teacher's classes, or a difference with another unit's row.
 */
export interface MisconceptionRow {
  readonly tenantId: string;
  readonly unitId: string;
  readonly code: string;
  readonly classes: number;
  readonly ofClasses: number;
  /** learners of the unit with an approved diagnosis in the window */
  readonly counted: number;
  readonly seen: number;
  readonly still: number;
  readonly hidden: HiddenReason | null;
}

/** the most misconception rows one run keeps per unit (the most widely seen first) */
export const MISCONCEPTIONS_PER_UNIT = 50;

/** The ids the API and the UI use for the report area of S1-REP (its tab and how it asks for a refresh). */
export const PROGRAMME_REPORT = Object.freeze({
  id: 'programme_learning',
  operation: 'report.get_programme_learning',
  views: PROGRAMME_VIEWS,
  defaultView: 'coverage',
});

/* ── what the worker reads (ProgrammeWork) ─────────────────────────────────────────────────────────────────────────── */

export interface ProgrammeUnit {
  readonly id: string;
  readonly parentId: string | null;
  readonly kind: 'school' | 'section' | 'department' | 'other' | 'class';
  readonly classId: string | null;
}

/** The structure the aggregates are worked out over: a tenant's units, classes, outcomes and what covers them. */
export interface ProgrammeSources {
  readonly tenantId: string;
  /** the tenant's time zone (org settings; UTC when none) */
  readonly timeZone: string;
  /** the active units */
  readonly units: readonly ProgrammeUnit[];
  /** who teaches each class: its maker, the teachers enrolled in it, its co-teachers */
  readonly teachers: readonly { readonly classId: string; readonly personId: string }[];
  /** the outcomes, by framework, code, made and id (at most maxOutcomes + 1: one more says the list is cut) */
  readonly outcomes: readonly { readonly id: string }[];
  /** outcome maps of kind item */
  readonly maps: readonly { readonly outcomeId: string; readonly subject: string; readonly item: string }[];
  /** published lesson plans of a class */
  readonly plans: readonly { readonly classId: string; readonly outcomes: readonly string[] }[];
  /** published assignments from a pack: its subject, the items chosen (whole: the whole pack) */
  readonly assignments: readonly {
    readonly classId: string;
    readonly subject: string;
    readonly items: readonly string[];
    readonly whole: boolean;
  }[];
  /** exams not cancelled, of a class or of a unit, with the outcomes of their blueprint */
  readonly exams: readonly { readonly classId: string | null; readonly unitId: string | null; readonly outcomes: readonly string[] }[];
  /** the steps of the classes' syllabi */
  readonly syllabus: readonly { readonly classId: string; readonly stepId: string }[];
  /** exercises the content-quality analysis voided (docs/adr/048): of a class, or tenant-wide (classId null) */
  readonly voided: readonly { readonly classId: string | null; readonly subject: string; readonly item: string }[];
  /** the terms of the school's own calendar (the root unit's) */
  readonly terms: readonly { readonly startsOn: string; readonly endsOn: string; readonly status: 'planned' | 'open' | 'closed' }[];
}

/** A raw answer.given a learner shared with a class, on an item an outcome map names. */
export interface ProgrammeAnswer {
  readonly classId: string;
  readonly personId: string;
  readonly subject: string;
  readonly item: string;
  /** when it was given (its stamp), epoch ms */
  readonly at: number;
  readonly ok: boolean;
}

/** A learner's diagnosis at an exam, approved by a person: their state per outcome, at the exam's finalisation. */
export interface ProgrammeDiagnosis {
  readonly classId: string;
  readonly learnerId: string;
  readonly at: number;
  readonly outcomes: readonly { readonly outcomeId: string; readonly state: ProgrammeState | 'no_evidence' }[];
  /** the misconception codes the distractors chosen point to (LX-EXAM), each once */
  readonly misconceptions: readonly string[];
}

export interface ProgrammeEvidence {
  readonly answers: readonly ProgrammeAnswer[];
  readonly diagnoses: readonly ProgrammeDiagnosis[];
  /** older answers or diagnoses were left out (a limit) */
  readonly cut: boolean;
}
