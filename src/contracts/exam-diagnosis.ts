/**
 * Diagnosis after the score is final (plan LX-EXAM, docs/adr/090), contexts C8 with C15: shared by the operations' schemas
 * (catalog/exam-diagnosis.ts), the ExamDiagnosisStore port and its adapters, the narrow port of an exam's final results
 * (src/ports/exam-results.ts) and the feature (src/features/assessment/{application,domain}/postfinal).
 *
 *  · Nothing here runs before an exam's scores are final: the diagnosis reads the finalisation (S1-MARK's ScoreFinalised:
 *    results released by a person) and refuses while there is none. It never changes a mark, a response or a sitting.
 *  · Per learner and per learning outcome (PD2-PLAN, lo_…): what their final responses show — the points of the items
 *    tagged with the outcome and of the rubric criteria linked to it — with the independent performance and the supported
 *    one apart (a response given with help, or a sitting whose accommodation changes what is measured, is supported and
 *    never counts towards the state); misconceptions from the distractors chosen (a staff member tags a choice item's
 *    wrong options with the misconception choosing it shows, and optionally a subtype of the error ontology, ADR 026); and
 *    the rubric criteria at their lowest and highest levels.
 *  · A report in two columns (strengths, next steps) per learner, a view of the class (each outcome's states and the
 *    misconceptions seen, learner by learner) and a view of one outcome across the class, with suggestions of next work
 *    for the teacher (items mapped to the outcome, lesson plans of the school's library).
 *  · A learner (and their guardians) see their report only once a person approved it; the suggestions stay the staff's.
 *    Once approved, the learner's own read carries the events their learning log takes (tutor.exercise_graded, as graded
 *    work does, docs/adr/041) when their share contract lets them through.
 */
import type { ItemKind } from './exams.ts';

export const MISCONCEPTION_PATTERN = '^[a-z0-9][a-z0-9_.-]{0,39}$';

/** where a learner stands on an outcome, from their independent evidence only */
export const DIAGNOSIS_STATES = ['mastered', 'developing', 'not_yet', 'no_evidence'] as const;
export type DiagnosisState = (typeof DIAGNOSIS_STATES)[number];

/** how strongly the distractors chosen point to a misconception (one, two, three or more isomorph families) */
export const SUPPORT_LEVELS = ['weak', 'moderate', 'strong'] as const;
export type SupportLevel = (typeof SUPPORT_LEVELS)[number];

/** the next step an outcome asks for (null: none, it is mastered) */
export const NEXT_STEP_KINDS = ['replace_misconception', 'teach_again', 'practise', 'check_again'] as const;
export type NextStepKind = (typeof NEXT_STEP_KINDS)[number];

/** a draft (the staff's alone) or approved by a person (the learner and their guardians read it) */
export const DIAGNOSIS_STATUSES = ['draft', 'approved'] as const;
export type DiagnosisStatus = (typeof DIAGNOSIS_STATUSES)[number];

/** the report's views: one learner in two columns (A), the class (B), one outcome across the class (C) */
export const DIAGNOSIS_VIEWS = ['learner', 'class', 'outcome'] as const;
export type DiagnosisView = (typeof DIAGNOSIS_VIEWS)[number];

