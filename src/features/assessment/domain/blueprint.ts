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
  const order = <T>(xs: readonly T[]): T[] => (rng ? shuffled(xs, rng) : [...xs]);
  // each cell's candidates grouped by family, in the generator's order
  const byCell = b.cells.map(cell => {
    const groups = new Map<string, BankItem[]>();
    for (const item of candidatesFor(cell, b.dimension, bank)) groups.set(familyOf(item), [...(groups.get(familyOf(item)) ?? []), item]);
    return { families: order([...groups.keys()].sort()), groups };
  });
  const owner = new Map<string, number>(); // family → the cell it fills
  const filled = b.cells.map(() => 0);
  const augment = (k: number, seen: Set<string>): boolean => {
    for (const f of (byCell[k] as (typeof byCell)[number]).families) {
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
  for (const k of order(b.cells.map((_, i) => i)))
    for (let n = 0; n < (b.cells[k] as BlueprintCell).count; n++) {
      if (!augment(k, new Set())) break;
      filled[k] = (filled[k] ?? 0) + 1;
    }
  const picks: { cell: number; item: BankItem }[] = [];
  for (const [f, k] of [...owner].sort((x, y) => x[0].localeCompare(y[0]))) {
    const items = [...((byCell[k] as (typeof byCell)[number]).groups.get(f) ?? [])].sort((x, y) => x.item.id.localeCompare(y.item.id));
    picks.push({ cell: k, item: items[rng ? rng.below(items.length) : 0] as BankItem });
  }
  return { picks, unfilled: b.cells.map((c, k) => c.count - (filled[k] ?? 0)) };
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
}

/**
 * The grid view: each cell with what it needs and what the bank has. `complete`: every cell can be filled once (variants
 * can be drawn); `distinct`: every cell has a family to spare, so the variants of `variants` learners need not all be
 * alike.
 */
export function checkBlueprint(
  b: Blueprint,
  bank: readonly BankItem[],
  variants: number,
): { cells: CellCheck[]; complete: boolean; distinct: boolean } {
  const { unfilled } = matchCells(b, bank, null);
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
    };
  });
  return {
    cells,
    complete: cells.every(c => c.unfilled === 0),
    distinct: cells.every(c => c.short === 0),
  };
}
