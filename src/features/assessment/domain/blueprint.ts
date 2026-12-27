/**
 * The blueprint of an exam (plan S1-ASM, docs/adr/087) as a Specification: a grid of outcomes × levels with the number of
 * items each cell needs, the items of the bank that satisfy a cell, and the check that reports the cells the bank cannot
 * fill. Pure.
 */
import { DEFAULT_LEVEL_DIMENSION, EXAM_LIMITS as L, type BankItem, type Blueprint, type BlueprintCell } from '../../../contracts/exams.ts';
import { levelOf } from './items.ts';
import { shuffled, type Rng } from './seed.ts';

const OUTCOME = /^lo_[A-Za-z0-9_-]{6,64}$/;
const LEVEL = /^[A-Za-z0-9_.:-]{1,80}$/;
const UNIT = /^ou_[A-Za-z0-9_-]{6,64}$/;

/** A blueprint as kept, or the path of what is wrong: cells unique, each on a declared level, counts 1–50, at most 200 items. */
export function cleanBlueprint(v: unknown): { ok: true; value: Blueprint } | { ok: false; path: string } {
  const no = (path: string) => ({ ok: false as const, path });
  if (!v || typeof v !== 'object') return no('');
  const o = v as Record<string, unknown>;
  const dimension = o['dimension'] === undefined ? DEFAULT_LEVEL_DIMENSION : o['dimension'];
  if (typeof dimension !== 'string' || !LEVEL.test(dimension)) return no('dimension');
  const levels = o['levels'];
  if (!Array.isArray(levels) || !levels.length || levels.length > 20) return no('levels');
  if (levels.some(l => typeof l !== 'string' || !LEVEL.test(l)) || new Set(levels).size !== levels.length) return no('levels');
  const cellsIn = o['cells'];
  if (!Array.isArray(cellsIn) || !cellsIn.length || cellsIn.length > L.maxCells) return no('cells');
  const cells: BlueprintCell[] = [];
  const seen = new Set<string>();
  for (const [i, x] of cellsIn.entries()) {
    const c = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const at = `cells/${String(i)}/`;
    if (typeof c['outcomeId'] !== 'string' || !OUTCOME.test(c['outcomeId'])) return no(`${at}outcomeId`);
    if (typeof c['level'] !== 'string' || !(levels as string[]).includes(c['level'])) return no(`${at}level`);
    const n = c['count'];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > L.maxCount) return no(`${at}count`);
    const key = `${c['outcomeId']}|${c['level']}`;
    if (seen.has(key)) return no(`${at}level`);
    seen.add(key);
    cells.push({ outcomeId: c['outcomeId'], level: c['level'], count: n });
  }
  if (cells.reduce((s, c) => s + c.count, 0) > L.maxVariantItems) return no('cells');
  const unitId = o['unitId'] === undefined || o['unitId'] === null ? null : o['unitId'];
  if (unitId !== null && (typeof unitId !== 'string' || !UNIT.test(unitId))) return no('unitId');
  return { ok: true, value: { dimension, levels: levels as string[], cells, unitId } };
}

/** The family that stands for an item (its own id when it has none): a variant holds one item of a family. */
export const familyOf = (b: BankItem): string => b.item.family ?? `#${b.item.id}`;

/** The active items of the bank that satisfy a cell: they show its outcome at its level. */
export const candidatesFor = (cell: BlueprintCell, dimension: string, bank: readonly BankItem[]): BankItem[] =>
  bank.filter(
    b => b.item.status === 'active' && b.content.outcomes.includes(cell.outcomeId) && levelOf(b.content, dimension) === cell.level,
  );

/** Places to fill: a cell's (or a part of a cell's) count, from its candidates. */
interface Slot {
  readonly cell: number;
  readonly count: number;
  readonly candidates: readonly BankItem[];
}

/**
 * Which family fills which place of which slot: a maximum bipartite matching (slots, each with its count of places ↔ the
 * bank's isomorph families, each used once in a variant) by augmenting paths (Ford–Fulkerson on unit capacities). With
 * `rng` the slots' and families' orders are shuffled; within a family the item is drawn by the same generator from the
 * slot's own candidates. `unfilled` per slot: the places no matching can fill.
 */
