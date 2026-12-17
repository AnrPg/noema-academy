/**
 * The chunker `c2` (ADR 007 §10): a source's pages → chunks of ~450 tokens that follow its structure. Deterministic and
 * pure, so the same file always gives the same chunks (the server runs it; the agent never chunks).
 *
 *   · a heading (Markdown "## 9.1 …", numbered "2.3 …", "Chapter 4", "Κεφάλαιο 4", "Глава 4", an all-capitals line) closes
 *     the chunk before it and becomes part of the heading path of the chunks after it ("Κεφάλαιο 4 › 4.2 Ροή");
 *   · whole paragraphs are packed up to TARGET characters, never over MAX: a paragraph that fits in MAX is never cut (the
 *     chunk before it closes early instead — a smaller whole chunk beats a broken paragraph); only a paragraph longer
 *     than MAX is split, at sentence ends;
 *   · the last sentences (≤ OVERLAP characters, ~10–20 % of a chunk) of the chunk before start the next one, inside the
 *     same section — dropped when they would push a whole paragraph over MAX;
 *   · every chunk keeps the pages it comes from, so a citation opens the original page.
 */
import type { SourcePage } from './pages.ts';

export const CHUNKER = 'c2';
/** the size a chunk is packed up to (characters, ≈ 450 tokens) */
export const TARGET = 1800;
/** never larger */
export const MAX = 3000;
/** a chunk shorter than this is not closed by a heading (it joins the next section instead) */
export const MIN = 350;
/** the overlap carried into the next chunk, at most */
export const OVERLAP = 360;

export interface Chunk {
  /** its place in the source, from 0 */
  readonly ord: number;
  readonly pageFrom: number;
  readonly pageTo: number;
  /** the heading path, outermost first, joined by " › " ('' before the first heading) */
  readonly heading: string;
  readonly text: string;
  readonly chars: number;
  /** ≈ tokens (characters / 4) */
  readonly tokens: number;
}

type Block = { kind: 'h'; level: number; text: string; page: number } | { kind: 'p'; text: string; page: number };

