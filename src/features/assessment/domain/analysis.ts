/**
 * Item analysis of a marked exam (plan S1-MARK, docs/adr/089), classical test theory. Pure: no store, no clock. Figures
 * are whole thousandths (no float is kept).
 *
 *  · Difficulty (p-value): an item's mean points ÷ its points, over the scripts that had it.
 *  · Discrimination: the point-biserial correlation of the item's score with the rest of the paper (the paper's result
 *    without the item, as a fraction, since variants may differ in points), and upper − lower: the item's p in the top
 *    27 % of its takers by result minus in the bottom 27 %.
 *  · A choice item's options: how often each was chosen, overall and in the upper and lower groups.
 *  · Flags for the bank (a person decides what they mean): too easy, too hard, negative or low discrimination, a wrong
 *    option nobody chose.
 *  · The variants compared: each one's mean result.
 *  · Nothing is shown for a group smaller than MIN_GROUP (an item's takers, a variant's learners, the whole exam).
 */
import {
  ANALYSIS_THRESHOLDS as T,
  MIN_GROUP,
  type ItemFlag,
  type ItemStat,
  type OptionStat,
  type VariantStat,
} from '../../../contracts/marking.ts';
import type { ItemKind } from '../../../contracts/exams.ts';

/** An item as one script had it: its points, and a choice item's options chosen (indexes in the version). */
export interface TakenItem {
  readonly itemId: string;
  readonly version: number;
  readonly kind: ItemKind;
  readonly outcomeId: string;
  readonly level: string;
  readonly difficulty: number;
  readonly points: number;
  readonly max: number;
  /** a choice item: the options of the version (how many) and its right ones */
  readonly options: number;
  readonly right: readonly number[];
  readonly chosen: readonly number[];
}

export interface TakenScript {
  readonly variantId: string | null;
  readonly items: readonly TakenItem[];
}

const milli = (x: number): number => Math.round(x * 1000);
const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);

/** Pearson's correlation (the point-biserial when one side is right or wrong); null when either side does not vary. */
export function correlation(xs: readonly number[], ys: readonly number[]): number | null {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0,
    sxx = 0,
    syy = 0;
  xs.forEach((x, i) => {
    const y = ys[i] as number;
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  });
  if (sxx < 1e-12 || syy < 1e-12) return null;
  return sxy / Math.sqrt(sxx * syy);
}

const fractionOf = (s: TakenScript): number => {
  const max = s.items.reduce((a, i) => a + i.max, 0);
  return max > 0 ? s.items.reduce((a, i) => a + i.points, 0) / max : 0;
};

/** How many of a group make its upper or lower 27 % (at least one). */
export const tail = (n: number): number => Math.max(1, Math.ceil(n * 0.27));

export function flagsOf(s: Pick<ItemStat, 'p' | 'pointBiserial' | 'options' | 'kind'>): ItemFlag[] {
  const out: ItemFlag[] = [];
  if (s.p !== null && s.p > T.easy) out.push('too_easy');
  if (s.p !== null && s.p < T.hard) out.push('too_hard');
  if (s.pointBiserial !== null && s.pointBiserial < 0) out.push('negative_discrimination');
  else if (s.pointBiserial !== null && s.pointBiserial < T.lowDiscrimination) out.push('low_discrimination');
  if (s.kind === 'choice' && s.options.some(o => !o.key && o.chosen === 0)) out.push('distractor_unused');
  return out;
}

/** The analysis of the scripts: each item's figures and flags (by item, then version), and each variant's mean. */
export function analyse(
  scripts: readonly TakenScript[],
  variants: readonly { readonly id: string; readonly number: number; readonly difficulty: number }[],
): { suppressed: boolean; items: ItemStat[]; variants: VariantStat[] } {
  const suppressed = scripts.length < MIN_GROUP;
  const byItem = new Map<string, { item: TakenItem; script: TakenScript }[]>();
  for (const s of scripts)
    for (const i of s.items) {
      const key = `${i.itemId}@${String(i.version)}`;
      byItem.set(key, [...(byItem.get(key) ?? []), { item: i, script: s }]);
    }
  const items: ItemStat[] = [];
  for (const takers of byItem.values()) {
    const first = (takers[0] as { item: TakenItem }).item;
    const n = takers.length;
    const hidden = suppressed || n < MIN_GROUP;
    const x = takers.map(t => (t.item.max > 0 ? t.item.points / t.item.max : 0));
    const rest = takers.map(t => {
      const max = t.script.items.reduce((a, i) => a + i.max, 0) - t.item.max;
      return max > 0 ? (t.script.items.reduce((a, i) => a + i.points, 0) - t.item.points) / max : 0;
    });
    const ranked = takers.map((t, k) => ({ t, k, f: fractionOf(t.script) })).sort((a, b) => b.f - a.f || a.k - b.k);
    const m = tail(n);
    const upper = ranked.slice(0, m);
    const lower = ranked.slice(-m);
    const pOf = (g: typeof ranked): number => mean(g.map(r => x[r.k] as number));
    const r = correlation(x, rest);
    const options: OptionStat[] =
      first.kind === 'choice'
        ? Array.from({ length: first.options }, (_, option) => ({
            option,
            key: first.right.includes(option),
            chosen: takers.filter(t => t.item.chosen.includes(option)).length,
            upper: upper.filter(u => u.t.item.chosen.includes(option)).length,
            lower: lower.filter(u => u.t.item.chosen.includes(option)).length,
          }))
        : [];
    const stat: ItemStat = {
      itemId: first.itemId,
      version: first.version,
      kind: first.kind,
      outcomeId: first.outcomeId,
      level: first.level,
      difficulty: first.difficulty,
      n,
      suppressed: hidden,
      p: hidden ? null : milli(mean(x)),
      pointBiserial: hidden || r === null ? null : milli(r),
      upperLower: hidden ? null : milli(pOf(upper) - pOf(lower)),
      options: hidden ? [] : options,
      flags: [],
    };
    items.push({ ...stat, flags: hidden ? [] : flagsOf(stat) });
  }
  items.sort((a, b) => a.itemId.localeCompare(b.itemId) || a.version - b.version);
  const vstats: VariantStat[] = variants.map(v => {
    const mine = scripts.filter(s => s.variantId === v.id);
    const hidden = suppressed || mine.length < MIN_GROUP;
    return {
      variantId: v.id,
      number: v.number,
      n: mine.length,
      suppressed: hidden,
      mean: hidden ? null : milli(mean(mine.map(fractionOf))),
      difficulty: v.difficulty,
    };
  });
  return { suppressed, items, variants: vstats };
}
