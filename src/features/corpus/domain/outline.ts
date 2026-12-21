/**
 * The outline of an indexed source, built from its stored chunks (their heading paths and pages), with no model: the cheap
 * structural survey of a book (docs/CORPUS_ROADMAP.md §3). Also the page arithmetic the gates share.
 */
import type { PageRange } from './corpus.ts';

/** what the index keeps of a chunk without its text */
export interface Head {
  readonly ord: number;
  readonly pageFrom: number;
  readonly pageTo: number;
  /** the heading path, outermost first, joined by " › " */
  readonly heading: string;
}

export interface OutlineEntry {
  /** 1 = outermost */
  readonly level: number;
  readonly title: string;
  readonly chunks: readonly [number, number];
  readonly pages: readonly [number, number];
}

const SEP = ' › ';
const BEFORE = '(before the first heading)';

/** Every heading of the source down to `depth`, in order, each with its chunk and page range. */
export function outlineOf(heads: readonly Head[], depth = 2): OutlineEntry[] {
  const out: { level: number; title: string; a: number; b: number; pa: number; pb: number }[] = [];
  const open: ({ level: number; title: string; a: number; b: number; pa: number; pb: number } | undefined)[] = [];
  for (const h of heads) {
    const path = h.heading ? h.heading.split(SEP) : [BEFORE];
    for (let l = 0; l < Math.min(depth, path.length); l++) {
      const key = path.slice(0, l + 1).join(SEP);
      const cur = open[l];
      if (cur && cur.title === key && cur.b === h.ord - 1) {
        cur.b = h.ord;
        cur.pb = Math.max(cur.pb, h.pageTo);
        continue;
      }
      const e = { level: l + 1, title: key, a: h.ord, b: h.ord, pa: h.pageFrom, pb: h.pageTo };
      out.push(e);
      open[l] = e;
      open.length = l + 1;
    }
    open.length = Math.min(open.length, path.length);
  }
  return out.map(e => ({
    level: e.level,
    title: e.title.split(SEP).pop() ?? e.title,
    chunks: [e.a, e.b] as const,
    pages: [e.pa, e.pb] as const,
  }));
}

/** "Chapter 2 · chunks 4–9 · pp. 4–5" lines, indented by level. */
export const outlineLine = (e: OutlineEntry): string =>
  `${'  '.repeat(e.level - 1)}${e.title} · chunks ${span(e.chunks)} · pp. ${span(e.pages)}`;
const span = (r: readonly [number, number]): string => (r[0] === r[1] ? String(r[0]) : `${String(r[0])}–${String(r[1])}`);

/* ---------- pages ---------- */

/** the pages that carry text (some chunk reaches them) */
export function textPages(heads: readonly Head[]): Set<number> {
  const s = new Set<number>();
  for (const h of heads) for (let p = h.pageFrom; p <= h.pageTo; p++) s.add(p);
  return s;
}
/** the pages of some chunks */
export function pagesOfChunks(heads: readonly Head[], ords: ReadonlySet<number>): Set<number> {
  const s = new Set<number>();
  for (const h of heads) if (ords.has(h.ord)) for (let p = h.pageFrom; p <= h.pageTo; p++) s.add(p);
  return s;
}
/** the chunks that touch some pages (ranges) */
export function chunksInRanges(heads: readonly Head[], ranges: readonly PageRange[] | null): Set<number> {
  const s = new Set<number>();
  for (const h of heads) if (!ranges || ranges.some(r => h.pageTo >= r.from && h.pageFrom <= r.to)) s.add(h.ord);
  return s;
}
export function rangeSet(ranges: readonly PageRange[]): Set<number> {
  const s = new Set<number>();
  for (const r of ranges) for (let p = r.from; p <= r.to && p - r.from < 100_000; p++) s.add(p);
  return s;
}
/** sorted numbers → ranges */
export function toRanges(ns: Iterable<number>): PageRange[] {
  const s = [...new Set(ns)].sort((a, b) => a - b);
  const out: PageRange[] = [];
  for (const n of s) {
    const last = out[out.length - 1];
    if (last && n === last.to + 1) out[out.length - 1] = { from: last.from, to: n };
    else out.push({ from: n, to: n });
  }
  return out;
}
export const rangesText = (rs: readonly PageRange[], max = 12): string =>
  rs
    .slice(0, max)
    .map(r => (r.from === r.to ? String(r.from) : `${String(r.from)}–${String(r.to)}`))
    .join(', ') + (rs.length > max ? `, … (${String(rs.length - max)} more)` : '');

/** "0-14, 17" → chunk numbers (null: not chunk numbers) */
export function parseChunkSpan(spec: string, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const p = part.trim();
    if (!p) continue;
    const m = /^(\d+)\s*(?:[-–]\s*(\d+))?$/.exec(p);
    if (!m) return null;
    const a = Number(m[1]),
      b = Number(m[2] ?? m[1]);
    if (b < a || b > max) return null;
    for (let i = a; i <= b; i++) out.add(i);
  }
  return out.size ? out : null;
}
