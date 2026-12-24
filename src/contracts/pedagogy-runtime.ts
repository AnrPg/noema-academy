/**
 * Pedagogy at run time with the teacher, and teacher predictions (plan LX-PED, contexts C17, C5, C16; docs/adr/027,
 * docs/adr/064). Shared by the operations' schemas, the PedagogyPolicyStore and PredictionStore ports and their adapters,
 * and the planning feature's domain (src/features/planning/domain/policy).
 *
 *  · A binding says what a term of the pedagogy catalogue makes the app do: rule codes, a priority (lower first) and its
 *    coverage. A tenant starts from the catalogue's bindings (the policy «noema self-study», LX-PED0) and changes them in a
 *    draft; publishing freezes the draft as `<name>@<version>`, which `pedagogy.policy_version` names.
 *  · Seven levels decide a conflict, the first wins (learning experience §6.3): law, safety and privacy › the learner's
 *    accommodations › the teacher's locked choices › the assessment's rules › the teacher's restricted limits › the policy
 *    with the learner model › the learner's preference inside those limits. The automatic selector never changes a
 *    teacher's choice silently: a suggestion that would is rejected, and every rejection carries a reason code.
 *  · Myths (the catalogue's `myth` axis) are never bound and never chosen.
 *  · A teacher's prediction for a class ("how many will get it?") is theirs alone; after the lesson it is compared with
 *    what the class's shared answers show (docs/adr/047), never shown to anyone else.
 */

/** The seven levels, first wins (rank = index + 1). */
export const PRIORITY_LEVELS = ['law', 'accommodation', 'locked', 'assessment', 'restricted', 'policy', 'learner_preference'] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];
/** 1 (law) … 7 (the learner's preference) */
export const levelRank = (l: PriorityLevel): number => PRIORITY_LEVELS.indexOf(l) + 1;

/** The levels a constraint of a plan comes from (the others are the plan's own choices, the policy and the learner). */
export const CONSTRAINT_LEVELS = ['law', 'accommodation', 'assessment'] as const;
export type ConstraintLevel = (typeof CONSTRAINT_LEVELS)[number];

/**
 * What a binding does (learning experience §6.5): executable (the app follows it), constraint (it limits what the app
 * does), rationale (it explains a choice, nothing more), counterexample (the app shows what it is not), pending (not yet
 * built, with the reason).
 */
export const RUNTIME_COVERAGE = ['executable', 'constraint', 'rationale', 'counterexample', 'pending'] as const;
export type RuntimeCoverage = (typeof RUNTIME_COVERAGE)[number];
/** A term's standing in a policy: its binding's coverage, `label` (no binding: only a design label) or `myth` (never). */
export const TERM_STANDINGS = [...RUNTIME_COVERAGE, 'label', 'myth'] as const;
export type TermStanding = (typeof TERM_STANDINGS)[number];
/** the coverages whose rules the app follows */
export const ACTING_COVERAGE: readonly RuntimeCoverage[] = ['executable', 'constraint'];

