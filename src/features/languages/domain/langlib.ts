/**
 * The shared helpers of the language courses (docs/LANGUAGES.md): feature cells (UniMorph-style), vowel marks (Arabic
 * ḥarakāt, Hebrew niqqud), Chinese characters and pinyin, sentences from their tokens. The one source of the runtime
 * (lang-basics.ts re-exports them for NoemaLang, the API engine/langcore.js had) and of tools/langlib.py (a shim over
 * build/noema-tools.cjs); checked against tests/fixtures/lang-vectors.json, as the old engine/langcore.js was. Messages are the validator's, word for word.
 * A value that is not a string is read as the runtime reads it (String(x), nothing for null): the validator hands over
 * Python's str() of a JSON value itself.
 */
import { textOf } from '../../../kernel/text.ts';
import { chars, get, pyStr, sorted } from './py.ts';

export const nfc = (s: unknown): string => (s == null ? '' : textOf(s)).normalize('NFC');

/* ---------- feature cells (UniMorph-style) ---------- */
export const CELL_POS: ReadonlySet<string> = new Set(['N', 'V', 'ADJ', 'ADV', 'PRON', 'DET', 'ADP', 'NUM', 'PART', 'CLF', 'AUX']);
export const TAGS: ReadonlySet<string> = new Set([
  // case
  ...['NOM', 'ACC', 'GEN', 'DAT', 'INS', 'LOC', 'VOC', 'ABL', 'ESS', 'PRT', 'COM', 'OBL', 'DIR'],
  // number
  ...['SG', 'PL', 'DU', 'COLL'],
  // gender / animacy
  ...['MASC', 'FEM', 'NEUT', 'ANIM', 'INAN'],
  // person
  ...['1', '2', '3'],
  // tense, aspect, mood, voice, finiteness
  ...['PRS', 'PST', 'FUT', 'IPFV', 'PFV', 'PRF', 'PROG', 'IND', 'SBJV', 'IMP', 'JUS', 'COND', 'ACT', 'PASS', 'MID', 'NFIN', 'PTCP', 'MSDR'],
  // definiteness, state
  ...['DEF', 'INDF', 'CONST'],
  // politeness, comparison, misc
  ...['INFM', 'FORM', 'POL', 'CMPR', 'SPRL', 'ALT', 'NEG', 'POSS'],
]);
export const UD_POS: ReadonlySet<string> = new Set([
  ...['NOUN', 'PROPN', 'VERB', 'AUX', 'ADJ', 'ADV', 'PRON', 'DET', 'ADP', 'CCONJ', 'SCONJ', 'NUM', 'PART', 'INTJ', 'CLF', 'X'],
]);

export const cellParts = (cell: unknown): string[] =>
  textOf(cell || '')
    .split(';')
    .filter(x => x !== '');
/** 'V;PRS;IND;3;SG;FEM' → 'V;3;FEM;IND;PRS;SG' (POS first, the rest sorted) — the order of tags never matters. */
export function canon(cell: unknown): string {
  const p = cellParts(cell);
  return p.length ? [...p.slice(0, 1), ...sorted(p.slice(1))].join(';') : '';
}
export function cellErrors(cell: unknown, extra: ReadonlySet<string> = new Set()): string[] {
  const p = cellParts(cell);
  if (!p.length) return ['empty cell'];
  const out: string[] = [];
  const pos = p[0] ?? '';
  if (!CELL_POS.has(pos)) out.push(`unknown part of speech “${pos}” (one of ${sorted(CELL_POS).join(', ')})`);
  for (const t of p.slice(1)) if (!TAGS.has(t) && !extra.has(t)) out.push(`unknown tag “${t}”`);
  if (new Set(p).size !== p.length) out.push('repeated tag');
  return out;
}
export const cellHas = (cell: unknown, tags: readonly string[]): boolean => {
  const p = cellParts(cell);
  return tags.every(t => p.includes(t));
};

