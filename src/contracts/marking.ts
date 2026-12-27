/**
 * Marking a school's exams (plan S1-MARK, docs/adr/089), context C8 with C19: shared by the operations' schemas
 * (catalog/marking.ts), the MarkingStore port and its adapters, and the marking feature (src/features/assessment/marking).
 * It builds on S1-ASM (docs/adr/087): an exam's sittings (exam id + learner id), the variant each learner sat (its items
 * with their versions, values and options' order) and the comparability flag.
 *
 *  · Scripts: one per sitting of a written exam, under an anonymous code (XXXX-XXXX, drawn at random). The script is the
 *    only place that joins the code to the learner; markers work on codes (blind marking) until the identities are revealed
 *    — after the marks are finalised, or earlier by a person with a reason, which is logged. The script also holds the
 *    result once the marks are finalised, and whether a person released it.
 *  · Responses: a learner's answer to an item of their variant, under the script's code (no learner id), with what marking
 *    it needs (the item, its version and values, its points, the cell of the blueprint it fills) and who may mark it.
 *  · Scores: every mark given to a response, never changed: a first mark (by a person, or automatic for a choice or a
 *    short answer that matches its key), a second mark of a sample, a moderator's agreed mark, an appeal's regrade. A new
 *    mark replaces an earlier one only by pointing at it, with a reason; the history stays.
 *  · The marking setup of an exam: blind or not, the markers (by question — a cell of the blueprint — or by paper), a
 *    second marking of a sample with a disagreement threshold, rubrics per item; then finalised (marks locked), released
 *    (to learners and families, only by a person's action; the results go into the gradebook).
 *  · Appeals: a learner (or a guardian of a minor) asks for an item to be marked again, within the window after release;
 *    submitted → under review (by a person who did not mark it, where there is one) → upheld (a new mark, the old kept) or
 *    rejected, every step with its reason.
 *  · Item analysis after the marks are final: difficulty (p-value), discrimination (point-biserial, upper–lower), the
 *    options chosen of a choice item, flags on the item's version for the bank (never a silent change), the variants
 *    compared; nothing is shown for a group smaller than MIN_GROUP.
 */
import type { RubricCriterion } from './feedback.ts';
import type { ItemKind } from './exams.ts';

/** an anonymous code of a script: eight letters and digits that cannot be misread (no I, L, O, U, 0, 1) */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
export const SCRIPT_CODE_PATTERN = '^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$';
export const SCORE_ID_PATTERN = '^xk_[A-Za-z0-9_-]{6,64}$';
export const APPEAL_ID_PATTERN = '^xa_[A-Za-z0-9_-]{6,64}$';

/** the smallest group whose figures are shown in aggregate (the owner's rule for phase 4) */
export const MIN_GROUP = 5;

export const MARKING_LIMITS = Object.freeze({
  maxMarkers: 50,
  maxRules: 200,
  maxRubrics: 200,
  maxResponsesPerCall: 100,
  maxMarksPerCall: 200,
  maxAnswer: 8000,
  maxReason: 2000,
  maxNote: 2000,
  /** days after the release in which an appeal may be filed */
  defaultAppealDays: 10,
  maxAppealDays: 60,
  /** how many points two marks of a response may differ before a moderator decides (default 1) */
  defaultThreshold: 1,
  maxThreshold: 100,
  /** the share of scripts marked twice, in percent */
  maxSecondPercent: 100,
  maxQueue: 500,
});

/** how the work is split: by question (a cell of the blueprint, every script's items in it) or by paper (whole scripts) */
export const ALLOCATIONS = ['question', 'paper'] as const;
export type Allocation = (typeof ALLOCATIONS)[number];

export const MARKING_STATUSES = ['marking', 'finalised', 'released'] as const;
export type MarkingStatus = (typeof MARKING_STATUSES)[number];

/** a cell's markers: the responses that fill it go to them (by question) */
export interface MarkerRule {
  readonly outcomeId: string;
  readonly level: string;
  readonly markers: readonly string[];
}

/** a rubric for an item (criteria × levels): its points add up to the item's points */
export interface ItemRubric {
  readonly itemId: string;
  readonly criteria: readonly RubricCriterion[];
}

