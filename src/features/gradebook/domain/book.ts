/**
 * The gradebook worked out (plan G1-BOOK, docs/adr/045). Pure.
 *
 *  · The entries that count: every entry but those a later one replaced.
 *  · A category's mean is the mean of its entries' scores; the final grade is the weighted mean of the categories that
 *    have entries (their weights rescaled to add up), rounded to a basis point. Nothing is stored.
 *  · An outcome's progress is the mean of the entries tagged with it; mastered at or above the class's threshold.
 */
import type { Category, GradeEntry } from '../../../contracts/gradebook.ts';

/** The entries that count, oldest first. */
export function standing(entries: readonly GradeEntry[]): GradeEntry[] {
  const replaced = new Set(entries.map(e => e.replaces).filter((x): x is string => x !== null));
  return entries.filter(e => !replaced.has(e.id)).sort((a, b) => a.takenAt - b.takenAt || a.recordedAt - b.recordedAt);
}

const mean = (xs: readonly number[]): number | null => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);

export interface CategoryMean {
  readonly key: string;
  readonly weight: number;
  readonly entries: number;
  /** basis points; null: no entry yet */
  readonly mean: number | null;
}

/** A learner's categories and final grade, from their entries that count. */
export function finalGrade(
  categories: readonly Category[],
  entries: readonly GradeEntry[],
): { categories: CategoryMean[]; final: number | null } {
  const counted = standing(entries);
  const means = categories.map(c => {
    const xs = counted.filter(e => e.category === c.key).map(e => e.score);
    return { key: c.key, weight: c.weight, entries: xs.length, mean: mean(xs) };
  });
  const used = means.filter(m => m.mean !== null && m.weight > 0);
  const total = used.reduce((s, m) => s + m.weight, 0);
  const final = total > 0 ? Math.round(used.reduce((s, m) => s + (m.mean ?? 0) * m.weight, 0) / total) : null;
  return { categories: means, final };
}

export interface OutcomeProgress {
  readonly outcome: string;
  readonly entries: number;
  readonly mean: number;
  readonly mastered: boolean;
}

/** A learner's progress on each outcome their entries are tagged with, by outcome. */
export function outcomeProgress(entries: readonly GradeEntry[], mastery: number): OutcomeProgress[] {
  const counted = standing(entries);
  const keys = [...new Set(counted.flatMap(e => e.outcomes))].sort();
  return keys.map(outcome => {
    const xs = counted.filter(e => e.outcomes.includes(outcome)).map(e => e.score);
    const m = mean(xs) ?? 0;
    return { outcome, entries: xs.length, mean: m, mastered: m >= mastery };
  });
}

/** What is wrong with a gradebook's categories (null: nothing). */
export function categoriesProblem(categories: readonly Category[]): string | null {
  if (new Set(categories.map(c => c.key)).size !== categories.length) return 'category_keys';
  if (!categories.some(c => c.weight > 0)) return 'weights';
  return null;
}