/** what next work may be suggested to the teacher: an item mapped to the outcome, a lesson plan of the library */
export const SUGGESTION_KINDS = ['practice_item', 'library_plan'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

export const DIAGNOSIS_LIMITS = Object.freeze({
  maxDistractors: 500,
  maxCriterionLinks: 100,
  maxNote: 2000,
  maxApprove: 500,
  /** suggestions per outcome */
  maxSuggestions: 5,
  /** the library items searched for lesson plans */
  maxLibrary: 100,
  /** the share of the points from which an outcome is mastered, and developing */
  mastered: 0.8,
  developing: 0.5,
  /** a criterion at or below this share of its points is a next step; at its top level a strength */
  criterionLow: 0.5,
});

/* ── what a staff member sets: the diagnosis map of an exam ────────────────────────────────────────────────────────── */

/** A wrong option of a choice item, tagged with the misconception choosing it shows. */
export interface DistractorTag {
  readonly itemId: string;
  readonly version: number;
  /** the option, as a 0-based index into the version's options (their order in the bank, not a variant's) */
  readonly option: number;
  /** a short code of the misconception (the same code on two items: the same wrong model) */
  readonly misconception: string;
  /** a failure subtype of the error ontology (ADR 026), when one fits */
  readonly subtype: string | null;
}

/** A criterion of the exam's rubric (sheet exam), linked to the outcomes it shows. */
export interface CriterionLink {
  readonly criterion: string;
  readonly outcomes: readonly string[];
}

/** What reads an exam's results as a diagnosis: the misconceptions of its distractors, the outcomes of its criteria. */
export interface DiagnosisMap {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly distractors: readonly DistractorTag[];
  readonly criteria: readonly CriterionLink[];
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/* ── what the narrow port gives: an exam's final results ───────────────────────────────────────────────────────────── */

/** When an exam's scores became final (S1-MARK's ScoreFinalised: released by a person); a regrade finalises again. */
export interface Finalisation {
  readonly finalisedAt: number;
  readonly finalisedBy: string;
  /** 1, 2, …: grows each time the scores are finalised again (after an appeal or a regrade) */
  readonly round: number;
}

/** A learner's final response to an item of their variant. */
export interface FinalItemResponse {
  /** 1… in the variant */
  readonly position: number;
  readonly itemId: string;
  readonly version: number;
  readonly kind: ItemKind;
  /** the outcomes it shows: the cell it fills first, then the version's others */
  readonly outcomes: readonly string[];
  readonly level: string;
  readonly family: string | null;
  /** the final points given (null: no final mark for it) */
  readonly points: number | null;
  readonly maxPoints: number;
  /** a choice item: the option chosen, as an index into the version's options (null: none, or not a choice) */
  readonly choice: number | null;
  /** given with help (a marker recorded it so): it shows supported performance, never independent */
  readonly supported: boolean;
}

/** A learner's final level of a criterion of the exam's rubric (an oral or practical exam's sheet). */
export interface FinalCriterionMark {
  readonly criterion: string;
  readonly title: string;
  readonly level: string;
  readonly levelLabel: string;
  readonly points: number;
  readonly maxPoints: number;
}

/** A learner's final results at an exam. */
export interface FinalSitting {
  readonly learnerId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  /** false: an applied accommodation changes what is measured (S1-ASM): every response of it is supported */
  readonly comparable: boolean;
  readonly items: readonly FinalItemResponse[];
  readonly criteria: readonly FinalCriterionMark[];
}

/* ── the diagnosis ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Points on an outcome: earned of possible, over so many items and criteria. */
export interface OutcomeResult {
  readonly points: number;
  readonly max: number;
  readonly pieces: number;
}

/** A misconception the distractors chosen point to. */
export interface MisconceptionFinding {
  readonly misconception: string;
  readonly subtype: string | null;
  /** the isomorph families (items of different families) whose tagged distractor was chosen */
  readonly families: number;
  readonly support: SupportLevel;
  /** the items, by position in the learner's variant */
  readonly positions: readonly number[];
}

export interface OutcomeDiagnosis {
  readonly outcomeId: string;
  /** what they did on their own (null: nothing independent) */
  readonly independent: OutcomeResult | null;
  /** what they did with help (null: nothing supported) — shown apart, never counted towards the state */
  readonly supported: OutcomeResult | null;
  readonly state: DiagnosisState;
  readonly misconceptions: readonly MisconceptionFinding[];
  readonly nextStep: NextStepKind | null;
}

export interface CriterionDiagnosis {
  readonly criterion: string;
  readonly title: string;
  readonly level: string;
  readonly levelLabel: string;
  readonly points: number;
  readonly maxPoints: number;
  readonly outcomes: readonly string[];
  readonly supported: boolean;
  /** at the rubric's top level */
  readonly strength: boolean;
  /** at or below the low share of its points */
  readonly nextStep: boolean;
}

/** A learner's diagnosis at an exam: a draft until a person approves it. */
export interface LearnerDiagnosis {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly learnerId: string;
  /** the finalisation it was made from */
  readonly finalisedAt: number;
  readonly round: number;
  readonly comparable: boolean;
  readonly outcomes: readonly OutcomeDiagnosis[];
  readonly criteria: readonly CriterionDiagnosis[];
  readonly status: DiagnosisStatus;
  /** the approving person's words for the learner */
  readonly note: string | null;
  readonly computedBy: string;
  readonly computedAt: number;
  readonly approvedBy: string | null;
  readonly approvedAt: number | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** A suggestion of next work for an outcome, to the teacher only. */
export type Suggestion =
  | { readonly kind: 'practice_item'; readonly outcomeId: string; readonly subject: string; readonly item: string }
  | { readonly kind: 'library_plan'; readonly outcomeId: string; readonly libraryItemId: string; readonly title: string };

/**
 * Why a diagnosis call is refused (input.constraint, params.rule): each has its words in i18n/inst-diagnosis
 * (inst.diagnosis.problem.<rule>).
 */
export const DIAGNOSIS_RULES = [
  'not_final',
  'map_invalid',
  'item_unknown',
  'option_unknown',
  'subtype_unknown',
  'criterion_unknown',
  'outcome_unknown',
  'not_a_learner',
  'not_diagnosed',
  'finalisation_moved',
  'view_invalid',
  'erasing',
] as const;
export type DiagnosisRule = (typeof DIAGNOSIS_RULES)[number];