function matchSlots(slots: readonly Slot[], rng: Rng | null): { picks: { cell: number; item: BankItem }[]; unfilled: number[] } {
  const order = <T>(xs: readonly T[]): T[] => (rng ? shuffled(xs, rng) : [...xs]);
  // each slot's candidates grouped by family, in the generator's order
  const bySlot = slots.map(slot => {
    const groups = new Map<string, BankItem[]>();
    for (const item of slot.candidates) groups.set(familyOf(item), [...(groups.get(familyOf(item)) ?? []), item]);
    return { families: order([...groups.keys()].sort()), groups };
  });
  const owner = new Map<string, number>(); // family → the slot it fills
  const filled = slots.map(() => 0);
  const augment = (k: number, seen: Set<string>): boolean => {
    for (const f of (bySlot[k] as (typeof bySlot)[number]).families) {
      if (seen.has(f)) continue;
      seen.add(f);
      const was = owner.get(f);
      if (was === undefined || augment(was, seen)) {
        owner.set(f, k);
        return true;
      }
    }
    return false;
  };
  for (const k of order(slots.map((_, i) => i)))
    for (let n = 0; n < (slots[k] as Slot).count; n++) {
      if (!augment(k, new Set())) break;
      filled[k] = (filled[k] ?? 0) + 1;
    }
  const picks: { cell: number; item: BankItem }[] = [];
  for (const [f, k] of [...owner].sort((x, y) => x[0].localeCompare(y[0]))) {
    const items = [...((bySlot[k] as (typeof bySlot)[number]).groups.get(f) ?? [])].sort((x, y) => x.item.id.localeCompare(y.item.id));
    picks.push({ cell: (slots[k] as Slot).cell, item: items[rng ? rng.below(items.length) : 0] as BankItem });
  }
  return { picks, unfilled: slots.map((c, k) => c.count - (filled[k] ?? 0)) };
}

/**
 * Which family fills which place of which cell: a maximum bipartite matching (cells, each with its count of places ↔ the
 * bank's isomorph families, each used once in a variant) by augmenting paths (Ford–Fulkerson on unit capacities). A greedy
 * fill can spend a family two cells share on the cell that did not need it; the matching takes it back along an augmenting
 * path, so every cell is filled whenever the bank can fill the blueprint at all (Hall's condition across cells, which a
 * count of families per cell does not see). With `rng` the cells' and families' orders are shuffled, so each seed finds
 * its own filling and the same seed the same one; within a family the item is drawn by the same generator. `unfilled` per
 * cell: the places no matching can fill (0 everywhere when the bank can fill the blueprint).
 */
export function matchCells(
  b: Blueprint,
  bank: readonly BankItem[],
  rng: Rng | null,
): { picks: { cell: number; item: BankItem }[]; unfilled: number[] } {
  return matchSlots(
    b.cells.map((cell, k) => ({ cell: k, count: cell.count, candidates: candidatesFor(cell, b.dimension, bank) })),
    rng,
  );
}

/** A cell's share of the common total: how many of its places carry items of a points value, from how many families. */
export interface MarksShare {
  readonly points: number;
  readonly count: number;
  readonly families: number;
}

/** The marks every variant carries (S2-R2-03): per cell (in the blueprint's order) its shares, and their total. */
export interface MarksPlan {
  readonly cells: readonly (readonly MarksShare[])[];
  readonly total: number;
}

const planOf = (cells: MarksShare[][]): MarksPlan => ({
  cells,
  total: cells.reduce((s, c) => s + c.reduce((t, x) => t + x.points * x.count, 0), 0),
});

/** Per points value, the families of a cell's candidates that have an item worth it. */
function familiesByPoints(cell: BlueprintCell, dimension: string, bank: readonly BankItem[]): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  for (const c of candidatesFor(cell, dimension, bank))
    out.set(c.content.points, (out.get(c.content.points) ?? new Set()).add(familyOf(c)));
  return out;
}

/**
 * The marks every variant of an exam carries (review S2-R2-03): per cell, how many of its places take an item of each
 * points value. Every variant is drawn to the same plan, so all carry the same total — and the same marks per cell, so an
 * outcome weighs alike in every paper — whatever mix of 1-, 2- and 3-mark items the bank's cells hold.
 *
 * The plan gives each cell the mix that leaves the most different papers: each place in turn goes to the points value whose
 * families gain the most choices (log C(families, count), which is concave, so the greedy mix is the best one per cell);
 * on a tie the value with more families, then the smaller. When that plan cannot be filled as a whole (cells that share
 * families), the plan is read off a filling of the grid itself, which exists whenever the bank can fill the blueprint.
 * Null: the bank cannot fill the blueprint at all.
 */
