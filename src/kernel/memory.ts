/**
 * The memory formulas of FSRS-6 (Free Spaced Repetition Scheduler, open-spaced-repetition; py-fsrs 6): a memory is two
 * numbers, stability S (days until recall drops to 90 %) and difficulty D (1–10); recall after t days is
 * (1 + factor·t/S)^decay, and a review with a rating (1 again · 2 hard · 3 good · 4 easy) moves S and D. Pure maths,
 * in the kernel so that every layer can use the same learner model: the card scheduler of self-study
 * (src/features/study/domain/fsrs.ts) and the virtual learners of the teaching simulations (src/engines/teaching,
 * docs/adr/092) both compute with it.
 */

export type Rating = 1 | 2 | 3 | 4;
export const AGAIN: Rating = 1;
export const HARD: Rating = 2;
export const GOOD: Rating = 3;
export const EASY: Rating = 4;
export const isRating = (x: unknown): x is Rating => x === 1 || x === 2 || x === 3 || x === 4;

/** w0…w20. */
export type FsrsParameters = readonly number[];

export const FSRS6_DEFAULT_PARAMETERS: FsrsParameters = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729,
  0.5425, 0.0912, 0.0658, 0.1542,
]);
export const STABILITY_MIN = 0.001;
export const FSRS6_LOWER_BOUNDS: FsrsParameters = Object.freeze([
  STABILITY_MIN,
  STABILITY_MIN,
  STABILITY_MIN,
  STABILITY_MIN,
  1.0,
  0.001,
  0.001,
  0.001,
  0.0,
  0.0,
  0.001,
  0.001,
  0.001,
  0.001,
  0.0,
  0.0,
  1.0,
  0.0,
  0.0,
  0.0,
  0.1,
]);
export const FSRS6_UPPER_BOUNDS: FsrsParameters = Object.freeze([
  100, 100, 100, 100, 10.0, 4.0, 4.0, 0.75, 4.5, 0.8, 3.5, 5.0, 0.25, 0.9, 4.0, 1.0, 6.0, 2.0, 2.0, 0.8, 0.8,
]);
export const MIN_DIFFICULTY = 1;
export const MAX_DIFFICULTY = 10;

const at = (w: FsrsParameters, i: number): number => w[i] ?? 0;
const clampD = (d: number): number => Math.min(Math.max(d, MIN_DIFFICULTY), MAX_DIFFICULTY);
const clampS = (s: number): number => Math.max(s, STABILITY_MIN);

/** The memory formulas of FSRS-6 for one parameter vector (also used by the optimiser). */
export interface MemoryModel {
  readonly decay: number;
  readonly factor: number;
  initialStability(rating: Rating): number;
  initialDifficulty(rating: Rating, clamp: boolean): number;
  nextDifficulty(d: number, rating: Rating): number;
  /** Long-term update (at least a day since the last review). */
  nextStability(d: number, s: number, r: number, rating: Rating): number;
  /** Same-day update. */
  shortTermStability(s: number, rating: Rating): number;
  /** Recall probability after `days` with stability `s`. */
  recall(days: number, s: number): number;
}

export function memoryModel(w: FsrsParameters): MemoryModel {
  const decay = -at(w, 20),
    factor = 0.9 ** (1 / decay) - 1;
  const initialDifficulty = (rating: Rating, clamp: boolean): number => {
    const d = at(w, 4) - Math.E ** (at(w, 5) * (rating - 1)) + 1;
    return clamp ? clampD(d) : d;
  };
  return {
    decay,
    factor,
    initialStability: rating => clampS(at(w, rating - 1)),
    initialDifficulty,
    nextDifficulty(d, rating) {
      const delta = -(at(w, 6) * (rating - 3));
      const damped = d + ((10 - d) * delta) / 9;
      return clampD(at(w, 7) * initialDifficulty(EASY, false) + (1 - at(w, 7)) * damped);
    },
    nextStability(d, s, r, rating) {
      if (rating === AGAIN) {
        const long = at(w, 11) * d ** -at(w, 12) * ((s + 1) ** at(w, 13) - 1) * Math.E ** ((1 - r) * at(w, 14));
        const short = s / Math.E ** (at(w, 17) * at(w, 18));
        return clampS(Math.min(long, short));
      }
      const hard = rating === HARD ? at(w, 15) : 1,
        easy = rating === EASY ? at(w, 16) : 1;
      return clampS(s * (1 + Math.E ** at(w, 8) * (11 - d) * s ** -at(w, 9) * (Math.E ** ((1 - r) * at(w, 10)) - 1) * hard * easy));
    },
    shortTermStability(s, rating) {
      let inc = Math.E ** (at(w, 17) * (rating - 3 + at(w, 18))) * s ** -at(w, 19);
      if (rating !== AGAIN) inc = Math.max(inc, 1);
      return clampS(s * inc);
    },
    recall: (days, s) => (1 + (factor * days) / s) ** decay,
  };
}
