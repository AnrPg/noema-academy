/**
 * 文A word linking (docs/BRIDGE.md §4): the one place that finds a dictionary's words in a page's text (formerly
 * engine/wordlink.js). A dictionary is a list of entries { k, forms?, case? } (a form may be several words: "data skew"); the
 * text is cut into words (letters, marks and digits; ' and - inside a word belong to it), every word is compared folded
 * (src/features/search/domain/fold.ts: accents, case, final sigma … do not matter; Arabic clitics, an English possessive and
 * a French elision too: readings()), and the longest entry that starts at a word wins.
 *
 *   tokenize(text) → [{ t, i, j }] · index(entries) → WordIndex · find(text, idx) → [{ i, j, entry, form }]
 *   mathRanges(text): the formulas KaTeX will draw (no word inside one is ever linked)
 *
 * Pure: the DOM part (wrapping the matches of a page) is ../ui/words.ts.
 */
import { textOf } from '../../../kernel/text.ts';
import { fold } from '../../search/domain/fold.ts';

const asText = (x: unknown): string => (x == null ? '' : textOf(x));

/* i18n-ignore-start */ // patterns and CSS selectors
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’\-‐][\p{L}\p{M}\p{N}]+)*/gu;
/** between the words of one entry: spaces only (never across a line or punctuation) */
const GAP = /^[ \t\u00a0]+$/;
/** Where words are never linked: code, maths, controls, links (but a glossary term's link, docs/GLOSSARY.md: its words keep
    their language help), the learner's own input, exercises (no answer may leak). */
export const SKIP =
  'code, pre, kbd, samp, .pre, .katex, .katex-display, svg, math, button, a:not(.glink), input, textarea, select, option, label, ' +
  '.diagram, .nw, .nw-rt, [data-nowl], .quickzone, .excard, .ex, .opts, .opt, .fb, .sectools, .secnav, .continue';
/* i18n-ignore-end */

/** a dictionary entry as the linker reads it (a bridge's entry has more) */
export interface WordEntry {
  readonly k: string;
  readonly forms?: readonly string[];
  /** matched only as written */
  readonly case?: boolean;
}
export interface Token {
  readonly t: string;
  readonly i: number;
  readonly j: number;
}
interface Candidate<E extends WordEntry> {
  readonly toks: readonly string[];
  readonly entry: E;
  readonly form: string;
}
export interface WordIndex<E extends WordEntry = WordEntry> {
  /** folded first word → the candidates, longest first */
  readonly first: ReadonlyMap<string, readonly Candidate<E>[]>;
  readonly size: number;
}
export interface WordMatch<E extends WordEntry = WordEntry> {
  readonly i: number;
  readonly j: number;
  readonly entry: E;
  /** the words as the text writes them */
  readonly form: string;
}

export { fold };

const AR = /^[\u0600-\u06FF]/;
/**
 * A folded word with the clitics Arabic writes onto it (و ف, then ب ل ك, then the article ال; لل = ل + ال) → the word, then
 * each shorter reading: "والجدول" → والجدول, الجدول, جدول; an English possessive → also without 's; a French elision
 * (l' d' j' m' n' s' t' c' qu' …) → also without it. Other words: the word alone. Entries are written without them.
 */