/* ---------- vowel marks (Arabic ḥarakāt, Hebrew niqqud) ---------- */
const range = (a: number, b: number): number[] => Array.from({ length: b - a }, (_, i) => a + i);
/** tanwīn, short vowels, šadda, sukūn, dagger alif */
export const AR_MARKS: ReadonlySet<number> = new Set([...range(0x064b, 0x0653), 0x0670]);
/** cantillation + points (not maqaf 05BE, not sof pasuq 05C3) */
export const HE_MARKS: ReadonlySet<number> = new Set([...range(0x0591, 0x05be), 0x05bf, 0x05c1, 0x05c2, 0x05c4, 0x05c5, 0x05c7]);
const NO_MARKS: ReadonlySet<number> = new Set();
export const marksOf = (lang: string): ReadonlySet<number> => (lang === 'ar' ? AR_MARKS : lang === 'he' ? HE_MARKS : NO_MARKS);
const cp = (ch: string): number => ch.codePointAt(0) ?? 0;
/** The unvocalized spelling: remove the vowel marks (and turn alif waṣla into a plain alif). */
export function stripMarks(lang: string, s: unknown): string {
  const m = marksOf(lang);
  let out = chars(nfc(s))
    .filter(ch => !m.has(cp(ch)))
    .join('');
  if (lang === 'ar') out = out.replaceAll('ٱ', 'ا');
  return out;
}
export const hasMarks = (lang: string, s: unknown): boolean => {
  const m = marksOf(lang);
  return chars(textOf(s)).some(ch => m.has(cp(ch)));
};
export const letters = (s: string): string[] => chars(s).filter(ch => /\p{L}/u.test(ch));

/* ---------- Chinese ---------- */
export function isHan(ch: string): boolean {
  const o = cp(ch);
  return (0x4e00 <= o && o <= 0x9fff) || (0x3400 <= o && o <= 0x4dbf) || (0x20000 <= o && o <= 0x2ebef) || (0xf900 <= o && o <= 0xfaff);
}
export const TONE_MARKS: Readonly<Record<string, readonly [string, number]>> = {
  ...{ ā: ['a', 1], á: ['a', 2], ǎ: ['a', 3], à: ['a', 4], ē: ['e', 1], é: ['e', 2], ě: ['e', 3], è: ['e', 4] },
  ...{ ī: ['i', 1], í: ['i', 2], ǐ: ['i', 3], ì: ['i', 4], ō: ['o', 1], ó: ['o', 2], ǒ: ['o', 3], ò: ['o', 4] },
  ...{ ū: ['u', 1], ú: ['u', 2], ǔ: ['u', 3], ù: ['u', 4], ǖ: ['ü', 1], ǘ: ['ü', 2], ǚ: ['ü', 3], ǜ: ['ü', 4] },
};
const MARK_OF: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(TONE_MARKS).map(([m, [v, t]]) => [`${v}${t}`, m]));
export const FINALS: readonly string[] = [
  ...[
    'a',
    'o',
    'e',
    'ai',
    'ei',
    'ao',
    'ou',
    'an',
    'en',
    'ang',
    'eng',
    'ong',
    'er',
    'i',
    'ia',
    'ie',
    'iao',
    'iu',
    'ian',
    'in',
    'iang',
    'ing',
  ],
  ...['iong', 'u', 'ua', 'uo', 'uai', 'ui', 'uan', 'un', 'uang', 'ueng', 'ü', 'üe', 'üan', 'ün', 'ue'],
];
const SYL = new RegExp('^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(' + [...FINALS].sort((a, b) => plenOf(b) - plenOf(a)).join('|') + ')$', 'u');
function plenOf(s: string): number {
  return chars(s).length;
}
const isToneMark = (ch: string): boolean => Object.prototype.hasOwnProperty.call(TONE_MARKS, ch);

