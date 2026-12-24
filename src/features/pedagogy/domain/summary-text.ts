/**
 * The words of a catalogue summary (docs/adr/055): its light markdown (`**strong**`, `*emphasis*`) as marked runs or
 * stripped, and its first sentence — a term's line on its axis's page. Pure: no DOM, no storage.
 *
 * A sentence ends at . ! ? … (and the Greek question mark ; in Greek) when nothing is open — no quotation and no
 * bracket — and the next word starts with a capital, a digit or an opening quotation, or the text ends. An abbreviation
 * (e.g., z. B., π.χ., т.е. …) or an initial ("B. F. Skinner") ends nothing. A ; elsewhere is a soft break: used only when
 * the first sentence is longer than the line may be, and only past `SOFT_MIN` characters.
 */

/** a run of a summary's words: plain, strong (`**…**`) or emphasised (`*…*`, `_…_`) */
export interface MarkedRun {
  readonly text: string;
  readonly mark?: 'strong' | 'em';
}

const MARKS =
  /\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|(?<![\p{L}\p{N}*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu;

/** a summary as runs: its `**strong**` and `*emphasis*` marked, every other character as written */
export function markedRuns(text: string): readonly MarkedRun[] {
  const out: MarkedRun[] = [];
  let at = 0;
  for (const m of text.matchAll(MARKS)) {
    const i = m.index;
    if (i > at) out.push({ text: text.slice(at, i) });
    const strong = m[1] ?? m[2];
    out.push(strong !== undefined ? { text: strong, mark: 'strong' } : { text: m[3] ?? m[4] ?? '', mark: 'em' });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** a summary without its markdown marks (for a line, a label or a search) */
export function stripMarks(text: string): string {
  return markedRuns(text)
    .map(r => r.text)
    .join('');
}

/** the line is at most this long (characters); a longer first sentence is cut at a soft break or a word, with … */
export const LINE_MAX = 200;
/** a ; cuts a too-long first sentence only past this many characters */
export const SOFT_MIN = 60;

/** what closes each opening mark: brackets and the quotation marks of en, el, ru, de, fr */
const CLOSER: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}', '«': '»', '“': '”', '„': '“', '‹': '›' };
const CLOSERS = new Set([')', ']', '}', '»', '”', '“', '›']);
/** words a period follows without ending a sentence (lower case, without the period) */
const ABBREVIATIONS = new Set([
  'e.g',
  'i.e',
  'cf',
  'vs',
  'al',
  'approx',
  'ca',
  'z.b',
  'd.h',
  'u.a',
  'bzw',
  'vgl',
  'usw',
  'z',
  'b',
  'p',
  'ex',
  'p.ex',
  'π.χ',
  'δηλ',
  'βλ',
  'т.е',
  'т.д',
  'т.п',
  'т.к',
  'напр',
  'см',
  'ср',
  'др',
  'св',
  'dr',
  'mr',
  'mrs',
  'ms',
  'st',
  'nr',
  'no',
]);

/** the word that ends at `end` (exclusive), without an opening bracket or quotation before it */
function wordBefore(s: string, end: number): string {
  let i = end;
  while (i > 0 && !/\s/u.test(s[i - 1] ?? '')) i--;
  return s.slice(i, end).replace(/^[([{«“„‹"]+/u, '');
}

/** true when the text after `at` starts a new sentence: the end, or spaces and a capital, a digit or an opening mark */
function startsSentence(s: string, at: number): boolean {
  if (at >= s.length) return true;
  return /^\s+["«“„‹([]*[\p{Lu}\p{Lt}\p{N}]/u.test(s.slice(at));
}

/** a terminal mark at `i` that ends a sentence there (abbreviations and initials do not) */
function terminal(s: string, i: number, lang: string): boolean {
  const ch = s[i] ?? '';
  if (ch === '!' || ch === '?' || ch === '…') return true;
  if ((ch === ';' || ch === '\u037e') && lang === 'el') return true; // the Greek question mark
  if (ch !== '.') return false;
  if (s[i + 1] === '.') return false; // the last dot of ... ends it
  if (s[i - 1] === '.') return s.slice(i - 2, i + 1) === '...';
  const w = wordBefore(s, i);
  if (/^\p{Lu}$/u.test(w)) return false; // an initial
  return !ABBREVIATIONS.has(w.toLowerCase());
}

/** where the first sentence ends (exclusive), or -1 when the text has no sentence end before its own end */
function sentenceEnd(s: string, lang: string): number {
  const open: string[] = [];
  let straight = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] ?? '';
    if (ch === '"') {
      straight = !straight;
      if (!straight && !open.length && /[.!?…]/u.test(s[i - 1] ?? '') && startsSentence(s, i + 1)) return i + 1;
      continue;
    }
    // “ opens in English and closes German „…“: it closes when „ is open
    if (CLOSERS.has(ch) && open[open.length - 1] === ch) {
      open.pop();
      // a sentence that ended inside the quotation ends after it: “Stop.” Then …
      if (!open.length && !straight && /[.!?…]/u.test(s[i - 1] ?? '') && startsSentence(s, i + 1)) return i + 1;
      continue;
    }
    const closer = CLOSER[ch];
    if (closer !== undefined) {
      open.push(closer);
      continue;
    }
    if (open.length || straight) continue;
    if (terminal(s, i, lang) && startsSentence(s, i + 1)) return i + 1;
  }
  return -1;
}

/** where the outermost quotation or bracket still open at `end` opens, or -1 when nothing is open there */
function openSince(s: string, end: number): number {
  const open: { readonly closer: string; readonly at: number }[] = [];
  let straight = -1;
  for (let i = 0; i < end; i++) {
    const ch = s[i] ?? '';
    if (ch === '"') straight = straight < 0 ? i : -1;
    else if (CLOSERS.has(ch) && open[open.length - 1]?.closer === ch) open.pop();
    else if (CLOSER[ch] !== undefined) open.push({ closer: CLOSER[ch], at: i });
  }
  const first = open[0]?.at ?? -1;
  return straight >= 0 && (first < 0 || straight < first) ? straight : first;
}

/** cuts a line longer than `max`: at the last ; past SOFT_MIN, else at a word, with … — never inside an open quotation */
function shorten(line: string, max: number): string {
  if (line.length <= max) return line;
  const room = line.slice(0, max - 1);
  let soft = room.lastIndexOf(';');
  while (soft >= SOFT_MIN && openSince(room, soft) >= 0) soft = room.lastIndexOf(';', soft - 1);
  if (soft >= SOFT_MIN) return room.slice(0, soft).trimEnd() + '…';
  let cut = room.lastIndexOf(' ');
  if (cut <= max / 2) cut = room.length;
  const open = openSince(room, cut);
  if (open > max / 2) cut = open; // the quotation goes whole or not at all
  return (
    room
      .slice(0, cut)
      .replace(/[\s,;:·–—-]+$/u, '')
      .replace(/[.…]+$/u, '') + '…'
  );
}

/**
 * The first sentence of a summary, its markdown stripped (at most `max` characters: a longer one is cut at a soft
 * break or a word, with …): a term's line in a list. `lang`: the summary's language (en, el, ru, de, fr).
 */
export function firstLine(text: string, max = LINE_MAX, lang = 'en'): string {
  const flat = stripMarks(text).replace(/\s+/g, ' ').trim();
  const end = sentenceEnd(flat, lang);
  return shorten(end < 0 ? flat : flat.slice(0, end), max);
}
