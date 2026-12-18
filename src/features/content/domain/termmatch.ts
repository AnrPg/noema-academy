/* noema-lite — how a term of a concept or a glossary entry is found in a text (the Q0 checks, gradual.ts; the glossary checks,
   glossary.ts; the study pages' first-occurrence links): words matched whole on the text without its accents, a Greek word in
   every case and number, a trailing * a stem, plural s/es, an all-capitals acronym exactly (with a plural s). Pure. */

export const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const L = '[\\p{L}\\p{N}]';
/** text without its accents and other marks (ά → α, é → e), every character kept in its place: the words are matched on this,
    so an inflection that moves the accent (στιγμιότυπο, στιγμιοτύπων) is the same word */
const fold1 = (ch: string): string => ch.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
export const fold = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
/** the folded text and, for each of its characters, where it is in the original (to quote the words as written) */
let lastFold: { t: string; f: string; at: number[] } = { t: '', f: '', at: [] };
export const folded = (t: string): { f: string; at: number[] } => {
  if (lastFold.t === t) return lastFold;
  let f = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of t) {
    const x = fold1(ch);
    f += x;
    for (let k = 0; k < x.length; k++) at.push(i);
    i += ch.length;
  }
  lastFold = { t, f, at };
  return lastFold;
};
/** the endings of Greek nouns and adjectives (folded): a Greek word of a term matches in every case and number, a multi-word
    term only as the whole phrase (so “δομικό στιγμιότυπο” is not found in a bare “στιγμιότυπα”) */
const GR_END = [
  ...new Set([
    'ος',
    'ου',
    'ο',
    'ε',
    'οι',
    'ων',
    'ους',
    'ον',
    'α',
    'ας',
    'ες',
    'η',
    'ης',
    'ι',
    'ιου',
    'ια',
    'ιων',
    'ιας',
    'ιες',
    'ις',
    'εις',
    'εων',
    'εως',
    'ατα',
    'ατος',
    'ατων',
    'ματα',
    'ματος',
    'ματων',
    'ν',
    'ς',
    'ηδες',
    'αδες',
    'ουδες',
    'ειο',
    'εια',
    'ειου',
    'ειων',
    'υ',
  ]),
].sort((a, b) => b.length - a.length);
const GR_TAIL = `(?:${GR_END.join('|')})?`;
export const GREEK = /[\u0370-\u03ff\u1f00-\u1fff]/u;
/** one word of a term as a pattern (folded): a Greek word → its stem and any ending */
const wordRe = (w: string): string => {
  const f = fold(w).toLowerCase();
  if (!GREEK.test(f) || f.length < 4 || /[^\p{L}]/u.test(f)) return esc(fold(w));
  const e = GR_END.find(x => f.endsWith(x) && f.length - x.length >= 3) ?? '';
  return esc(f.slice(0, f.length - e.length)) + GR_TAIL;
};
/** a term as a pattern, read on folded text (fold): words end where letters end; a trailing * is a stem (inflected languages);
    each Greek word in all its forms; plural s/es */
export const termRe = (t: string): RegExp | null => {
  const w = t.trim();
  if (!w) return null;
  const stem = w.endsWith('*'),
    words = (stem ? w.slice(0, -1) : w).split(/\s+/);
  const caps = /^[A-Z0-9][A-Z0-9-]*[A-Z][A-Z0-9-]*$/.test(w);
  const last = words.length - 1,
    lastGreek = !stem && GREEK.test(words[last] ?? '');
  const core = words.map((x, i) => (i === last && stem ? esc(fold(x)) : wordRe(x))).join('\\s+');
  const tail = stem ? '\\p{L}*' : caps ? 's?' : lastGreek ? '' : '(?:s|es)?';
  return new RegExp(`(?<!${L})${core}${tail}(?!${L})`, caps ? 'u' : 'iu');
};

/** a roman numeral as science text writes one (complex IV, type II, phase III, XXI): I to XXXIX only — MCM, CD, DC, MD or CV
    in a lesson are acronyms (minichromosome maintenance, cluster of differentiation…), never 1900 or 400 */
export const ROMAN = /^X{0,3}(?:IX|IV|V?I{0,3})$/;
/** a plain nucleic-acid sequence (TTAGGG, GATC, AUGC): 4 or more of the base letters A, C, G, T, U and N — a string of the
    field, not an acronym, so neither Q0 nor the glossary asks a card for it (user rule 2026-12-17, docs/GLOSSARY.md §2) */
export const SEQUENCE = /^[ACGTUN]{4,}$/;
/** a sequence written between its ends, 5′-ATG-3′ or 3'-TAC-5' (any length): taken out of a text before acronyms are read */
const SEQUENCE_SPAN = /(?<![\p{L}\p{N}])[35][′'’]?\s*[-–]\s*[ACGTUN](?:[ACGTUN\s-]*[ACGTUN])?\s*[-–]\s*[35][′'’]?(?![\p{L}\p{N}])/gu;
/** why a written string is not a word to learn (no glossary card, never an acronym), or '' when it may be one: a nucleic-acid
    sequence (GATC, CGCG, GGGTTAGGGTTAGGG, 5′-ATG-3′), a peptide in three-letter code (Gly-Ala-Ser), a bare number. A site,
    motif or repeat NAMED after its sequence gets its card under that name (CpG island, TATA box, telomeric repeat), with the
    sequence in its explanation (user rule 2026-12-18) */
export function notAWord(term: string): string {
  const t = term.trim();
  const ends = /^[35][′'’]?\s*[-–]\s*[ACGTUN][ACGTUN\s-]*[-–]\s*[35][′'’]?$/.test(t); // 5′-ATG-3′: a sequence at any length
  if (ends || SEQUENCE.test(t.replace(/[\s-]/g, ''))) return 'a DNA / RNA sequence';
  if (/^(?:[A-Z][a-z]{2}[-–]){2,}[A-Z][a-z]{2}$/.test(t)) return 'a peptide sequence';
  if (/^[\d\s.,+\-−–]+$/.test(t)) return 'a number';
  return '';
}
/** the text with every 5′-…-3′ sequence blanked (same length is not kept: only the acronyms are read from it) */
export const withoutSequences = (t: string): string => t.replace(SEQUENCE_SPAN, ' ');
