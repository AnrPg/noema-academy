/**
 * The minimum group of the school's numbers about learners (plan S1-REP, docs/adr/092; the owner's decision for phase 4:
 * at least five). Pure. Shared by the school's reports, the course evaluation and — as their extension point — LX-INST's
 * programme reports: a number about fewer than MIN_GROUP learners is not shown, a distribution's small bins are merged,
 * and a second cell is suppressed beside a lone suppressed one so that it cannot be worked out from the parent's total.
 */
import { MIN_GROUP, type Bin } from '../../../contracts/school-reports.ts';

export { MIN_GROUP };

/** Whether a number about `n` learners may be shown (none at all: there is nothing to hide, and nothing to show). */
export const smallCell = (n: number, min = MIN_GROUP): boolean => n > 0 && n < min;

/** The bins of basis points [0, 2000), … [8000, 10 000] a distribution of grades starts from. */
export const GRADE_BINS: readonly (readonly [number, number])[] = [
  [0, 2000],
  [2000, 4000],
  [4000, 6000],
  [6000, 8000],
  [8000, 10_001],
];

/** Count values into bins [from, to). */
export function binned(values: readonly number[], bins: readonly (readonly [number, number])[] = GRADE_BINS): Bin[] {
  return bins.map(([from, to]) => ({ from, to, count: values.filter(v => v >= from && v < to).length }));
}

/**
 * Merge neighbouring bins until no bin holds between 1 and min − 1 values: the smallest such bin joins its smaller
 * neighbour, again and again. Empty bins stay (they say nobody is there, which the total already tells).
 */
export function mergeBins(bins: readonly Bin[], min = MIN_GROUP): Bin[] {
  let out = [...bins];
  for (;;) {
    const small = out
      .map((b, i) => ({ b, i }))
      .filter(x => smallCell(x.b.count, min))
      .sort((a, b) => a.b.count - b.b.count || a.i - b.i)[0];
    if (!small || out.length < 2) return out;
    const left = out[small.i - 1];
    const right = out[small.i + 1];
    const j = !left ? small.i + 1 : !right ? small.i - 1 : left.count <= right.count ? small.i - 1 : small.i + 1;
    const [a, b] = [Math.min(small.i, j), Math.max(small.i, j)];
    const x = out[a] as Bin;
    const y = out[b] as Bin;
    out = [...out.slice(0, a), { from: x.from, to: y.to, count: x.count + y.count }, ...out.slice(b + 1)];
  }
}

/** A row to suppress cells in: its group size, its parent, and whether it was suppressed already. */
export interface Suppressible {
  readonly key: string;
  readonly parentKey: string | null;
  readonly learners: number;
}

/**
 * The rows whose numbers about learners are not shown: every small one, and — where exactly one child of a parent that
 * is shown was suppressed — also the smallest other child (complementary suppression), so that the parent's total less
 * the shown children never gives the small one. Rows in `keys` order; the answer is the set of suppressed keys.
 */
export function suppressed(rows: readonly Suppressible[], min = MIN_GROUP): Set<string> {
  const out = new Set(rows.filter(r => smallCell(r.learners, min)).map(r => r.key));
  const shown = (k: string | null) => k !== null && rows.some(r => r.key === k) && !out.has(k);
  let changed = true;
  while (changed) {
    changed = false;
    const parents = new Set(rows.map(r => r.parentKey).filter((k): k is string => k !== null));
    for (const p of parents) {
      if (!shown(p)) continue;
      const kids = rows.filter(r => r.parentKey === p && r.learners > 0);
      const hidden = kids.filter(r => out.has(r.key));
      if (hidden.length !== 1) continue;
      const next = kids
        .filter(r => !out.has(r.key))
        .sort((a, b) => a.learners - b.learners || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))[0];
      if (next) {
        out.add(next.key);
        changed = true;
      }
    }
  }
  return out;
}

/** A mean of basis points, rounded (null: none). */
export const meanOf = (xs: readonly number[]): number | null => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
/** A share in basis points (null: out of nothing). */
export const shareOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part * 10_000) / whole) : null);
