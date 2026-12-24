/**
 * Content quality from mistakes (plan LX-QUAL, feature Ξ27, docs/adr/048), shared by the operation's schema, the
 * ItemStatsStore port and its adapters, the worker and the analysis (src/features/content/domain/distractor_stats.ts).
 *
 * The answers learners share with their class (share contracts, E1-SHARE: raw `answer.given` events) are read per class
 * and per tenant, subject by subject. Each exercise gets its statistics: how many learners answered it, how many got it
 * right, how well it tells strong learners from weak ones, and, per option, who chose it. Signs of a defect become
 * flags; a person checks them (the read model never changes a pack).
 */

/** What a flag says about an exercise or one of its options (design doc D §9). */
export const QUALITY_FLAGS = [
  /** a wrong option nobody (or almost nobody) chooses: propose one that stands for a misconception */
  'unused',
  /** a wrong option the strongest learners choose as often as the key: an ambiguity or a wrong key (its evidence is void) */
  'chosen_by_best',
  /** weaker learners get it right more often than stronger ones: it measures something else */
  'negative_discrimination',
  /** nearly everyone right, and fast: too easy, or the answer leaks (length of the answer, wording) */
  'leak_suspect',
  /** most learners open a hint before answering: what it needs was not taught before it (Q0) */
  'help_first',
] as const;
export type QualityFlag = (typeof QUALITY_FLAGS)[number];

/** Basis points: 10 000 is 1. */
export const BP = 10_000;
/** The fewest learners an exercise's statistics are shown for (fewer: hidden). */
export const MIN_LEARNERS = 5;
/** The share of the learners, by their score on the other exercises, in the stronger and the weaker group. */
export const GROUP_SHARE = 0.27;
/** At most this many rounds of voiding (one exercise a round) and working the scores out again. */
export const MAX_ROUNDS = 10;

/** One option of an exercise, as the learners chose it (first answers only). */
export interface OptionStat {
  /** the option as the log names it: its index, or its id */
  readonly option: string;
  /** chosen by a right answer (the key) */
  readonly key: boolean;
  readonly n: number;
  /** share of all first answers, in basis points */
  readonly share: number;
  /** share of the stronger group's first answers, in basis points */
  readonly upper: number;
  /** share of the weaker group's first answers, in basis points */
  readonly lower: number;
  /** the option's own flags (unused, chosen_by_best) */
  readonly flags: readonly QualityFlag[];
}

/** An exercise's statistics in a scope (a class, or the whole tenant). */
export interface ItemStat {
  readonly item: string;
  /** learners who answered it */
  readonly n: number;
  /** share right on the first answer (difficulty index p), basis points */
  readonly p: number;
  /** stronger group's share right minus the weaker group's (discrimination index D), basis points, -10 000…10 000 */
  readonly d: number;
  /** median time of the right first answers, ms (null: not known) */
  readonly medianMs: number | null;
  /** share of the first answers given after a hint, basis points */
  readonly helped: number;
  /** options the learners chose (an exercise without options has none) */
  readonly options: readonly OptionStat[];
  /** the exercise's flags (its options' too) */
  readonly flags: readonly QualityFlag[];
  /** its answers no longer count as evidence (an option is chosen by the best): the scores are worked out without them */
  readonly voided: boolean;
}

/** A scope's latest analysis. `classId` null: the whole tenant. */
export interface ItemStatsScope {
  readonly tenantId: string;
  readonly classId: string | null;
  readonly subject: string;
  /** learners whose answers were read */
  readonly learners: number;
  /** first answers read */
  readonly answers: number;
  /** exercises left out for fewer than MIN_LEARNERS learners */
  readonly hidden: number;
  /** rounds of voiding and working out again it took */
  readonly rounds: number;
  /** the newest shared answer it read (received_at) */
  readonly through: number;
  readonly computedAt: number;
}

/** One shared answer, as the analysis reads it (never shown: only counts leave it). */
export interface SharedAnswer {
  readonly person: string;
  readonly item: string;
  /** the log's order (HLC) */
  readonly hlc: string;
  readonly ok: boolean;
  readonly choice: string | null;
  readonly ms: number | null;
  readonly hints: number;
  /** how many options the exercise offered, when the device sent it (S2-27: an option nobody chose is then known) */
  readonly options?: number;
}

/** A newly raised flag, as DistractorFlagged carries it (ids only). */
export interface RaisedFlag {
  readonly item: string;
  readonly option: string | null;
  readonly flag: QualityFlag;
}

export const ITEM_PATTERN = '^[A-Za-z0-9_.:-]{1,200}$';

/** A shared answer.given event as the analysis reads it (null: not an answer it can count). */
export function sharedAnswer(
  person: string,
  item: string | null,
  hlc: string,
  data: Readonly<Record<string, unknown>>,
): SharedAnswer | null {
  if (item === null || typeof data['ok'] !== 'boolean') return null;
  const c = data['choice'];
  const ms = data['ms'];
  const hints = data['hints'];
  const options = data['options'];
  return {
    person,
    item,
    hlc,
    ok: data['ok'],
    choice: typeof c === 'number' && Number.isInteger(c) && c >= 0 ? String(c) : typeof c === 'string' && c.length ? c : null,
    ms: typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null,
    hints: typeof hints === 'number' && hints > 0 ? Math.round(hints) : 0,
    ...(typeof options === 'number' && Number.isInteger(options) && options >= 2 && options <= 100 ? { options } : {}),
  };
}