/** Every reason a choice, a move or a constraint is rejected (shown in the explanation; i18n inst.pedagogy.reason.*). */
export const REASON_CODES = [
  // never: the catalogue marks it as a myth (learning styles, multiple intelligences …)
  'myth',
  // the catalogue has no such term
  'unknown_term',
  // the term is not on the axis it was chosen for
  'wrong_axis',
  // a higher level forbids it
  'law',
  'accommodation',
  'assessment',
  // the teacher locked this axis to other terms
  'teacher_locked',
  // the teacher chose other terms on this axis
  'teacher_choice',
  // outside the terms the teacher allowed on this axis
  'outside_restricted',
  // two moves that exclude each other: the one with the higher priority stays
  'lower_priority',
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** Rules no binding may carry and no plan may run (law, safety, privacy: AI Act art. 5(1)(f), no proctoring, no ranking). */
export const FORBIDDEN_RULES: readonly string[] = Object.freeze([
  'infer_emotion',
  'biometric_signals',
  'camera_or_voice_mood',
  'proctoring',
  'public_ranking',
]);

/** Moves that exclude each other in one plan (the higher priority stays). */
export const EXCLUSIVE_RULES: readonly (readonly [string, string])[] = Object.freeze([
  ['questions_before_explanations', 'explanation_first'],
  ['finish_a_concept_before_the_next', 'survey_before_depth'],
  ['question_before_reveal', 'explanation_first'],
]);

export const RULE_CODE_PATTERN = '^[a-z][a-z0-9_]{0,79}$';
/** a policy's name: lower-case words joined by hyphens */
export const POLICY_NAME_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
/** name@semver: pedagogy.policy_version */
export const POLICY_ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$';
/** the platform's default policy (LX-PED0); a tenant cannot publish under its name */
export const SELF_STUDY_POLICY_ID = 'noema-self-study@1.0.0';
export const SELF_STUDY_POLICY_NAME = 'noema-self-study';
/**
 * what a preview or a list names the catalogue's own bindings by: the release's bindings with the priorities of
 * «noema self-study». Not `noema-self-study@1.0.0`: that id names the self-study session's whole policy (with its
 * constraint bindings — wellbeing, gradual introduction, quality — that bind no catalogue term), and one id means one
 * thing (review S2-15).
 */
export const CATALOGUE_DEFAULTS = 'catalogue-defaults';
export const MAX_RULES = 20;
export const MAX_PRIORITY = 999;
export const MAX_PENDING_REASON = 300;
/** the most bindings a tenant's draft or a published policy holds */
export const MAX_BINDINGS = 500;

export interface PedagogyBinding {
  readonly term: string;
  readonly rules: readonly string[];
  /** lower first when two moves disagree */
  readonly priority: number;
  readonly coverage: RuntimeCoverage;
  /** why it is pending (present exactly when coverage is pending) */
  readonly pendingReason?: string;
}

/** A tenant's draft binding, as stored. */
export interface SavedBinding extends PedagogyBinding {
  readonly tenantId: string;
  readonly savedBy: string;
  readonly savedAt: number;
  /** 1 on the first save; each save moves it on by one */
  readonly revision: number;
}

export interface CoverageCounts {
  readonly executable: number;
  readonly constraint: number;
  readonly rationale: number;
  readonly counterexample: number;
  readonly pending: number;
}

/** A published policy: never changed. */
export interface PublishedPolicy {
  readonly tenantId: string;
  /** name@version */
  readonly id: string;
  readonly name: string;
  readonly version: string;
  /** the catalogue release its terms were checked against */
  readonly release: string;
  readonly bindings: readonly PedagogyBinding[];
  readonly coverage: CoverageCounts;
  /** no binding left pending: only then may it say its coverage is complete */
  readonly complete: boolean;
  readonly publishedBy: string;
  readonly publishedAt: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// Teacher predictions (Ξ24)

export const PREDICTION_ID_PATTERN = '^pr_[A-Za-z0-9_-]{6,64}$';
/** an opaque reference to a lesson plan or an assignment (the planning feature's ids; never read here) */
export const LESSON_REF_PATTERN = '^[A-Za-z0-9_.:-]{1,120}$';
/**
 * the most predictions one call records: a lesson's set of questions, each predicted (the owner's phase 3 choice: "one
 * question, then the answer", with 3 or 5 questions a lesson)
 */
export const MAX_PREDICTION_SET = 5;
/**
 * How long before it is recorded a prediction's lesson may have begun (clocks differ a little): a prediction is made before
 * the lesson, never after it with the lesson's start as its `from` (phase-3 review S1-17)
 */
export const PREDICTION_SLACK_MS = 5 * 60_000;
/** how far ahead a prediction's lesson may lie (a year): a prediction for 2099 would wait for ever (phase-3 review S2-R2-16) */
export const PREDICTION_AHEAD_MAX_MS = 366 * 24 * 3_600_000;
/**
 * A prediction's window, [from, to): the answers of the lesson and the days after it (homework), never weeks of later
 * practice, so a comparison read the day after and a month after is the same, and final once `to` has passed (phase-3
 * review S2-R2-01). A week unless the call names its end; at most 30 days.
 */
export const PREDICTION_WINDOW_MS = 7 * 24 * 3_600_000;
export const PREDICTION_WINDOW_MAX_MS = 30 * 24 * 3_600_000;
/** the most predictions a list returns */
export const MAX_PREDICTIONS_LISTED = 100;
/** the most predictions one teacher keeps for a class before the oldest are not listed */
export const MAX_PREDICTION_CONCEPTS = 30;

export interface ClassPrediction {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  /** the teacher who predicted: the only one who reads it */
  readonly madeBy: string;
  /** the lesson or assignment it is for (opaque), if any */
  readonly lessonRef: string | null;
  /** the subject (and, optionally, the exercise) the prediction is about, as shared answers name them */
  readonly subject: string;
  readonly item: string | null;
  /** how many of the class will get it, in basis points (0–10 000) */
  readonly predictedBp: number;
  /** answers from then on are compared with it (the lesson's start) */
  readonly from: number;
  /** and until then (exclusive): the end of its window (PREDICTION_WINDOW_MS after `from` unless named) */
  readonly to: number;
  readonly recordedAt: number;
}
