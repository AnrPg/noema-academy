/**
 * A school's exams (plan S1-ASM, docs/adr/087), context C8 with C3: shared by the operations' schemas
 * (catalog/assess.ts), the ExamStore port and its adapters, and the assessment feature (src/features/assessment).
 *
 *  · An exam belongs to a term of the school's calendar (S1-HIER, a period of kind `term`) and to a class (phase 2's class
 *    space) or a unit of the school's tree (every class below it sits it). It is written, oral or practical; it has a day,
 *    a start in the tenant's time zone, a duration and rooms (S1-HIER's resources, reserved so no room is double-booked).
 *    Its header (title, kind, day, rooms) is read by the tenant's members; what makes it (the blueprint, the delivery, the
 *    rubric, the seed) only by its staff.
 *  · The item bank: items of a unit (or the whole school), reaching every class below that unit, and shared with other
 *    units by a person who may assess there. Each item is tagged with the tenant's learning outcomes (PD2-PLAN, lo_…) and
 *    its level along the outcomes' taxonomy (cognitive-process → apply), a difficulty (1–5) and an isomorph family; it
 *    comes in versions (a change is a new version; a variant names the version it used). Only people write items: nothing
 *    an AI drafted is in the bank.
 *  · The blueprint: a grid of outcomes × levels with the number of items each cell needs; its check reports the cells the
 *    bank cannot fill (fewer isomorph families than the count, and one more to spare when variants must differ).
 *  · Variants: per learner (or per seat) from the blueprint and the bank, by a seed (the exam's seed and the learner's id):
 *    the same seed always gives the same variant; every variant fills every cell; their mean difficulties stay within the
 *    tolerance (the comparability report says how far apart they are). No proctoring: variants and a short oral check of
 *    some learners (chosen by the seed) stand in for it.
 *  · Sittings: one per learner of an exam — its variant, its minutes, its room, the accommodations applied (sealed, from
 *    the student record of S1-ENR) and whether the result is comparable. S1-MARK builds its responses, marks and appeals
 *    on a sitting (exam id + learner id).
 *  · Oral and practical exams (and the oral check): a rubric of criteria × levels; a level and a note per criterion and
 *    learner, recorded with the time they were given on the device (the latest wins: marks taken offline reconcile).
 */
import type { RubricCriterion } from './feedback.ts';
import type { AccommodationKind, Construct } from './enrolment.ts';
import type { OutcomeLevel } from './planning.ts';

export const EXAM_ID_PATTERN = '^ex_[A-Za-z0-9_-]{6,64}$';
export const EXAM_ITEM_ID_PATTERN = '^xi_[A-Za-z0-9_-]{6,64}$';
export const VARIANT_ID_PATTERN = '^xv_[A-Za-z0-9_-]{6,64}$';
/** an isomorph family: items that ask the same thing in another form (one of them per variant) */
export const FAMILY_PATTERN = '^[A-Za-z0-9_.:-]{1,64}$';
/** a parameter of a parametric item, as {{name}} in its stem */
export const PARAM_NAME_PATTERN = '^[a-z][a-z0-9_]{0,23}$';
export const TAG_PATTERN = '^[a-z0-9][a-z0-9_.-]{0,39}$';