export function marksPlan(b: Blueprint, bank: readonly BankItem[]): MarksPlan | null {
  const by = b.cells.map(cell => familiesByPoints(cell, b.dimension, bank));
  const wanted = b.cells.map((cell, k) => {
    const classes = [...(by[k] as Map<number, Set<string>>)]
      .map(([points, f]) => ({ points, families: f.size, count: 0 }))
      .sort((x, y) => y.families - x.families || x.points - y.points);
    for (let n = 0; n < cell.count; n++) {
      let best: (typeof classes)[number] | null = null;
      let bestGain = -Infinity;
      for (const c of classes) {
        if (c.count >= c.families) continue;
        const gain = Math.log((c.families - c.count) / (c.count + 1));
        if (gain > bestGain + 1e-12) {
          best = c;
          bestGain = gain;
        }
      }
      if (!best) break;
      best.count++;
    }
    return classes.filter(c => c.count > 0).sort((x, y) => x.points - y.points);
  });
  const plan = planOf(wanted);
  if (matchShares(b, bank, plan, null).unfilled.every(n => n === 0)) return plan;
  const any = matchCells(b, bank, null);
  if (any.unfilled.some(n => n > 0)) return null;
  return planOf(
    b.cells.map((_, k) => {
      const n = new Map<number, number>();
      for (const p of any.picks) if (p.cell === k) n.set(p.item.content.points, (n.get(p.item.content.points) ?? 0) + 1);
      return [...n]
        .map(([points, count]) => ({ points, count, families: (by[k] as Map<number, Set<string>>).get(points)?.size ?? 0 }))
        .sort((x, y) => x.points - y.points);
    }),
  );
}

/**
 * A filling of the grid to a marks plan: the same matching as `matchCells`, each cell's places split by the plan's points
 * values, each part filled from the candidates worth that much. `unfilled` per cell.
 */
export function matchShares(
  b: Blueprint,
  bank: readonly BankItem[],
  plan: MarksPlan,
  rng: Rng | null,
): { picks: { cell: number; item: BankItem }[]; unfilled: number[] } {
  const slots: Slot[] = [];
  for (const [k, cell] of b.cells.entries()) {
    const candidates = candidatesFor(cell, b.dimension, bank);
    for (const share of plan.cells[k] ?? [])
      slots.push({ cell: k, count: share.count, candidates: candidates.filter(c => c.content.points === share.points) });
    // a cell the plan does not fill whole (none of its places planned) shows as unfilled
    const planned = (plan.cells[k] ?? []).reduce((s, x) => s + x.count, 0);
    if (planned < cell.count) slots.push({ cell: k, count: cell.count - planned, candidates: [] });
  }
  const m = matchSlots(slots, rng);
  const unfilled = b.cells.map(() => 0);
  for (const [i, slot] of slots.entries()) unfilled[slot.cell] = (unfilled[slot.cell] ?? 0) + (m.unfilled[i] ?? 0);
  return { picks: m.picks, unfilled };
}

export interface CellCheck {
  readonly outcomeId: string;
  readonly level: string;
  readonly count: number;
  /** items that satisfy it */
  readonly available: number;
  /** their isomorph families (a variant takes one item of each) */
  readonly families: number;
  /** the families it needs: its count, and one more so that variants can differ when more than one is wanted */
  readonly needed: number;
  /** how many families it lacks */
  readonly short: number;
  /** how many of its places no variant can fill: the families it could use are needed by other cells (S2-01) */
  readonly unfilled: number;
  /** its share of the marks every variant carries (S2-R2-03): how many places take items of each points value */
  readonly points: readonly MarksShare[];
}

/**
 * The grid view: each cell with what it needs and what the bank has, and its share of the marks every variant carries.
 * `complete`: every cell can be filled once (variants can be drawn); `distinct`: every cell has a family to spare, also
 * within the points values its share takes, so the variants of `variants` learners need not all be alike; `total`: the
 * marks every variant carries (null while the bank cannot fill the blueprint).
 */
export function checkBlueprint(
  b: Blueprint,
  bank: readonly BankItem[],
  variants: number,
): { cells: CellCheck[]; complete: boolean; distinct: boolean; total: number | null } {
  const { unfilled } = matchCells(b, bank, null);
  const plan = marksPlan(b, bank);
  const cells = b.cells.map((cell, k) => {
    const c = candidatesFor(cell, b.dimension, bank);
    const families = new Set(c.map(familyOf)).size;
    const needed = cell.count + (variants > 1 ? 1 : 0);
    return {
      outcomeId: cell.outcomeId,
      level: cell.level,
      count: cell.count,
      available: c.length,
      families,
      needed,
      short: Math.max(0, needed - families),
      unfilled: unfilled[k] ?? 0,
      points: plan?.cells[k] ?? [],
    };
  });
  return {
    cells,
    complete: cells.every(c => c.unfilled === 0),
    distinct: cells.every(c => c.short === 0 && (variants <= 1 || c.points.some(x => x.families > x.count))),
    total: plan?.total ?? null,
  };
}
