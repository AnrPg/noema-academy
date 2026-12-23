/**
 * The small shared helpers of the language runtime (engine/langcore.js, its first sections): NFC text, feature cells (UniMorph
 * tags joined by ";"), Arabic and Hebrew vowel marks, Chinese pinyin, joining tokens, shuffling. The Python twin of these is
 * tools/langlib.py; both are checked against tests/fixtures/lang-vectors.json.
 */
import { textOf } from '../../../kernel/text.ts';
import type { Rng } from './lang-types.ts';

/** The characters of a text as Unicode code points (what a learner reads as letters and characters). */
export const codePoints = (s: string): string[] => Array.from(s);

export const nfc = (s: unknown): string => (s == null ? '' : textOf(s)).normalize('NFC');

/* ---------- feature cells ---------- */
export const cellParts = (c: unknown): string[] =>
  textOf(c || '')
    .split(';')
    .filter(Boolean);
export const canon = (c: unknown): string => {
  const p = cellParts(c);
  return p.length ? [p[0], ...p.slice(1).sort()].join(';') : '';
};
export const cellHas = (c: unknown, tags: readonly string[]): boolean => {
  const p = cellParts(c);
  return tags.every(t => p.includes(t));
};

/* ---------- vowel marks ---------- */
const inRange = (o: number, a: number, b: number): boolean => o >= a && o <= b;
const AR_MARK = (o: number): boolean => inRange(o, 0x064b, 0x0652) || o === 0x0670;
const HE_MARK = (o: number): boolean =>
  inRange(o, 0x0591, 0x05bd) || o === 0x05bf || o === 0x05c1 || o === 0x05c2 || o === 0x05c4 || o === 0x05c5 || o === 0x05c7;
const markTest = (lang: string): ((o: number) => boolean) => (lang === 'ar' ? AR_MARK : lang === 'he' ? HE_MARK : () => false);
const cp = (ch: string): number => ch.codePointAt(0) ?? 0;
export function stripMarks(lang: string, s: unknown): string {
  const t = markTest(lang);
  let out = '';
  for (const ch of nfc(s)) if (!t(cp(ch))) out += ch;
  return lang === 'ar' ? out.replace(/\u0671/g, '\u0627') : out;
}
export const hasMarks = (lang: string, s: unknown): boolean => {
  const t = markTest(lang);
  for (const ch of String(s)) if (t(cp(ch))) return true;
  return false;
};

