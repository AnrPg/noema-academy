/**
 * Scoring against the scenario's own references (docs/adr/092), shared by `classroom@1` and `practicum@1`: the engine
 * plays the same scenario with the same seed (the same learners, the same draws) by a few fixed reference plays, and a
 * criterion's score is where the teacher's raw value lies between the worst and the best of them: 0 at or below the
 * worst, 10 000 at or above the best. So a seed that makes a hard class makes hard references too, and the score says
 * how the teacher did with these learners, not how lucky the draw was. Raw values are shares, 0 … 1.
 */
import { BP, type SimulationResult } from '../../contracts/tdev.ts';

/** a raw value of a criterion, 0 … 1, or null when the run has nothing of it to measure (left out of the score) */
export type Raw = Readonly<Record<string, number | null>>;

/** the smallest distance between the worst and the best reference a score is spread over (a share) */
export const MIN_SPAN = 0.05;

export interface Scored {
  readonly result: SimulationResult;
  /** per criterion: the teacher's raw value, the worst and the best reference (basis points), for the debrief */
  readonly lines: readonly {
    readonly id: string;
    readonly raw: number;
    readonly worst: number;
    readonly best: number;
    readonly score: number;
  }[];
}

const bp = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * BP);

/** The scores of a run's raw values against the references' raw values (each a play of the same seed). */
export function scoreAgainst(criteria: readonly string[], got: Raw, references: readonly Raw[]): Scored {
  const out: Record<string, number> = {};
  const lines: Scored['lines'][number][] = [];
  for (const c of criteria) {
    const v = got[c];
    if (v === null || v === undefined) continue;
    const refs = references.map(r => r[c]).filter((x): x is number => typeof x === 'number');
    if (!refs.length) continue;
    const worst = Math.min(...refs),
      best = Math.max(...refs);
    const span = Math.max(best - worst, MIN_SPAN);
    const score = bp((v - worst) / span);
    out[c] = score;
    lines.push({ id: c, raw: bp(v), worst: bp(worst), best: bp(best), score });
  }
  const scores = Object.values(out);
  return {
    result: { criteria: out, total: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0 },
    lines,
  };
}

/** 1 − the Gini coefficient of non-negative counts: 1 when everyone has the same, towards 0 when a few have it all. */
export function evenness(counts: readonly number[]): number {
  const n = counts.length;
  const sum = counts.reduce((a, b) => a + b, 0);
  if (!n || sum === 0) return 0;
  let diff = 0;
  for (const a of counts) for (const b of counts) diff += Math.abs(a - b);
  return 1 - diff / (2 * n * sum);
}

export const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
