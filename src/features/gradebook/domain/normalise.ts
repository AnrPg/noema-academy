/**
 * Normalisation's methods (plan S1-GRD, docs/adr/091), one Strategy each: from the raw grades of one assessment (basis
 * points) to adjusted grades, never touching the raw ones. Pure and deterministic.
 *
 *  · z and T: standard scores against the group's mean and (population) standard deviation; the adjusted grade is
 *    mean + z × spread (5 000 and 1 000 basis points unless set: a T score of 60 is 6 000). A grade that would fall
 *    outside 0 … full marks is held at the bound and flagged `clipped`, so the run says how many were (review S2-15).
 *  · percentile: the mid-rank percentile (those below, plus half of those equal, over the group); the adjusted grade is
 *    that percentile of full marks.
 *  · curve: add points (capped at full marks), scale the best up to a top, or the root curve (√ of the fraction). A curve
 *    never lowers a grade: a top below the best grade is refused.
 *  · irt: the expected fraction of the exam's items at the learner's ability (src/features/gradebook/domain/irt.ts).
 */
import { FULL } from '../../../contracts/gradebook.ts';
import { MIN_GROUP, toBasisPoints, type GradesRule, type NormMethod, type NormParams } from '../../../contracts/grades.ts';
import type { IrtResult } from './irt.ts';

export interface RawMark {
  readonly entryId: string;
  readonly learnerId: string;
  readonly classId: string;
  readonly raw: number;
}
export interface Adjusted extends RawMark {
  readonly adjusted: number;
  readonly value: number;
  /** z and T: mean + z × spread fell outside 0 … full marks and was held at the bound (S2-15) */
  readonly clipped?: true;
}

export const DEFAULT_MEAN = 5_000;
export const DEFAULT_SPREAD = 1_000;

export interface Stats {
  readonly n: number;
  readonly mean: number;
  readonly sd: number;
}
export const statsOf = (xs: readonly number[]): Stats => {
  const n = xs.length;
  if (!n) return { n: 0, mean: 0, sd: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n);
  return { n, mean, sd };
};
const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/** The parameters a method takes, checked (null: they fit). */
export function paramsProblem(method: NormMethod, p: NormParams): GradesRule | null {
  const has = (k: keyof NormParams) => p[k] !== undefined;
  const allowed: Record<NormMethod, readonly (keyof NormParams)[]> = {
    z: ['mean', 'spread'],
    t: ['mean', 'spread'],
    percentile: [],
    curve: ['curve', 'points', 'top'],
    irt: ['model', 'examId'],
  };
  for (const k of Object.keys(p) as (keyof NormParams)[]) if (!allowed[method].includes(k)) return 'params';
  if (method === 'curve') {
    if (p.curve === 'add' && (!has('points') || has('top'))) return 'params';
    if (p.curve === 'top' && (!has('top') || has('points'))) return 'params';
    if (p.curve === 'root' && (has('top') || has('points'))) return 'params';
    if (p.curve === undefined) return 'params';
  }
  if (method === 'irt' && (!p.model || !p.examId)) return 'params';
  return null;
}

/** Adjust a group's marks by a method other than IRT; a refusal by rule otherwise. */
export function adjust(method: Exclude<NormMethod, 'irt'>, p: NormParams, marks: readonly RawMark[]): readonly Adjusted[] | GradesRule {
  if (marks.length < MIN_GROUP) return 'group_too_small';
  const s = statsOf(marks.map(m => m.raw));
  switch (method) {
    case 'z':
    case 't': {
      if (!(s.sd > 0)) return 'no_spread';
      const mean = p.mean ?? DEFAULT_MEAN;
      const spread = p.spread ?? DEFAULT_SPREAD;
      return marks.map(m => {
        const z = (m.raw - s.mean) / s.sd;
        const x = mean + z * spread;
        const adjusted = toBasisPoints(x);
        const clipped = Math.round(x) !== adjusted;
        return { ...m, adjusted, value: round4(method === 'z' ? z : 50 + 10 * z), ...(clipped ? { clipped: true as const } : {}) };
      });
    }
    case 'percentile':
      return marks.map(m => {
        const below = marks.filter(x => x.raw < m.raw).length;
        const equal = marks.filter(x => x.raw === m.raw).length;
        const pr = ((below + equal / 2) / marks.length) * 100;
        return { ...m, adjusted: toBasisPoints((pr / 100) * FULL), value: round4(pr) };
      });
    case 'curve': {
      const best = Math.max(...marks.map(m => m.raw));
      if (p.curve === 'top' && ((p.top ?? 0) < best || best <= 0)) return 'curve_lowers';
      return marks.map(m => {
        const adjusted =
          p.curve === 'add'
            ? toBasisPoints(m.raw + (p.points ?? 0))
            : p.curve === 'top'
              ? toBasisPoints((m.raw * (p.top as number)) / best)
              : toBasisPoints(Math.sqrt(m.raw / FULL) * FULL);
        return { ...m, adjusted, value: adjusted - m.raw };
      });
    }
  }
}

/** Adjust by an IRT estimation: each learner's expected fraction of the exam's items; those it did not measure are left. */
export function adjustByIrt(res: IrtResult, marks: readonly RawMark[]): { adjusted: readonly Adjusted[]; skipped: readonly string[] } {
  const adjusted: Adjusted[] = [];
  const skipped: string[] = [];
  for (const m of marks) {
    const p = res.persons.get(m.learnerId);
    if (!p) skipped.push(m.learnerId);
    else adjusted.push({ ...m, adjusted: toBasisPoints(p.expected * FULL), value: round4(p.theta) });
  }
  return { adjusted, skipped: skipped.sort() };
}
