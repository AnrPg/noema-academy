/**
 * The class picture (plan LX-CLASS part 1, docs/adr/047), shared by the operations' schemas, the ClassInsightStore port
 * and its adapters and the analytics feature: what a class knows, where it gets stuck, who needs help and what to teach
 * again, and which wrong answers (and the misconceptions behind them) the class picks.
 *
 *  · The picture is worked out every time from the learning events the class's learners share with it (share
 *    contracts, docs/adr/018); nothing of it is stored. Only the reteaching lessons a teacher plans are kept.
 *  · k-anonymity: a cell (an item, a subject, a wrong answer, a misconception) counted over fewer than K_MIN learners
 *    is not shown; the answer says how many were held back.
 */

/** the fewest learners a cell of the class picture is counted over before it is shown */
export const K_MIN = 5;
/** an item counts as known by the class when at least this share of its learners got it right last (basis points) */
export const KNOWN_BP = 8000;
/** an item is where the class gets stuck when at most this share got it right last (basis points) */
export const STUCK_BP = 6000;
/** a learner needs help when at most this share of their last answers is right… */
export const HELP_BP = 5000;
/** …over at least this many items */
export const HELP_MIN_ITEMS = 5;
/** the most shared events one picture is worked out from (the newest are kept; the answer says when it is cut) */
export const MAX_INSIGHT_EVENTS = 20_000;
/** the most option tags a misconception map is given */
export const MAX_TAGS = 2_000;

export const RETEACH_ID_PATTERN = '^rt_[A-Za-z0-9_-]{6,64}$';
export const MAX_RETEACH_TITLE = 120;
export const MAX_RETEACH_LEARNERS = 200;
/** a subject, an item or a choice, as the learning log names them */
export const LOG_KEY_PATTERN = '^[A-Za-z0-9_.:-]{1,120}$';
export const CHOICE_PATTERN = '^[^\\u0000-\\u001f]{1,100}$';
export const MISCONCEPTION_PATTERN = '^[^\\u0000-\\u001f]{1,120}$';

/** A lesson a teacher plans to teach something again, for a group of the class's learners (none named: the class). */
export interface Reteach {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly title: string;
  readonly subject: string | null;
  readonly item: string | null;
  /** the wrong answer it answers (an option's index or id, as the log keeps it) */
  readonly choice: string | null;
  readonly misconception: string | null;
  /** a failure subtype of the error ontology */
  readonly failure: string | null;
  /** the learners it is for (empty: the whole class) */
  readonly learners: readonly string[];
  /** epoch ms */
  readonly plannedFor: number | null;
  readonly madeBy: string;
  readonly madeAt: number;
}

/** What an option of an exercise is tagged with in its pack (the teacher's device reads the pack; the server never). */
export interface OptionTag {
  readonly subject?: string;
  readonly item: string;
  readonly choice: string;
  readonly misconception?: string;
  readonly failure?: string;
}
