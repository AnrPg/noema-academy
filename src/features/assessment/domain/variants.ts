/**
 * Variants of an exam (plan S1-ASM, docs/adr/087): a seeded generator with a Strategy per mode — `selection` chooses items
 * of the bank for each cell of the blueprint; `parametric` does the same and gives each parametric item its own values —
 * and the comparability report. Pure and deterministic: the same seed, blueprint and bank always give the same variant.
 *
 *  · Each cell gets its count of items, never two of one isomorph family (nor one item twice) in a variant.
 *  · Of `EXAM_LIMITS.draws` seeded draws the one whose mean difficulty is nearest the bank's (the mean of each cell's
 *    candidates, weighted by its count) is kept, so variants cluster around the same difficulty.
 *  · Each draw is a maximum matching of cells to families (`matchCells`), so it fills the grid whenever the bank can; a
 *    draw whose total points differ from the bank's usual total (`bankPoints`) loses to one that carries them (S2-09).
 *  · Items and a choice's options may be shuffled per variant; a variant keeps the version of each item it used.
 */
import {
  EXAM_LIMITS as L,
  type BankItem,
  type Blueprint,
  type Delivery,
  type Variant,
  type VariantItem,
} from '../../../contracts/exams.ts';
import { candidatesFor, matchCells } from './blueprint.ts';
import { valueOf } from './items.ts';
import { rankOf, rngOf, shuffled } from './seed.ts';

/** a mean difficulty in hundredths of a step */
const meanOf = (items: readonly { readonly difficulty: number }[]): number =>
  items.length ? Math.round((items.reduce((s, i) => s + i.difficulty, 0) * 100) / items.length) : 0;
const sumPoints = (items: readonly { readonly points: number }[]): number => items.reduce((s, i) => s + i.points, 0);

/** The difficulty the variants aim for: each cell's candidates' mean, weighted by the cell's count (hundredths). */
export function bankDifficulty(b: Blueprint, bank: readonly BankItem[]): number {
  let sum = 0;
  let n = 0;
  for (const cell of b.cells) {
    const c = candidatesFor(cell, b.dimension, bank);
    if (!c.length) continue;
    sum += (c.reduce((s, x) => s + x.content.difficulty, 0) / c.length) * cell.count;
    n += cell.count;
  }
  return n ? Math.round((sum * 100) / n) : 0;
}

/**
 * The points a variant aims for: per cell its count × the points most of its candidates carry (the smaller on a tie), so
 * variants that fill the same grid also carry the same total marks where the bank allows it (S2-09).
 */
export function bankPoints(b: Blueprint, bank: readonly BankItem[]): number {
  let total = 0;
  for (const cell of b.cells) {
    const n = new Map<number, number>();
    for (const c of candidatesFor(cell, b.dimension, bank)) n.set(c.content.points, (n.get(c.content.points) ?? 0) + 1);
    const [mode] = [...n].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0] ?? [0];
    total += mode * cell.count;
  }
  return total;
}

interface Chosen {
  readonly cell: number;
  readonly item: BankItem;
}

/**
 * One seeded draw: a pick for every cell (a maximum matching of cells to families, `matchCells`, in the seed's order), or
 * null when the bank cannot fill the blueprint, whatever the seed.
 */
function draw(seed: string, b: Blueprint, bank: readonly BankItem[]): Chosen[] | null {
  const m = matchCells(b, bank, rngOf(seed));
  if (m.unfilled.some(n => n > 0)) return null;
  return m.picks.sort((x, y) => x.cell - y.cell || x.item.item.id.localeCompare(y.item.item.id));
}

/**
 * A variant's items from a seed (the exam's seed and the learner or the seat): the draw nearest the bank's difficulty,
 * with its values, its options' order and its items' order. Null: the bank cannot fill every cell.
 */