export const EXAM_KINDS = ['written', 'oral', 'practical'] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];
/** how an item is answered (S1-MARK marks them: choice and short automatically, the rest by a person) */
export const ITEM_KINDS = ['choice', 'short', 'open', 'task'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
/** how variants are made (Strategy): items chosen from the bank, and parametric items given their own values */
export const VARIANT_MODES = ['selection', 'parametric'] as const;
export type VariantMode = (typeof VARIANT_MODES)[number];
/** one variant per learner, or one per seat of the room (learners take the seats in the seed's order) */
export const VARIANT_PER = ['learner', 'seat'] as const;
export type VariantPer = (typeof VARIANT_PER)[number];
/** the dimension a blueprint's columns follow unless it names another (the revised Bloom taxonomy's) */
export const DEFAULT_LEVEL_DIMENSION = 'cognitive-process';

export const EXAM_LIMITS = Object.freeze({
  maxTitle: 200,
  maxMinutes: 600,
  maxRooms: 20,
  maxItemsPerCall: 100,
  maxStem: 10_000,
  maxOption: 1000,
  maxOptions: 10,
  maxKey: 2000,
  maxOutcomesPerItem: 10,
  maxTags: 20,
  maxParams: 6,
  maxShares: 50,
  maxCells: 200,
  maxCount: 50,
  /** the most items one variant holds */
  maxVariantItems: 200,
  /** the most variants (learners or seats) one exam has */
  maxVariants: 500,
  maxSeed: 64,
  maxNote: 2000,
  maxMarksPerCall: 60,
  /** how far apart the mean difficulties of an exam's variants may be, in hundredths of a step (default 50: half a step) */
  defaultTolerance: 50,
  maxTolerance: 400,
  /** how many seeded draws a variant tries for the difficulty closest to the bank's */
  draws: 24,
  /** the widest window the list and the calendar read, in days */
  maxReadDays: 400,
  maxCheckMinutes: 60,
});

/* ── the item bank ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** A parameter of a parametric item: whole numbers from `min` to `max` in steps of `step`. */
export interface ItemParam {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** What a version of an item holds. */
export interface ItemContent {
  readonly kind: ItemKind;
  /** the question; a parametric item names its parameters as {{name}} */
  readonly stem: string;
  /** choice: the options, in order */
  readonly options: readonly string[];
  /** the answer key or the marking guide, for markers only (choice: the 0-based indexes of the right options) */
  readonly key: string;
  readonly points: number;
  /** the tenant's learning outcomes it shows (lo_…) */
  readonly outcomes: readonly string[];
  /** its level along each dimension it is placed on (cognitive-process → apply) */
  readonly levels: readonly OutcomeLevel[];
  /** 1 (easy) … 5 (hard), as the teacher judges it (S1-MARK's item analysis measures it later) */
  readonly difficulty: number;
  readonly params: readonly ItemParam[];
  readonly tags: readonly string[];
}

export const ITEM_STATUSES = ['active', 'retired'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** An item of the bank: where it is kept, whom it is shared with, its family and its current version. */
export interface ExamItem {
  readonly id: string;
  readonly tenantId: string;
  /** the unit that keeps it (null: the whole school): it reaches every class below that unit */
  readonly unitId: string | null;
  /** other units it is shared with (and every unit below them) */
  readonly sharedWith: readonly string[];
  /** its isomorph family (null: its own) */
  readonly family: string | null;
  readonly status: ItemStatus;
  /** the current version (1 the first) */
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
}

/** A version of an item: never changed. */
export interface ExamItemVersion {
  readonly tenantId: string;
  readonly itemId: string;
  readonly version: number;
  readonly content: ItemContent;
  readonly madeBy: string;
  readonly madeAt: number;
}

/** An item with its current version's content, as the bank lists it. */
export interface BankItem {
  readonly item: ExamItem;
  readonly content: ItemContent;
}

/* ── the blueprint and the delivery ────────────────────────────────────────────────────────────────────────────────── */

/** A cell of the grid: so many items showing an outcome at a level. */
export interface BlueprintCell {
  readonly outcomeId: string;
  readonly level: string;
  readonly count: number;
}

export interface Blueprint {
  /** the dimension its columns follow (cognitive-process unless set) */
  readonly dimension: string;
  /** the columns, in order */
  readonly levels: readonly string[];
  readonly cells: readonly BlueprintCell[];
  /** the bank searched: from this unit up (and what is shared with it); null: the exam's own unit */
  readonly unitId: string | null;
}

/** The short oral check that stands in for proctoring (none: no check). */
export interface OralCheck {
  readonly minutes: number;
  /** how many learners of each hundred are asked (100: all); the seed chooses them */
  readonly percent: number;
  /** its rubric (criteria × levels) */
  readonly criteria: readonly RubricCriterion[];
}

export interface Delivery {
  readonly mode: VariantMode;
  readonly per: VariantPer;
  /** per seat: how many seats (variants) */
  readonly seats: number | null;
  /** the most the variants' mean difficulties may differ, in hundredths of a step */
  readonly tolerance: number;
  readonly shuffleItems: boolean;
  readonly shuffleOptions: boolean;
  /** what learners may use (a calculator, a dictionary), for the room */
  readonly tools: readonly string[];
  readonly oralCheck: OralCheck | null;
  /** results are released only once a person approves them (S1-MARK); never by itself */
  readonly releaseAfterApproval: true;
}

export const DEFAULT_DELIVERY: Delivery = Object.freeze({
  mode: 'selection',
  per: 'learner',
  seats: null,
  tolerance: EXAM_LIMITS.defaultTolerance,
  shuffleItems: true,
  shuffleOptions: true,
  tools: [],
  oralCheck: null,
  releaseAfterApproval: true,
});

/* ── an exam ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

export const EXAM_STATUSES = ['draft', 'scheduled', 'cancelled'] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

/** An exam's header: read by every member of the tenant (its learners see when and where). */
export interface Exam {
  readonly id: string;
  readonly tenantId: string;
  /** the term of the calendar it belongs to (a period of kind term) */
  readonly termId: string;
  /** the class that sits it (null: every class below `unitId`) */
  readonly classId: string | null;
  /** the unit it is set in: the class's unit, or the unit whose classes sit it (null: a class not placed in the tree) */
  readonly unitId: string | null;
  readonly title: string;
  readonly kind: ExamKind;
  /** what it measures (an accommodation that alters one of these needs a person's decision) */
  readonly measures: readonly Construct[];
  readonly minutes: number;
  /** the day and the wall-clock start in the tenant's zone, and the instant (null: not scheduled yet) */
  readonly day: string | null;
  readonly starts: string | null;
  readonly startsAt: number | null;
  readonly timeZone: string | null;
  readonly rooms: readonly string[];
  /** the reservations it holds (its rooms, and a separate room of a learner's) */
  readonly reservations: readonly string[];
  readonly status: ExamStatus;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** What makes an exam: read and changed only by its staff. */
export interface ExamPlan {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly blueprint: Blueprint | null;
  readonly delivery: Delivery;
  /** an oral or practical exam's rubric (criteria × levels) */
  readonly rubric: readonly RubricCriterion[];
  /** the seed every variant is drawn from (secret: with the bank it gives every variant) */
  readonly seed: string;
  /** grows by one each time variants are generated (0: none yet) */
  readonly generation: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** An item of a variant: the version it used, the cell it fills, its own values. */
export interface VariantItem {
  readonly itemId: string;
  readonly version: number;
  readonly outcomeId: string;
  readonly level: string;
  readonly difficulty: number;
  readonly points: number;
  readonly family: string | null;
  /** a parametric item's values for this variant */
  readonly values: Readonly<Record<string, number>>;
  /** choice: the options' order for this variant (indexes into the version's options) */
  readonly order: readonly number[];
}

export interface Variant {
  readonly id: string;
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly generation: number;
  /** 1… in the order they were made (a seat's number when per seat) */
  readonly number: number;
  /** what it was drawn from (the exam's seed and the learner or the seat) */
  readonly seed: string;
  readonly items: readonly VariantItem[];
  /** the mean difficulty of its items, in hundredths of a step */
  readonly difficulty: number;
  readonly points: number;
  readonly generatedBy: string;
  readonly generatedAt: number;
}

/** An accommodation as an exam applies it (sealed in the sitting: never stored open). */
export interface AppliedAccommodation {
  readonly accommodationId: string;
  readonly kind: AccommodationKind;
  readonly extraTimePercent?: number;
  readonly textScalePercent?: number;
  readonly breakMinutesPerHour?: number;
  /** what of the measured skill it changes in this exam (none: nothing) */
  readonly constructs: readonly Construct[];
  /** applied (automatically when it changes nothing measured), waiting for a person, or declined by one */
  readonly decision: 'applied' | 'pending' | 'declined';
  readonly decidedBy: string | null;
  readonly decidedAt: number | null;
}

export const SITTING_STATUSES = ['planned', 'started', 'done', 'absent'] as const;
export type SittingStatus = (typeof SITTING_STATUSES)[number];

/** A learner at an exam: S1-MARK hangs responses, marks and appeals on it. */
export interface Sitting {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly learnerId: string;
  readonly variantId: string | null;
  /** the minutes they have (the exam's, with extra time and rest breaks) */
  readonly minutes: number;
  /** a room of their own (separate_room), reserved for them */
  readonly roomId: string | null;
  /** AppliedAccommodation[] sealed by the record's cipher (null: none recorded) */
  readonly accommodationsSealed: string | null;
  /** some accommodation is applied */
  readonly accommodated: boolean;
  /** false when an applied accommodation changes what is measured: the result is flagged so */
  readonly comparable: boolean;
  /** some accommodation waits for a person's decision */
  readonly pending: boolean;
  /** chosen for the short oral check */
  readonly oralCheck: boolean;
  readonly status: SittingStatus;
  readonly oralStartedAt: number | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** the sheet a mark belongs to: the oral or practical exam itself, or the oral check of a written one */
export const SHEETS = ['exam', 'check'] as const;
export type Sheet = (typeof SHEETS)[number];

/** A level given for a criterion to a learner, with a note. */
export interface CriterionMark {
  readonly tenantId: string;
  readonly examId: string;
  readonly classId: string | null;
  readonly unitId: string | null;
  readonly learnerId: string;
  readonly sheet: Sheet;
  readonly criterion: string;
  readonly level: string;
  readonly points: number;
  readonly note: string;
  readonly markedBy: string;
  /** when it was given on the device (offline marks keep it): the latest wins */
  readonly markedAt: number;
  readonly recordedAt: number;
}

/**
 * Why a change of an exam is refused (input.constraint, params.rule): each has its words in i18n/inst-exam
 * (inst.exam.problem.<rule>).
 */
export const EXAM_RULES = [
  'term_unknown',
  'not_a_term',
  'class_or_unit',
  'unit_unknown',
  'outside_term',
  'not_school_day',
  'start_time',
  'room_unknown',
  'room_clash',
  'cancelled',
  'item_invalid',
  'outcome_unknown',
  'item_unknown',
  'share_unit',
  'blueprint_invalid',
  'blueprint_missing',
  'bank_short',
  'not_comparable',
  'points_unequal',
  'blind_marking',
  'delivery_invalid',
  'no_learners',
  'too_many_variants',
  'variants_locked',
  'rubric_missing',
  'rubric_invalid',
  'not_a_learner',
  'mark_invalid',
  'oral_not_started',
  'accommodations_unreadable',
  'decision_invalid',
  'variant_unknown',
  'range',
  'one_view',
  'erasing',
] as const;
export type ExamRule = (typeof EXAM_RULES)[number];
