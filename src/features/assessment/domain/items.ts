/**
 * Items of the bank (plan S1-ASM, docs/adr/087): what makes an item's content, and how a parametric item reads with a
 * variant's values. Pure. A refusal names the rule (EXAM_RULES) and the path of the field.
 */
import {
  EXAM_LIMITS as L,
  FAMILY_PATTERN,
  ITEM_KINDS,
  PARAM_NAME_PATTERN,
  TAG_PATTERN,
  type ItemContent,
  type ItemParam,
} from '../../../contracts/exams.ts';
import type { OutcomeLevel } from '../../../contracts/planning.ts';

export type Cleaned<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly path: string };

const halves = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Number.isInteger(n * 2);
const PLACEHOLDER = /\{\{([a-z][a-z0-9_]{0,23})\}\}/g;
const OUTCOME = /^lo_[A-Za-z0-9_-]{6,64}$/;
const LEVEL = /^[A-Za-z0-9_.:-]{1,80}$/;
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v : null);

class Bad extends Error {
  readonly path: string;
  constructor(path: string) {
    super(path);
    this.path = path;
  }
}
const bad = (path: string): never => {
  throw new Bad(path);
};

/** The parameters a stem names ({{a}} …), each once, in order. */
export const placeholdersOf = (stem: string): string[] => [...new Set([...stem.matchAll(PLACEHOLDER)].map(m => m[1] ?? ''))];

/**
 * An item's content as kept: its kind and stem, a choice's options (2–10) with the right ones as their indexes in `key`
 * ("0" or "1,3"), points in halves, one or more outcomes, a level per dimension, a difficulty 1–5, and a parametric item's
 * parameters — every {{name}} of the stem declared, every declared one used, each with whole-number bounds and a step.
 */
export function cleanContent(v: unknown): Cleaned<ItemContent> {
  try {
    if (!v || typeof v !== 'object') return bad('');
    const o = v as Record<string, unknown>;
    const kind = ITEM_KINDS.find(k => k === o['kind']) ?? bad('kind');
    const stem = text(o['stem'], L.maxStem) ?? bad('stem');
    const options = Array.isArray(o['options']) ? (o['options'] as unknown[]) : o['options'] === undefined ? [] : bad('options');
    const opts = options.map((x, i) => text(x, L.maxOption) ?? bad(`options/${String(i)}`));
    const key = o['key'] === undefined ? '' : typeof o['key'] === 'string' && o['key'].length <= L.maxKey ? o['key'] : bad('key');
    if (kind === 'choice') {
      if (opts.length < 2 || opts.length > L.maxOptions) bad('options');
      const right = key.split(',').map(s => s.trim());
      if (!right.length || right.some(s => !/^\d+$/.test(s) || Number(s) >= opts.length) || new Set(right).size !== right.length)
        bad('key');
    } else if (opts.length) bad('options');
    const pts = o['points'];
    const points = halves(pts) && pts > 0 && pts <= 100 ? pts : bad('points');
    const outcomes = Array.isArray(o['outcomes']) ? (o['outcomes'] as unknown[]) : bad('outcomes');
    if (!outcomes.length || outcomes.length > L.maxOutcomesPerItem) bad('outcomes');
    const outs = outcomes.map((x, i) => (typeof x === 'string' && OUTCOME.test(x) ? x : bad(`outcomes/${String(i)}`)));
    if (new Set(outs).size !== outs.length) bad('outcomes');
    const levelsIn = Array.isArray(o['levels']) ? (o['levels'] as unknown[]) : bad('levels');
    if (!levelsIn.length || levelsIn.length > 6) bad('levels');
    const levels: OutcomeLevel[] = levelsIn.map((x, i) => {
      const l = (x && typeof x === 'object' ? x : bad(`levels/${String(i)}`)) as Record<string, unknown>;
      const dimension =
        typeof l['dimension'] === 'string' && LEVEL.test(l['dimension']) ? l['dimension'] : bad(`levels/${String(i)}/dimension`);
      const value = typeof l['value'] === 'string' && LEVEL.test(l['value']) ? l['value'] : bad(`levels/${String(i)}/value`);
      return { dimension, value };
    });
    if (new Set(levels.map(l => l.dimension)).size !== levels.length) bad('levels');
    const d = o['difficulty'];
    const difficulty = typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 5 ? d : bad('difficulty');
    const paramsIn = o['params'] === undefined ? [] : Array.isArray(o['params']) ? (o['params'] as unknown[]) : bad('params');
    if (paramsIn.length > L.maxParams) bad('params');
    const params: ItemParam[] = paramsIn.map((x, i) => {
      const p = (x && typeof x === 'object' ? x : bad(`params/${String(i)}`)) as Record<string, unknown>;
      const at = `params/${String(i)}/`;
      const name = typeof p['name'] === 'string' && new RegExp(PARAM_NAME_PATTERN).test(p['name']) ? p['name'] : bad(`${at}name`);
      const whole = (k: string): number => {
        const n = p[k];
        return typeof n === 'number' && Number.isSafeInteger(n) ? n : bad(at + k);
      };
      const min = whole('min');
      const max = whole('max');
      const step = p['step'] === undefined ? 1 : whole('step');
      if (max < min) bad(`${at}max`);
      if (step < 1 || (max - min) / step > 10_000) bad(`${at}step`);
      return { name, min, max, step };
    });
    const names = params.map(p => p.name);
    if (new Set(names).size !== names.length) bad('params');
    const used = placeholdersOf(stem);
    if (used.some(n => !names.includes(n))) bad('stem');
    if (names.some(n => !used.includes(n))) bad('params');
    const tagsIn = o['tags'] === undefined ? [] : Array.isArray(o['tags']) ? (o['tags'] as unknown[]) : bad('tags');
    if (tagsIn.length > L.maxTags) bad('tags');
    const tags = [
      ...new Set(tagsIn.map((x, i) => (typeof x === 'string' && new RegExp(TAG_PATTERN).test(x) ? x : bad(`tags/${String(i)}`)))),
    ];
    return { ok: true, value: { kind, stem, options: opts, key, points, outcomes: outs, levels, difficulty, params, tags } };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, path: e.path };
    throw e;
  }
}

/** A family as kept (null: none). */
export const cleanFamily = (v: unknown): string | null | undefined =>
  v === undefined || v === null ? null : typeof v === 'string' && new RegExp(FAMILY_PATTERN).test(v) ? v : undefined;

/** A stem (or a key) with a variant's values in place of its {{name}}s. */
export const withValues = (text: string, values: Readonly<Record<string, number>>): string =>
  text.replace(PLACEHOLDER, (all, name: string) => (name in values ? String(values[name]) : all));

/** The value of a parameter a draw picks: min + step × k for k from the generator. */
export const valueOf = (p: ItemParam, pick: (n: number) => number): number =>
  p.min + p.step * pick(Math.floor((p.max - p.min) / p.step) + 1);

/** An item's level along a dimension (null: not placed on it). */
export const levelOf = (c: Pick<ItemContent, 'levels'>, dimension: string): string | null =>
  c.levels.find(l => l.dimension === dimension)?.value ?? null;
