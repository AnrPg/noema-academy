/**
 * The blueprint of an exam (plan S1-ASM, docs/adr/087) as a Specification: a grid of outcomes × levels with the number of
 * items each cell needs, the items of the bank that satisfy a cell, and the check that reports the cells the bank cannot
 * fill. Pure.
 */
import { DEFAULT_LEVEL_DIMENSION, EXAM_LIMITS as L, type BankItem, type Blueprint, type BlueprintCell } from '../../../contracts/exams.ts';
import { levelOf } from './items.ts';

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
  const cells = b.cells.map(cell => {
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
    };
  });
  return {
    cells,
    complete: cells.every(c => c.families >= c.count),
    distinct: cells.every(c => c.short === 0),
  };
}
