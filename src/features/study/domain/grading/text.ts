/**
 * How typed answers are compared: the same normal form, small-typo tolerance and keyword check for every exercise type.
 */
import { textOf } from '../../../../kernel/text.ts';

/** Any answer value as text, the way the old UI's String(x) wrote it (nothing: ""). */
export const str = (x: unknown): string => (x == null ? '' : textOf(x));

/** The form answers are compared in: lower case, curly quotes straight, every run of spaces one space, no final ";". */

export const norm = (s: unknown): string =>
  str(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().replace(/;$/, '').trim();

/** Levenshtein distance (insert, delete, substitute: 1 each). */
export function levenshtein(a: string, b: string): number {
  const m = a.length,
    n = b.length;
  if (!m || !n) return m + n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n] ?? 0;
}

export interface LabelMatch {
  readonly ok: boolean;
  /** Right, but with a small typo (shown to the learner). */
  readonly typo?: true;
}

/** A typed name against a part's label and its accepted aliases; fuzzy: one small typo per ~7 letters (words of 4+). */
export function labelMatch(label: string, accept: readonly string[], given: unknown, fuzzy = true): LabelMatch {
  const v = norm(given);
  if (!v) return { ok: false };
  const alts = [label, ...accept].map(norm);
  if (alts.includes(v)) return { ok: true };
  if (fuzzy)
    for (const a of alts) if (a.length >= 4 && levenshtein(a, v) <= Math.max(1, Math.floor(a.length / 7))) return { ok: true, typo: true };
  return { ok: false };
}

/** The keywords a written answer leaves out (case and spacing do not matter). */
export const missingKeywords = (keywords: readonly string[], text: string): string[] => {
  const t = text.toLowerCase().replace(/\s+/g, ' ');
  return keywords.filter(k => !t.includes(k.toLowerCase().replace(/\s+/g, ' ')));
};

/** The blanks of a cloze text "… [[a|b]] …": each blank's accepted answers. */
export const clozeBlanks = (text: string): string[][] =>
  text
    .split(/\[\[(.+?)\]\]/g)
    .filter((_, i) => i % 2 === 1)
    .map(p => p.split('|').map(s => s.trim()));

/**
 * A cloze's groups of blanks whose answers may come in any order (`anyOrder`: lists of 0-based blank indices, e.g.
 * [[0, 1, 2]] for "a nucleotide = [[sugar]] + [[base]] + [[phosphate]]"). Only well-formed groups are kept: whole
 * indices of blanks that exist, at least two per group, no blank in two groups (the pack check reports the rest).
 */
export const clozeGroups = (anyOrder: unknown, blanks: number): number[][] => {
  if (!Array.isArray(anyOrder)) return [];
  const seen = new Set<number>(),
    out: number[][] = [];
  for (const g of anyOrder as unknown[]) {
    if (!Array.isArray(g)) continue;
    const ix = [...new Set(g as unknown[])].filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < blanks);
    if (ix.length !== g.length || ix.length < 2 || ix.some(i => seen.has(i))) continue;
    for (const i of ix) seen.add(i);
    out.push(ix);
  }
  return out;
};