export function drawVariant(
  seed: string,
  b: Blueprint,
  bank: readonly BankItem[],
  delivery: Pick<Delivery, 'mode' | 'shuffleItems' | 'shuffleOptions'>,
): VariantItem[] | null {
  const target = bankDifficulty(b, bank);
  const targetPoints = bankPoints(b, bank);
  let best: Chosen[] | null = null;
  let bestGap = Infinity;
  for (let k = 0; k < L.draws; k++) {
    // a matching is maximum whatever its order: when one draw cannot fill the grid, none can
    const d = draw(`${seed}#${String(k)}`, b, bank);
    if (!d) return null;
    // the total marks first (variants carry the same points where the bank allows), then the difficulty
    const gap =
      Math.abs(sumPoints(d.map(p => p.item.content)) - targetPoints) * 1_000_000 + Math.abs(meanOf(d.map(p => p.item.content)) - target);
    if (gap < bestGap) {
      best = d;
      bestGap = gap;
    }
    if (gap === 0) break;
  }
  if (!best) return null;
  const items = best.map(({ cell, item }): VariantItem => {
    const c = item.content;
    const values: Record<string, number> = {};
    const own = rngOf(`${seed}|values|${item.item.id}`);
    for (const p of c.params) values[p.name] = delivery.mode === 'parametric' ? valueOf(p, n => own.below(n)) : p.min;
    const order = c.options.map((_, i) => i);
    const cellOf = b.cells[cell] as Blueprint['cells'][number];
    return {
      itemId: item.item.id,
      version: item.item.version,
      outcomeId: cellOf.outcomeId,
      level: cellOf.level,
      difficulty: c.difficulty,
      points: c.points,
      family: item.item.family,
      values,
      order: delivery.shuffleOptions && c.kind === 'choice' ? shuffled(order, rngOf(`${seed}|options|${item.item.id}`)) : order,
    };
  });
  return delivery.shuffleItems ? shuffled(items, rngOf(`${seed}|order`)) : items;
}

/** The seed of a learner's variant (per learner) or of a seat's (per seat). */
export const variantSeed = (examSeed: string, who: { readonly learnerId: string } | { readonly seat: number }): string =>
  'learnerId' in who ? `${examSeed}|learner|${who.learnerId}` : `${examSeed}|seat|${String(who.seat)}`;

/** The learners in the seed's order (who sits where, per seat; who is asked first for the oral check). */
export const inSeedOrder = (examSeed: string, learners: readonly string[], what: string): string[] =>
  [...learners].sort((a, b) => rankOf(examSeed, `${what}|${a}`) - rankOf(examSeed, `${what}|${b}`) || a.localeCompare(b));

/** The learners the seed chooses for the short oral check: `percent` of them, rounded up (none when percent is 0). */
export const oralCheckFor = (examSeed: string, learners: readonly string[], percent: number): Set<string> =>
  new Set(inSeedOrder(examSeed, learners, 'check').slice(0, Math.ceil((learners.length * percent) / 100)));

/** The variant's difficulty and points from its items. */
export const totalsOf = (items: readonly VariantItem[]): { difficulty: number; points: number } => ({
  difficulty: meanOf(items),
  points: sumPoints(items),
});

/** Whether a variant fills every cell of the blueprint with exactly its count. */
export function cellsMatch(v: Pick<Variant, 'items'>, b: Blueprint): boolean {
  const n = new Map<string, number>();
  for (const i of v.items) n.set(`${i.outcomeId}|${i.level}`, (n.get(`${i.outcomeId}|${i.level}`) ?? 0) + 1);
  return n.size === b.cells.length && b.cells.every(c => n.get(`${c.outcomeId}|${c.level}`) === c.count);
}

/** The signature of a variant's content (the items and values it holds, in any order): two equal ones are the same paper. */
export const signatureOf = (v: Pick<Variant, 'items'>): string =>
  v.items
    .map(i => `${i.itemId}@${String(i.version)}${JSON.stringify(Object.entries(i.values).sort())}`)
    .sort()
    .join(',');

export interface Comparability {
  readonly spread: number;
  /** how far apart the variants' total points are: 0 when every variant carries the same marks (S2-09) */
  readonly pointsSpread: number;
  readonly tolerance: number;
  readonly cellsMatch: boolean;
  readonly comparable: boolean;
  /** how many different papers there are */
  readonly distinct: number;
}

/**
 * How far apart an exam's variants are: their difficulties' spread against the tolerance, whether their total points are
 * equal, and whether all fill the grid.
 */
export function comparability(
  variants: readonly Pick<Variant, 'items' | 'difficulty' | 'points'>[],
  b: Blueprint | null,
  tolerance: number,
): Comparability {
  const ds = variants.map(v => v.difficulty);
  const spread = ds.length ? Math.max(...ds) - Math.min(...ds) : 0;
  const ps = variants.map(v => v.points);
  const pointsSpread = ps.length ? Math.max(...ps) - Math.min(...ps) : 0;
  const match = b !== null && variants.every(v => cellsMatch(v, b));
  return {
    spread,
    pointsSpread,
    tolerance,
    cellsMatch: match,
    // raw scores compare only when every variant carries the same total marks
    comparable: match && spread <= tolerance && pointsSpread === 0,
    distinct: new Set(variants.map(signatureOf)).size,
  };
}