/* ---------- Chinese ---------- */
export const isHan = (ch: string): boolean => {
  const o = cp(ch);
  return inRange(o, 0x4e00, 0x9fff) || inRange(o, 0x3400, 0x4dbf) || inRange(o, 0x20000, 0x2ebef) || inRange(o, 0xf900, 0xfaff);
};
const TONE: Readonly<Record<string, readonly [string, number]>> = {
  ā: ['a', 1],
  á: ['a', 2],
  ǎ: ['a', 3],
  à: ['a', 4],
  ē: ['e', 1],
  é: ['e', 2],
  ě: ['e', 3],
  è: ['e', 4],
  ī: ['i', 1],
  í: ['i', 2],
  ǐ: ['i', 3],
  ì: ['i', 4],
  ō: ['o', 1],
  ó: ['o', 2],
  ǒ: ['o', 3],
  ò: ['o', 4],
  ū: ['u', 1],
  ú: ['u', 2],
  ǔ: ['u', 3],
  ù: ['u', 4],
  ǖ: ['ü', 1],
  ǘ: ['ü', 2],
  ǚ: ['ü', 3],
  ǜ: ['ü', 4],
};
const MARK_OF: Record<string, string> = {};
for (const [m, [v, t]] of Object.entries(TONE)) MARK_OF[v + String(t)] = m;
/* i18n-ignore-start — pinyin syllables, and the pinyin checks of the validator (for course authors; tools/langlib.py has the same messages) */
const FINALS = [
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
];
FINALS.push('iong', 'u', 'ua', 'uo', 'uai', 'ui', 'uan', 'un', 'uang', 'ueng', 'ü', 'üe', 'üan', 'ün', 'ue');
const SYL = new RegExp('^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(' + [...FINALS].sort((a, b) => b.length - a.length).join('|') + ')$');
export const pinyinSplit = (s: unknown): string[] =>
  nfc(s)
    .trim()
    .toLowerCase()
    .split(/[\s']+/)
    .filter(Boolean);
/** A syllable → [base without the mark, tone 1–5], or the error 'two tone marks'. */
export function pinyinTone(syl: string): [string, number] | string {
  let base = '',
    tone = 5;
  for (const ch of nfc(syl).toLowerCase()) {
    const t = TONE[ch];
    if (t) {
      if (tone !== 5) return 'two tone marks';
      base += t[0];
      tone = t[1];
    } else base += ch === 'v' ? 'ü' : ch;
  }
  return [base, tone];
}
function markPosition(base: string): number {
  for (const v of 'ae') if (base.includes(v)) return base.indexOf(v);
  if (base.includes('ou')) return base.indexOf('o');
  for (let i = base.length - 1; i >= 0; i--) if ('iouü'.includes(base.charAt(i))) return i;
  return -1;
}
export function pinyinSyllableErrors(syl: string): string[] {
  const r = pinyinTone(syl);
  if (typeof r === 'string') return [`“${syl}”: ${r}`];
  const [base, tone] = r,
    m = SYL.exec(base);
  if (!m) return [`“${syl}” is not a pinyin syllable`];
  const ini = m[1] || '',
    fin = m[2] ?? '',
    err: string[] = [],
    f0 = fin.charAt(0);
  if (['j', 'q', 'x'].includes(ini) && !(f0 === 'i' || f0 === 'u')) err.push(`“${syl}”: j/q/x go only with i or u (= ü)`);
  if (['j', 'q', 'x', 'y'].includes(ini) && f0 === 'ü') err.push(`“${syl}”: after ${ini} write u, not ü`);
  if (['g', 'k', 'h', 'f', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's'].includes(ini) && ((f0 === 'i' && fin !== 'i') || f0 === 'ü'))
    err.push(`“${syl}”: impossible after ${ini}`);
  if (['g', 'k', 'h', 'f'].includes(ini) && fin === 'i') err.push(`“${syl}”: impossible after ${ini}`);
  if (fin === 'er' && ini) err.push(`“${syl}”: er takes no initial`);
  if (!ini && !['a', 'o', 'e', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ang', 'eng', 'er'].includes(fin))
    err.push(`“${syl}”: write it with y- or w-`);
  if (tone !== 5) {
    const want = markPosition(base),
      got = codePoints(nfc(syl).toLowerCase()).findIndex(ch => TONE[ch]);
    if (want !== got) err.push(`“${syl}”: the tone mark belongs on “${String(base[want])}”`);
  }
  return err;
}
/* i18n-ignore-end */
export function pinyinNumbersToMarks(s: unknown): string {
  return pinyinSplit(s)
    .map(syl => {
      const m = /^([a-zü:v]+)([0-5])?$/.exec(syl);
      if (!m) return syl;
      const base = (m[1] ?? '').replace(/u:/g, 'ü').replace(/v/g, 'ü'),
        t = +(m[2] || 5);
      if (t === 0 || t === 5) return base;
      const i = markPosition(base);
      return i >= 0 ? base.slice(0, i) + String(MARK_OF[base.charAt(i) + String(t)]) + base.slice(i + 1) : base;
    })
    .join(' ');
}
export const pinyinMarksToNumbers = (s: unknown): string =>
  pinyinSplit(s)
    .map(syl => {
      const r = pinyinTone(syl);
      return typeof r === 'string' ? syl : r[0] + String(r[1]);
    })
    .join(' ');

/* ---------- sentences ---------- */
/** Tokens → text: a space between words unless `how` is 'none'; punctuation (p: true) glued left, opening punctuation (p: 'open') right. */
export function joinTokens(tokens: readonly { t: string; p?: unknown }[], how?: string): string {
  let out = '',
    glueNext = true;
  for (const k of tokens) {
    if (how === 'none' || !out || glueNext || k.p === true) out += k.t;
    else out += ' ' + k.t;
    glueNext = k.p === 'open';
  }
  return out;
}
export const capFirst = (s: string): string => s.slice(0, 1).toUpperCase() + s.slice(1);
export const decapFirst = (s: string): string => s.slice(0, 1).toLowerCase() + s.slice(1);

/* ---------- lists ---------- */
export function shuffled<T>(a0: readonly T[], rng: Rng): T[] {
  const a = a0.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}
export const uniqStr = <T>(a: Iterable<T>): T[] => [...new Set(a)];
