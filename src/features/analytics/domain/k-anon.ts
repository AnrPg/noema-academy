/**
 * The minimum group of the school's numbers about learners (plan S1-REP, docs/adr/095; the owner's decision for phase 4:
 * at least five). Pure. Shared by the school's reports, the course evaluation and — as their extension point — LX-INST's
 * programme reports: a number about fewer than MIN_GROUP learners is not shown, a distribution's small bins are merged,
 * and complements are suppressed at every level of the tree so that no hidden cell can be worked out by differencing.
 */
import type { HiddenReason } from '../../../contracts/programme.ts';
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

/** A bin with the learners its values are about (a learner with two grades in it counts once). */
export interface LearnerBin extends Bin {
  readonly who: ReadonlySet<string>;
}

/** Count learners' values into bins [from, to), keeping who is in each (review S2-R2-04). */
export function binnedBy(
  values: readonly { readonly learnerId: string; readonly value: number }[],
  bins: readonly (readonly [number, number])[] = GRADE_BINS,
): LearnerBin[] {
  return bins.map(([from, to]) => {
    const inside = values.filter(v => v.value >= from && v.value < to);
    return { from, to, count: inside.length, who: new Set(inside.map(v => v.learnerId)) };
  });
}

/**
 * Merge neighbouring bins until no bin is about between 1 and min − 1 learners: the smallest such bin joins its smaller
 * neighbour, again and again. Empty bins stay (they say nobody is there, which the total already tells). A bin that says
 * who is in it is judged by its distinct learners, not its values (review S2-R2-04: a learner in two classes has two
 * grades); a plain bin by its count. The bins given back are plain.
 */
export function mergeBins(bins: readonly (Bin | LearnerBin)[], min = MIN_GROUP): Bin[] {
  const size = (b: Bin | LearnerBin): number => ('who' in b ? b.who.size : b.count);
  let out = [...bins];
  for (;;) {
    const small = out
      .map((b, i) => ({ b, i }))
      .filter(x => smallCell(size(x.b), min))
      .sort((a, b) => size(a.b) - size(b.b) || a.i - b.i)[0];
    if (!small || out.length < 2) return out.map(b => ({ from: b.from, to: b.to, count: b.count }));
    const left = out[small.i - 1];
    const right = out[small.i + 1];
    const j = !left ? small.i + 1 : !right ? small.i - 1 : size(left) <= size(right) ? small.i - 1 : small.i + 1;
    const [a, b] = [Math.min(small.i, j), Math.max(small.i, j)];
    const x = out[a] as Bin | LearnerBin;
    const y = out[b] as Bin | LearnerBin;
    const joined: Bin | LearnerBin =
      'who' in x && 'who' in y
        ? { from: x.from, to: y.to, count: x.count + y.count, who: new Set([...x.who, ...y.who]) }
        : { from: x.from, to: y.to, count: x.count + y.count };
    out = [...out.slice(0, a), joined, ...out.slice(b + 1)];
  }
}

/** Why a row's numbers about learners are not shown (the same reasons as LX-INST's programme reports). */
export type Hidden = HiddenReason;

/** A row to suppress cells in: its group size, its parent, and whether it must be hidden whatever its size. */
export interface Suppressible {
  readonly key: string;
  readonly parentKey: string | null;
  readonly learners: number;
  /** one teacher teaches every class under it: its learners' results would compare that teacher (S2-05) */
  readonly oneTeacher?: boolean;
}

const byKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The rows whose numbers about learners are not shown, and why: every small one (`few_learners`), every one that is one
 * teacher's (`one_teacher`), and complements (`differencing`) until no hidden row can be worked out from the rows shown,
 * at any depth of the tree (review S2-04).
 *
 * The rows are a tree and a row's numbers pool its children's, so each parent gives one equation, parent = Σ children.
 * A hidden row could be recovered by differencing exactly when some equation has a single hidden member. So, until none
 * has, the first such equation (in the rows' order) hides one more of its shown members: a child before the parent, a
 * row with no children before a unit (no new equation below), the smallest, then by key. With every equation holding
 * none or at least two hidden members no hidden row follows from any combination of the equations either: an unknown
 * sits in at most two equations (its parent's and its own), so the equations joined by unknowns form a forest, and every
 * part of it that a combination would have to isolate an unknown from holds a second unknown found in one equation only,
 * which pins that part's multiplier to zero (tests/school_reports.js and the unit test check it by linear algebra).
 */
export function suppression(rows: readonly Suppressible[], min = MIN_GROUP): Map<string, Hidden> {
  const out = new Map<string, Hidden>();
  for (const r of rows) {
    if (smallCell(r.learners, min)) out.set(r.key, 'few_learners');
    else if (r.oneTeacher && r.learners > 0) out.set(r.key, 'one_teacher');
  }
  const keys = new Set(rows.map(r => r.key));
  const children = new Map<string, Suppressible[]>();
  for (const r of rows)
    if (r.parentKey !== null && keys.has(r.parentKey)) children.set(r.parentKey, [...(children.get(r.parentKey) ?? []), r]);
  // a row without learners is a known nothing: it takes no part in an equation
  const equations = rows
    .filter(r => r.learners > 0 && children.has(r.key))
    .map(r => [r, ...(children.get(r.key) ?? []).filter(c => c.learners > 0)])
    .filter(members => members.length > 1);
  const leaf = (r: Suppressible) => !children.has(r.key);
  for (;;) {
    const leak = equations.find(members => members.filter(m => out.has(m.key)).length === 1);
    if (!leak) return out;
    const [parent, ...kids] = leak as [Suppressible, ...Suppressible[]];
    const next = kids
      .filter(r => !out.has(r.key))
      .sort((a, b) => Number(leaf(b)) - Number(leaf(a)) || a.learners - b.learners || byKey(a.key, b.key))[0];
    // no other child to hide: the parent equals its hidden child, so the parent goes too
    out.set(next?.key ?? parent.key, 'differencing');
  }
}

/** A mean of basis points, rounded (null: none). */
export const meanOf = (xs: readonly number[]): number | null => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
/** A share in basis points (null: out of nothing). */
export const shareOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part * 10_000) / whole) : null);