export const pinyinSplit = (s: unknown): string[] =>
  nfc(s)
    .trim()
    .toLowerCase()
    .split(/[\s']+/u)
    .filter(x => x !== '');
/** 'luó' → ['luo', 2]; 'bo' → ['bo', 5]. Error text instead of a pair when there are two tone marks. */
export function pinyinTone(syl: string): readonly [string, number] | string {
  let base = '',
    tone = 5;
  for (const ch of chars(nfc(syl).toLowerCase())) {
    const m = TONE_MARKS[ch];
    if (m && isToneMark(ch)) {
      if (tone !== 5) return 'two tone marks';
      base += m[0];
      tone = m[1];
    } else base += ch === 'v' ? 'ü' : ch;
  }
  return [base, tone];
}
/** Index of the vowel that carries the tone mark: a or e, else the o of ou, else the last vowel. */
export function markPosition(base: string): number {
  const b = chars(base);
  for (const v of ['a', 'e']) if (b.includes(v)) return b.indexOf(v);
  if (base.includes('ou')) return b.indexOf('o');
  for (let i = b.length - 1; i >= 0; i--) if ('iouü'.includes(b[i] ?? 'x')) return i;
  return -1;
}
export function pinyinSyllableErrors(syl: string): string[] {
  const r = pinyinTone(syl);
  if (typeof r === 'string') return [`“${syl}”: ${r}`];
  const [base, tone] = r;
  const m = SYL.exec(base);
  if (!m) return [`“${syl}” is not a pinyin syllable`];
  const ini = m[1] ?? '',
    fin = m[2] ?? '';
  const err: string[] = [];
  if (['j', 'q', 'x'].includes(ini) && !(fin.startsWith('i') || fin.startsWith('u'))) err.push(`“${syl}”: j/q/x go only with i or u (= ü)`);
  if (['j', 'q', 'x', 'y'].includes(ini) && fin.startsWith('ü')) err.push(`“${syl}”: after ${ini} write u, not ü`);
  if (
    ['g', 'k', 'h', 'f', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's'].includes(ini) &&
    ((fin.startsWith('i') && fin !== 'i') || fin.startsWith('ü'))
  )
    err.push(`“${syl}”: impossible after ${ini}`);
  if (['g', 'k', 'h', 'f'].includes(ini) && fin === 'i') err.push(`“${syl}”: impossible after ${ini}`);
  if (fin === 'er' && ini) err.push(`“${syl}”: er takes no initial`);
  if (!ini && !['a', 'o', 'e', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ang', 'eng', 'er'].includes(fin))
    err.push(`“${syl}”: write it with y- or w-`);
  if (tone !== 5) {
    const want = markPosition(base);
    const got = chars(nfc(syl).toLowerCase()).findIndex(isToneMark);
    if (want !== got) err.push(`“${syl}”: the tone mark belongs on “${chars(base).at(want) ?? ''}”`);
  }
  return err;
}
/** 'hu2 luo2 bo5' / 'lv4' → 'hú luó bo' / 'lǜ'. */
export function pinyinNumbersToMarks(s: unknown): string {
  const out: string[] = [];
  for (const syl of pinyinSplit(s)) {
    const m = /^([a-zü:v]+)([0-5])?$/u.exec(syl);
    if (!m) {
      out.push(syl);
      continue;
    }
    const base = (m[1] ?? '').replaceAll('u:', 'ü').replaceAll('v', 'ü'),
      t = Number(m[2] ?? 5);
    if (t === 0 || t === 5) {
      out.push(base);
      continue;
    }
    const i = markPosition(base),
      b = chars(base);
    out.push(i >= 0 ? b.slice(0, i).join('') + (MARK_OF[`${b[i] ?? ''}${t}`] ?? '') + b.slice(i + 1).join('') : base);
  }
  return out.join(' ');
}
export const pinyinMarksToNumbers = (s: unknown): string =>
  pinyinSplit(s)
    .map(syl => {
      const r = pinyinTone(syl);
      return typeof r === 'string' ? syl : r[0] + String(r[1]);
    })
    .join(' ');

/* ---------- sentences ---------- */
/** The written sentence from its tokens: 'space' (words separated, punctuation attached to the word before; p: 'open'
    attaches to the word after) or 'none' (Chinese). */
export function joinTokens(tokens: readonly unknown[], how?: unknown): string {
  let out = '',
    glueNext = true;
  for (const k of tokens) {
    const t = pyStr(get(k, 't'));
    if (how === 'none' || !out || glueNext || get(k, 'p') === true) out += t;
    else out += ' ' + t;
    glueNext = get(k, 'p') === 'open';
  }
  return out;
}
export const capFirst = (s: string): string => {
  const c = chars(s);
  return (c[0] ?? '').toUpperCase() + c.slice(1).join('');
};