/** a second marking of a sample: so many scripts in a hundred, and the difference that sends a response to a moderator */
export interface SecondMarking {
  readonly percent: number;
  readonly threshold: number;
}

/** An exam's marking: who marks what, how, and how far it has come. */
export interface MarkingSetup {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  /** markers see codes, never learners, until the identities are revealed */
  readonly blind: boolean;
  readonly allocation: Allocation;
  /** every person who marks (the default pool of every question, and the pool papers are dealt from) */
  readonly markers: readonly string[];
  /** by question: a cell's own markers (the others go to the pool) */
  readonly rules: readonly MarkerRule[];
  readonly rubrics: readonly ItemRubric[];
  readonly second: SecondMarking | null;
  readonly appealDays: number;
  readonly status: MarkingStatus;
  /** the identities were revealed (when, by whom, and whether before the marks were final) */
  readonly revealedAt: number | null;
  readonly revealedBy: string | null;
  readonly revealedEarly: boolean;
  /** why they were revealed before the marks were final (empty otherwise) */
  readonly revealedReason: string;
  readonly finalisedAt: number | null;
  readonly finalisedBy: string | null;
  readonly releasedAt: number | null;
  readonly releasedBy: string | null;
  /** the gradebook's category the results went into */
  readonly category: string | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

export const SCRIPT_STATUSES = ['marking', 'final', 'released'] as const;
export type ScriptStatus = (typeof SCRIPT_STATUSES)[number];

/** An item's result in a script. */
export interface ResultItem {
  readonly position: number;
  readonly itemId: string;
  readonly version: number;
  readonly points: number;
  readonly max: number;
}

/** A learner's script: the anonymous code, and the result once it is final. */
export interface Script {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly learnerId: string;
  readonly code: string;
  readonly variantId: string | null;
  readonly status: ScriptStatus;
  readonly items: readonly ResultItem[];
  readonly total: number | null;
  readonly max: number | null;
  /** the sitting's flag (an accommodation changed what is measured: false) */
  readonly comparable: boolean;
  /** the gradebook entries written for it, the latest last (a regrade corrects the latest) */
  readonly entries: readonly string[];
  /** when a person released it, and the last moment an appeal may be filed */
  readonly releasedAt: number | null;
  readonly appealUntil: number | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** A learner's answer: a choice item's options (positions in the variant's order, from 0), or a text. */
export interface Answer {
  readonly choices?: readonly number[];
  readonly text?: string;
}

/** A response to one item of a script (no learner here: only the code). */
export interface Response {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly code: string;
  /** the item's place on the paper (1…) */
  readonly position: number;
  readonly itemId: string;
  readonly version: number;
  readonly kind: ItemKind;
  readonly outcomeId: string;
  readonly level: string;
  readonly max: number;
  readonly values: Readonly<Record<string, number>>;
  readonly order: readonly number[];
  /** null: not answered */
  readonly answer: Answer | null;
  /** who may mark it */
  readonly markers: readonly string[];
  /** in the sample marked twice */
  readonly second: boolean;
  readonly recordedBy: string;
  readonly recordedAt: number;
  readonly revision: number;
}

/** first: a marker's; auto: by the key; second: the sample's other marker; moderation: an agreed mark; appeal: a regrade */
export const ROUNDS = ['auto', 'first', 'second', 'moderation', 'appeal'] as const;
export type Round = (typeof ROUNDS)[number];

/** A mark given to a response: never changed; a later one replaces it by naming it. */
export interface Score {
  readonly id: string;
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly code: string;
  readonly position: number;
  readonly round: Round;
  readonly points: number;
  /** by rubric: the level given per criterion */
  readonly levels: Readonly<Record<string, string>> | null;
  readonly note: string;
  /** the score it replaces (null: none) */
  readonly replaces: string | null;
  readonly reason: string;
  /** the response's markers when it was given (who may read it besides the exam's staff) */
  readonly markers: readonly string[];
  readonly markedBy: string;
  readonly markedAt: number;
}

export const APPEAL_STATUSES = ['submitted', 'under_review', 'upheld', 'rejected'] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];

export interface Appeal {
  readonly id: string;
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly learnerId: string;
  readonly position: number;
  readonly reason: string;
  readonly filedBy: string;
  readonly filedAt: number;
  readonly status: AppealStatus;
  readonly reviewerId: string | null;
  /** the reviewer marked the item before (no one else could) */
  readonly sameMarker: boolean;
  readonly before: number;
  readonly after: number | null;
  /** the regrade's score (upheld) */
  readonly scoreId: string | null;
  readonly decision: string;
  readonly decidedBy: string | null;
  readonly decidedAt: number | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/* ── item analysis ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** what the analysis says of an item's version (a flag for the bank: a person decides what to do) */
export const ITEM_FLAGS = ['too_easy', 'too_hard', 'negative_discrimination', 'low_discrimination', 'distractor_unused'] as const;
export type ItemFlag = (typeof ITEM_FLAGS)[number];
export const FLAG_STATUSES = ['open', 'accepted', 'dismissed', 'cleared'] as const;
export type FlagStatus = (typeof FLAG_STATUSES)[number];

/** the thresholds of the flags, in thousandths */
export const ANALYSIS_THRESHOLDS = Object.freeze({ easy: 900, hard: 200, lowDiscrimination: 200 });

/** An option of a choice item: how many chose it, of the upper and lower groups too. */
export interface OptionStat {
  /** the option's index in the version (from 0) */
  readonly option: number;
  readonly key: boolean;
  readonly chosen: number;
  readonly upper: number;
  readonly lower: number;
}

/** An item's figures (in thousandths); null when its group is smaller than MIN_GROUP. */
export interface ItemStat {
  readonly itemId: string;
  readonly version: number;
  readonly kind: ItemKind;
  readonly outcomeId: string;
  readonly level: string;
  /** the teacher's judgement (1–5) */
  readonly difficulty: number;
  readonly n: number;
  readonly suppressed: boolean;
  /** mean points ÷ points */
  readonly p: number | null;
  /** point-biserial with the rest of the paper */
  readonly pointBiserial: number | null;
  /** upper 27 % − lower 27 % */
  readonly upperLower: number | null;
  readonly options: readonly OptionStat[];
  readonly flags: readonly ItemFlag[];
}

export interface VariantStat {
  readonly variantId: string;
  readonly number: number;
  readonly n: number;
  readonly suppressed: boolean;
  /** mean result ÷ points, in thousandths */
  readonly mean: number | null;
  /** the variant's difficulty as drawn (hundredths of a step) */
  readonly difficulty: number;
}

export interface ItemAnalysis {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly run: number;
  readonly scripts: number;
  readonly suppressed: boolean;
  readonly items: readonly ItemStat[];
  readonly variants: readonly VariantStat[];
  readonly computedBy: string;
  readonly computedAt: number;
}

/** A flag on an item's version from an exam's analysis, and what a person made of it. */
export interface ItemFlagRecord {
  readonly tenantId: string;
  readonly itemId: string;
  readonly version: number;
  readonly examId: string;
  readonly flag: ItemFlag;
  /** the figure behind it (thousandths) */
  readonly value: number;
  readonly status: FlagStatus;
  readonly note: string;
  readonly raisedBy: string;
  readonly raisedAt: number;
  readonly reviewedBy: string | null;
  readonly reviewedAt: number | null;
}

/**
 * Why a marking step is refused (input.constraint, params.rule): each has its words in i18n/inst-exam
 * (inst.exam.marking.problem.<rule>).
 */
export const MARKING_RULES = [
  'not_written',
  'no_variants',
  'not_set_up',
  'marker_invalid',
  'rule_invalid',
  'rubric_invalid',
  'locked',
  'not_finalised',
  'not_released',
  'released_already',
  'not_a_learner',
  'position_unknown',
  'answer_invalid',
  'not_your_response',
  'mark_invalid',
  'marked_already',
  'reason_required',
  'second_same_marker',
  'unmarked',
  'disagreement',
  'no_disagreement',
  'gradebook_missing',
  'category_unknown',
  'gradebook_not_yours',
  'gradebook_locked',
  'window_closed',
  'appeal_open',
  'appeal_state',
  'reviewer_invalid',
  'same_marker',
  'not_reviewer',
  'one_view',
  'flag_unknown',
  'erasing',
  'blind_marking',
] as const;
export type MarkingRule = (typeof MARKING_RULES)[number];
