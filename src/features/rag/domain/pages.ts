/**
 * The extracted text of one source, page by page (`noema.source-pages/v1`, written by the skill's scripts/source_pages.py
 * in the agent's sandbox — docs/RAG.md §3, ADR 007), its checks, its size in pages and the extraction report the learner
 * reads before the source is indexed (what is scanned, where tables and figures are).
 */

export const PAGES_FORMAT = 'noema.source-pages/v1';
/** a page with fewer characters than this has no usable text layer (a scan, a picture) */
export const LOW_TEXT_CHARS = 40;
/** a file without pages (EPUB, DOCX, HTML, TXT) counts one page per this many characters of its text */
export const CHARS_PER_PAGE = 3000;
/** … and, when its text is unknown, one page per this many bytes */
export const BYTES_PER_PAGE = 60_000;
/** at most this many pages (a 5 000-page reference set is split into volumes first) */
export const MAX_PAGES = 5000;
/** at most this many characters of text in one source (~ 20 MB) */
export const MAX_CHARS = 20_000_000;

export interface SourcePage {
  /** the page number in the file, from 1 */
  readonly n: number;
  readonly text: string;
  /** pictures on the page (figures, photos, a scanned page is one) */
  readonly images: number;
  /** tables found on the page (their text may come out in the wrong order) */
  readonly tables: number;
  /** the page was read by OCR (its text may have errors) */
  readonly ocr: boolean;
}
export interface SourcePages {
  readonly format: typeof PAGES_FORMAT;
  readonly sha256: string;
  readonly filename: string;
  /** pages of the file (PDF); for a file without pages, its page equivalents */
  readonly pageCount: number;
  /** how the text was extracted: pdftotext, pymupdf, pypdf, tesseract, epub, docx, text … */
  readonly method: string;
  readonly pages: readonly SourcePage[];
}

const SHA_RE = /^[0-9a-f]{64}$/;
const int = (x: unknown, lo: number, hi: number): number | null =>
  typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : null;

/** The file as uploaded → the checked pages, or the problems (at most 20). */
export function parsePages(
  raw: unknown,
  want: { sha256: string; pageCount?: number | null },
): { ok: true; value: SourcePages } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const o = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!o) return { ok: false, problems: ['pages.json is not a JSON object'] };
  if (o['format'] !== PAGES_FORMAT) problems.push(`format must be "${PAGES_FORMAT}"`);
  const sha = typeof o['sha256'] === 'string' ? o['sha256'].toLowerCase() : '';
  if (!SHA_RE.test(sha)) problems.push('sha256: 64 hexadecimal characters');
  else if (sha !== want.sha256)
    problems.push(`sha256 ${sha.slice(0, 12)}… is not the file this source was started with (${want.sha256.slice(0, 12)}…)`);
  const pageCount = int(o['pageCount'], 1, MAX_PAGES);
  if (pageCount === null) problems.push(`pageCount: a whole number from 1 to ${String(MAX_PAGES)}`);
  else if (want.pageCount && want.pageCount !== pageCount)
    problems.push(`pageCount ${String(pageCount)} is not the ${String(want.pageCount)} pages declared when the source was started`);
  const list = Array.isArray(o['pages']) ? (o['pages'] as unknown[]) : null;
  if (!list?.length) problems.push('pages: a non-empty list');
  const pages: SourcePage[] = [];
  let chars = 0,
    last = 0;
  for (const [i, p] of (list ?? []).entries()) {
    if (problems.length >= 20) break;
    const q = p !== null && typeof p === 'object' ? (p as Record<string, unknown>) : {};
    const n = int(q['n'], 1, MAX_PAGES),
      text = typeof q['text'] === 'string' ? q['text'] : null;
    if (n === null || text === null) {
      problems.push(`pages[${String(i)}]: needs n (the page number) and text`);
      continue;
    }
    if (n <= last) problems.push(`pages[${String(i)}]: page ${String(n)} comes after page ${String(last)} (pages in order, each once)`);
    if (pageCount !== null && n > pageCount) problems.push(`pages[${String(i)}]: page ${String(n)} > pageCount ${String(pageCount)}`);
    last = n;
    chars += text.length;
    pages.push({ n, text, images: int(q['images'], 0, 10_000) ?? 0, tables: int(q['tables'], 0, 10_000) ?? 0, ocr: q['ocr'] === true });
  }
  if (chars > MAX_CHARS) problems.push(`the text is over ${String(MAX_CHARS / 1e6)} million characters: split the source into volumes`);
  if (pageCount !== null && list && pages.length !== pageCount && problems.length === 0)
    problems.push(
      `pages lists ${String(pages.length)} pages, pageCount says ${String(pageCount)}: list every page (an empty text for an empty page)`,
    );
  if (problems.length) return { ok: false, problems: problems.slice(0, 20) };
  return {
    ok: true,
    value: {
      format: PAGES_FORMAT,
      sha256: sha,
      filename: typeof o['filename'] === 'string' ? o['filename'].slice(0, 200) : '',
      pageCount: pageCount ?? pages.length,
      method: typeof o['method'] === 'string' ? o['method'].slice(0, 40) : '',
      pages,
    },
  };
}