const WORD_HEAD =
  /^(chapter|part|section|unit|lesson|appendix|κεφάλαιο|κεφ\.|μέρος|ενότητα|μάθημα|παράρτημα|глава|часть|раздел|урок|приложение|kapitel|teil|abschnitt|lektion|anhang|chapitre|partie|leçon|annexe)\s+([0-9]+|[ivxlcdm]+|[α-ω]{1,3}'?)\b/iu;
/** a Markdown (ATX) heading: "## 9.1 Title", "### Ταχύτητα ###" */
const MD_HEAD = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/u;
/** a line that opens or closes a fenced code block (``` or ~~~): no heading is read inside one */
const FENCE = /^(`{3,}|~{3,})/u;
/** a line that is only a page number ("12", "- 12 -", "page 3 of 9", "σελ. 4"): dropped outside code */
const PAGE_LINE = /^\s*(\d{1,4}|-\s*\d{1,4}\s*-|page \d+( of \d+)?|σελ(ίδα|\.)\s*\d+)\s*$/iu;
const NUM_HEAD = /^(\d{1,2}(?:\.\d{1,3}){0,3})\.?\s+(\S.*)$/u;
const letters = (s: string): number => (s.match(/\p{L}/gu) ?? []).length;
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** A line that is a heading → its level (1 outermost), else 0. */
export function headingLevel(line: string): number {
  const s = line.trim();
  const md = MD_HEAD.exec(s);
  if (md) {
    const t = md[2] ?? '';
    // a figure's panel label marked as a heading by the conversion ("# (c) Coreceptor for …") is text, not a section
    if (/^\(?[a-z]\)\s/u.test(t)) return 0;
    return t.length <= 200 && letters(t) >= 2 ? (md[1] ?? '').length : 0;
  }
  if (s.length < 3 || s.length > 110 || letters(s) < 3) return 0;
  if (WORD_HEAD.test(s) && words(s) <= 14) return 1;
  const m = NUM_HEAD.exec(s);
  if (m) {
    const rest = m[2] ?? '';
    // "3 apples were …" is a sentence, "3.2 Flow control" a heading: a capital first, short, not ending like a sentence
    if (/^\p{Lu}/u.test(rest) && words(rest) <= 12 && !/[.,;:!?]$/.test(rest) && letters(rest) >= 3) return (m[1] ?? '').split('.').length;
  }
  // an all-capitals line in any cased script (ΕΙΣΑΓΩΓΗ, INTRODUCTION), short, not a sentence
  if (s === s.toUpperCase() && s !== s.toLowerCase() && words(s) <= 10 && !/[.,;:]$/.test(s) && letters(s) >= 4) return 2;
  return 0;
}

/** A heading line as it is shown in the heading path: Markdown's "#" marks dropped. */
export function headingText(line: string): string {
  const s = line.trim().replace(/\s+/g, ' ');
  const md = MD_HEAD.exec(s);
  return md ? (md[2] ?? '') : s;
}

/** The text of a page cleaned: line-end hyphenation joined, runs of spaces dropped (page-number lines go in blocks()). */
function clean(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/­/g, '')
    .replace(/(\p{Ll})-\n(\p{Ll})/gu, '$1$2')
    .replace(/[ \t ]+/g, ' ');
}

/**
 * Pages → headings and paragraphs (a paragraph ends at a blank line or a heading). A fenced code block (``` or ~~~, open
 * across pages too) is one paragraph whatever it holds: its "# comment" lines are not headings, its blank lines and
 * number-only lines are kept.
 */
function blocks(pages: readonly SourcePage[]): Block[] {
  const out: Block[] = [];
  let fence = '';
  for (const p of pages) {
    let para: string[] = [];
    const flush = (): void => {
      const t = para.join(' ').replace(/\s+/g, ' ').trim();
      if (t) out.push({ kind: 'p', text: t, page: p.n });
      para = [];
    };
    for (const line of clean(p.text).split('\n')) {
      const l = line.trim();
      const f = FENCE.exec(l)?.[1];
      if (fence) {
        // inside a code block: everything is text until the fence that closes it (same mark, at least as long)
        if (l) para.push(l);
        if (f && f[0] === fence[0] && f.length >= fence.length && l === f) {
          fence = '';
          flush();
        }
        continue;
      }
      if (f) {
        flush();
        fence = f;
        para.push(l);
        continue;
      }
      if (PAGE_LINE.test(l)) continue;
      if (!l) {
        flush();
        continue;
      }
      const lv = headingLevel(l);
      if (lv) {
        flush();
        out.push({ kind: 'h', level: lv, text: headingText(l), page: p.n });
      } else para.push(l);
    }
    flush();
  }
  return out;
}

/** A paragraph → sentences (". ", "? ", "! ", Greek ";", "…"), each ≤ MAX (a longer one is cut at a space). */
export function sentences(text: string): string[] {
  const parts = text.split(/(?<=[.!?;;…])\s+(?=[\p{Lu}\p{N}"«“(\[])/u).filter(Boolean);
  const out: string[] = [];
  for (const s of parts) {
    let rest = s;
    while (rest.length > MAX) {
      const cut = rest.lastIndexOf(' ', MAX);
      const at = cut > MAX / 2 ? cut : MAX;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

/** The pages of a source → its chunks. */
export function chunkPages(pages: readonly SourcePage[]): Chunk[] {
  const out: Chunk[] = [];
  const path: { level: number; text: string }[] = [];
  let buf: { text: string; page: number }[] = [],
    len = 0,
    fresh = 0,
    heading = '';
  const pathText = (): string => path.map(h => h.text).join(' › ');
  const close = (carry: boolean): void => {
    if (!buf.length) return;
    const text = buf.map(b => b.text).join(' ');
    const pagesOf = buf.map(b => b.page);
    out.push({
      ord: out.length,
      pageFrom: Math.min(...pagesOf),
      pageTo: Math.max(...pagesOf),
      heading,
      text,
      chars: text.length,
      tokens: Math.ceil(text.length / 4),
    });
    // the overlap: the last sentences of the chunk, across its paragraphs (or the sentences of a long one), as many as fit
    // in OVERLAP, each with its own page — never the whole chunk
    const tail: { text: string; page: number }[] = [];
    let n = -1;
    if (carry) {
      outer: for (let b = buf.length - 1; b >= 0; b--) {
        const e = buf[b];
        if (!e) break;
        const ss = sentences(e.text);
        for (let i = ss.length - 1; i >= 0; i--) {
          const x = ss[i] ?? '';
          if (n + 1 + x.length > OVERLAP) break outer;
          n += 1 + x.length;
          const head = tail[0];
          // sentences of one paragraph stay one entry, so the next chunk reads them as they were written
          if (head && i < ss.length - 1) head.text = `${x} ${head.text}`;
          else tail.unshift({ text: x, page: e.page });
        }
      }
    }
    buf = tail.length && n < text.length ? tail : [];
    len = buf.reduce((a, b) => a + b.text.length + 1, 0);
    fresh = 0;
  };
  const add = (text: string, page: number): void => {
    // only new text counts towards closing: a chunk is never the overlap alone
    if (fresh >= MIN && len + text.length > TARGET) close(true);
    else if (fresh > 0 && len + text.length > MAX) close(true);
    // a whole paragraph comes first: the overlap is dropped when both would not fit in MAX
    if (len + text.length > MAX) {
      buf = [];
      len = 0;
    }
    buf.push({ text, page });
    len += text.length + 1;
    fresh += text.length + 1;
  };
  for (const b of blocks(pages)) {
    if (b.kind === 'h') {
      // a new section: close what was before it (unless it is tiny, then it rides along with the new heading). The overlap that
      // close(true) carries is always followed at once by new text (it is only called from add), so buf never holds overlap alone.
      if (len >= MIN) close(false);
      while (path.length && (path[path.length - 1]?.level ?? 0) >= b.level) path.pop();
      path.push({ level: b.level, text: b.text.slice(0, 120) });
      if (!buf.length) heading = pathText();
      continue;
    }
    if (!buf.length) heading = pathText();
    if (b.text.length <= MAX) add(b.text, b.page);
    else for (const s of sentences(b.text)) add(s, b.page);
  }
  close(false);
  return out;
}

/** The text a chunk is embedded and indexed with: the cheap form of contextual retrieval (ADR 007 §5). */
export function contextualText(c: Pick<Chunk, 'heading' | 'pageFrom' | 'pageTo' | 'text'>, title: string): string {
  const pages = c.pageFrom === c.pageTo ? `p. ${String(c.pageFrom)}` : `pp. ${String(c.pageFrom)}–${String(c.pageTo)}`;
  return `title: ${title || 'none'} | text: ${c.heading ? c.heading + ' — ' : ''}(${pages}) ${c.text}`;
}