export function readings(f: string): string[] {
  if (/'s$/.test(f) && f.length > 3) return [f, f.slice(0, -2)]; // an English possessive: "today's" is a form of "today"
  const el = /^(?:l|d|j|m|n|s|t|c|qu|jusqu|lorsqu|puisqu)['’](.{2,})$/.exec(f); // a French elision: "l'hélicase" → hélicase
  if (el?.[1]) return [f, el[1]];
  if (!AR.test(f)) return [f];
  const out = [f],
    add = (w: string): void => {
      if (w.length >= 2 && !out.includes(w)) out.push(w);
    };
  for (const a of [f, ...(/^[وف]/.test(f) ? [f.slice(1)] : [])]) {
    add(a);
    for (const b of [a, ...(/^[بلك]/.test(a) ? [a.slice(1)] : [])]) {
      add(b);
      if (b.startsWith('ال')) add(b.slice(2));
      if (b.startsWith('لل')) add(b.slice(2));
    }
  }
  return out;
}

/** The delimiters of the page's KaTeX auto-render, in its order ($$…$$, \[…\], \(…\), $…$). */
const PAGE_MATH: readonly (readonly [string, string])[] = [
  ['$$', '$$'],
  ['\\[', '\\]'],
  ['\\(', '\\)'],
  ['$', '$'],
];
function endOfMath(right: string, s: string, from: number): number {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (depth <= 0 && s.startsWith(right, i)) return i;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
  }
  return -1;
}
/**
 * The formulas still written as TeX in a text, exactly as KaTeX's auto-render will find them (the closing delimiter outside
 * every {…}, a \x skipped; an unclosed one leaves the rest as text; mathRanges in src/features/study/ui/text.ts is the same)
 * → [[start, end)…]. KaTeX draws them a moment after the page: a word wrapped before that would cut the formula in two and
 * the learner would see its TeX, so no word inside one is ever linked.
 */
export function mathRanges(text: unknown): [number, number][] {
  const s = asText(text),
    out: [number, number][] = [];
  for (let at = 0; ;) {
    let open = -1,
      pair: readonly [string, string] | null = null;
    for (const d of PAGE_MATH) {
      const i = s.indexOf(d[0], at);
      if (i >= 0 && (open < 0 || i < open)) {
        open = i;
        pair = d;
      }
    }
    if (!pair) return out;
    const close = endOfMath(pair[1], s, open + pair[0].length);
    if (close < 0) return out;
    out.push([open, close + pair[1].length]);
    at = close + pair[1].length;
  }
}

/** the words of a text, with where each one is */
export function tokenize(text: unknown): Token[] {
  const s = asText(text);
  return [...s.matchAll(WORD)].map(m => ({ t: m[0], i: m.index, j: m.index + m[0].length }));
}

/** entries → the index find() reads (every form of an entry, its first word folded) */
export function index<E extends WordEntry>(entries: readonly E[] | null | undefined): WordIndex<E> {
  const first = new Map<string, Candidate<E>[]>();
  let size = 0;
  for (const entry of entries ?? []) {
    const forms = [...new Set([entry.k, ...(entry.forms ?? [])].filter(f => typeof f === 'string' && f.trim()))];
    for (const form of forms) {
      const toks = tokenize(form).map(x => (entry.case ? x.t : fold(x.t)));
      const head = toks[0];
      if (head === undefined) continue;
      const key = entry.case ? fold(head) : head;
      const list = first.get(key) ?? [];
      list.push({ toks, entry, form });
      first.set(key, list);
      size++;
    }
  }
  for (const list of first.values()) list.sort((a, b) => b.toks.length - a.toks.length);
  return { first, size };
}

/** Every match in a text, left to right, never overlapping; the longest entry that starts at a word wins. */
export function find<E extends WordEntry>(text: unknown, idx: WordIndex<E> | null | undefined): WordMatch<E>[] {
  const s = asText(text),
    out: WordMatch<E>[] = [];
  if (!idx?.size) return out;
  const toks = tokenize(s);
  const fits = (c: Candidate<E>, n: number, r: string): boolean => {
    if (n + c.toks.length > toks.length) return false;
    for (let q = 0; q < c.toks.length; q++) {
      const tk = toks[n + q] as Token,
        want = c.toks[q];
      if (q === 0) {
        if (c.entry.case ? tk.t !== want : r !== want) return false;
        continue;
      }
      const prev = toks[n + q - 1] as Token;
      if ((c.entry.case ? tk.t !== want : fold(tk.t) !== want) || !GAP.test(s.slice(prev.j, tk.i))) return false;
    }
    return true;
  };
  for (let n = 0; n < toks.length; n++) {
    const tok = toks[n] as Token;
    let hit: Candidate<E> | null = null;
    // the word as written first, then without its clitics (Arabic), its possessive or its elision
    for (const r of readings(fold(tok.t))) {
      hit = idx.first.get(r)?.find(c => fits(c, n, r)) ?? null;
      if (hit) break;
    }
    if (!hit) continue;
    const last = toks[n + hit.toks.length - 1] as Token;
    out.push({ i: tok.i, j: last.j, entry: hit.entry, form: s.slice(tok.i, last.j) });
    n += hit.toks.length - 1;
  }
  return out;
}