/** A source's size in pages: a PDF's pages; else its characters / 3 000; else its bytes / 60 000 (at least 1). */
export function pageEquivalents(s: { pageCount?: unknown; chars?: unknown; size?: unknown; mime?: unknown; file?: unknown }): number {
  const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
  const str = (x: unknown): string => (typeof x === 'string' ? x : '');
  const pdf = /pdf/i.test(str(s.mime)) || /\.pdf$/i.test(str(s.file));
  if (n(s.pageCount) && (pdf || !n(s.chars))) return Math.ceil(n(s.pageCount));
  if (n(s.chars)) return Math.max(1, Math.ceil(n(s.chars) / CHARS_PER_PAGE));
  if (n(s.size)) return Math.max(1, Math.ceil(n(s.size) / BYTES_PER_PAGE));
  return 0;
}

/** Page numbers as short ranges: [1,2,3,7,9,10] → "1–3, 7, 9–10" (at most `max` ranges, then "…"). */
export function pageRanges(ns: readonly number[], max = 12): string {
  const s = [...new Set(ns)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j + 1 < s.length && (s[j + 1] ?? 0) === (s[j] ?? 0) + 1) j++;
    out.push(i === j ? String(s[i]) : `${String(s[i])}–${String(s[j])}`);
    i = j + 1;
  }
  return out.length > max ? out.slice(0, max).join(', ') + ', …' : out.join(', ');
}

export interface ExtractionReport {
  readonly pages: number;
  readonly chars: number;
  readonly method: string;
  /** pages without a text layer (a scan or a picture): their text is missing unless OCR read them */
  readonly scanned: readonly number[];
  /** pages read by OCR */
  readonly ocr: readonly number[];
  readonly tables: readonly number[];
  readonly figures: readonly number[];
  /** one line per risk, in the learner's terms */
  readonly risks: readonly string[];
  /** nothing important is lost */
  readonly clean: boolean;
}

/** What the extraction kept and what it may have lost — said to the learner BEFORE indexing (ADR 007 §3). */
export function extractionReport(p: SourcePages): ExtractionReport {
  const scanned = p.pages.filter(x => x.text.trim().length < LOW_TEXT_CHARS && !x.ocr).map(x => x.n);
  const ocr = p.pages.filter(x => x.ocr).map(x => x.n);
  const tables = p.pages.filter(x => x.tables > 0).map(x => x.n);
  const figures = p.pages.filter(x => x.images > 0 && x.text.trim().length >= LOW_TEXT_CHARS).map(x => x.n);
  const chars = p.pages.reduce((a, x) => a + x.text.length, 0);
  const risks: string[] = [];
  if (scanned.length)
    risks.push(
      `${String(scanned.length)} of ${String(p.pageCount)} pages have no text layer (scanned or pictures: ${pageRanges(scanned)}). Their content is NOT in the index unless OCR reads them (scripts/source_pages.py --ocr, with Tesseract installed).`,
    );
  if (ocr.length) risks.push(`${String(ocr.length)} pages were read by OCR (${pageRanges(ocr)}): their text may have recognition errors.`);
  if (tables.length)
    risks.push(
      `Tables on ${String(tables.length)} pages (${pageRanges(tables)}): their cells may come out in a mixed order; check them in the original.`,
    );
  if (figures.length)
    risks.push(
      `Figures or pictures on ${String(figures.length)} pages (${pageRanges(figures)}): only their captions and surrounding text are indexed, not what the picture shows.`,
    );
  if (chars < p.pageCount * LOW_TEXT_CHARS) risks.push('Very little text overall: the file may be mostly pictures.');
  return { pages: p.pageCount, chars, method: p.method, scanned, ocr, tables, figures, risks, clean: !scanned.length && !ocr.length };
}

/** The Postgres full-text configuration of a language (ISO 639-1); 'simple' (no stemming) for the others. */
const FTS: Readonly<Record<string, string>> = {
  el: 'greek',
  en: 'english',
  ru: 'russian',
  de: 'german',
  fr: 'french',
  it: 'italian',
  es: 'spanish',
  pt: 'portuguese',
  tr: 'turkish',
  nl: 'dutch',
  sv: 'swedish',
  da: 'danish',
  no: 'norwegian',
  nb: 'norwegian',
  fi: 'finnish',
  hu: 'hungarian',
  ro: 'romanian',
  ar: 'arabic',
  ca: 'catalan',
  id: 'indonesian',
  ga: 'irish',
  lt: 'lithuanian',
  ne: 'nepali',
  sr: 'serbian',
  ta: 'tamil',
  hy: 'armenian',
  eu: 'basque',
  hi: 'hindi',
  yi: 'yiddish',
};
export function ftsConfig(lang: string | null | undefined): string {
  return FTS[(lang ?? '').toLowerCase().split(/[-_]/)[0] ?? ''] ?? 'simple';
}
