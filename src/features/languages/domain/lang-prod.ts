/**
 * P7 — production and reading (engine/langcore.js §P7, lines ~3317–3811; docs/LANGUAGES.md §6.5, §7.1 (3), §8 Tutor):
 * translation, rewriting, writing, graded readers, numbers / clock / date, register, the tutor's context. Every automatic answer
 * comes from stored data (the bank, the lexicon). The section is ported here piece by piece; the core already needs the time and
 * the date a bank sentence names (facades keep them, computed from the master).
 */
import type { BankSentence, Course, CourseLang, Token } from './lang-types.ts';

export const sensesOf = (X: CourseLang, l: string | null | undefined): string[] => (l && X.lex[l]?.senses) || [];
export const numOf = (X: CourseLang, l: string | null | undefined): number | null => {
  for (const s of sensesOf(X, l)) {
    const m = /^num\.(\d+)$/.exec(s);
    if (m) return +(m[1] ?? 0);
  }
  return null;
};
export const ordOf = (X: CourseLang, l: string | null | undefined): number | null => {
  for (const s of sensesOf(X, l)) {
    const m = /^num\.ord\.(\d+)$/.exec(s);
    if (m) return +(m[1] ?? 0);
  }
  return null;
};
/** The words of a stored sentence, a prefixed word split into its parts: [{t, l, f, name?}] (punctuation left out). */
export const flatWords = (s: { tokens?: Token[] }): Token[] => {
  const out: Token[] = [];
  const walk = (ks: readonly Token[]): void => {
    ks.forEach(k => {
      if (k.parts) walk(k.parts);
      else if (!k.p) out.push(k);
    });
  };
  walk(s.tokens || []);
  return out;
};

/* clock and date: read from the annotated words of bank sentences — a time or a date is only taken when the gloss confirms it */
const EN_CARD = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
EN_CARD.push('eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty');
const EN_ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
EN_ORD.push('thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth');
for (const [t, o] of [
  [20, 'twenty'],
  [30, 'thirty'],
] as const)
  for (let u = 1; u <= 9 && t + u <= 31; u++) EN_ORD[t + u] = o + '-' + String(EN_ORD[u]);
EN_ORD[30] = 'thirtieth';
/** Where the hour stands next to the clock word, and which kind of number it is (the clock patterns of the course languages, docs/LANGUAGES.md §6.5). */
const CLOCK: Readonly<Record<string, { side: number; num: 'card' | 'ord' }>> = {
  de: { side: -1, num: 'card' },
  zh: { side: -1, num: 'card' },
  ar: { side: 1, num: 'ord' },
  he: { side: 1, num: 'card' },
};
export const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
].map(m => 'time.' + m);
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => 'time.' + d);

/** The time a bank sentence names → {h, m} or null. */
export function clockOf(C: Course, code: string, s: BankSentence): unknown {
  if (s.time !== undefined) return s.time; // D19 §3: computed from the master gloss (tools/build.py, applyFacade)
  if (C.explainLang !== C.masterLang) return null; // a translated gloss is never read
  const X = C.lang[code],
    spec = CLOCK[code];
  if (!X || !spec) return null;
  const ws = flatWords(s),
    isClock = (k: Token): boolean => !!k.l && sensesOf(X, k.l).includes('time.oclock') && !/(^|;)(PL|DU)(;|$)/.test(k.f || ''),
    i = ws.findIndex(isClock);
  if (i < 0 || ws.filter(isClock).length > 1) return null; // one time per sentence
  let h: number | null = null,
    hi = -1;
  for (let d = 1; d <= 2 && h == null; d++) {
    const w = ws[i + spec.side * d];
    if (!w || !w.l) continue;
    const v = spec.num === 'ord' ? ordOf(X, w.l) : numOf(X, w.l);
    if (v != null) {
      h = v;
      hi = i + spec.side * d;
    }
  }
  if (h == null || h < 1 || h > 24) return null;
  const isHalf = (w: Token): boolean => sensesOf(X, w.l).includes('num.half'),
    isQuarter = (w: Token): boolean => sensesOf(X, w.l).includes('num.quarter');
  const end = Math.max(i, hi);
  if (ws.slice(0, end + 1).some(w => isHalf(w) || isQuarter(w))) return null; // German halb vier (= 3:30), a quarter to …: not read here
  let m = 0;
  const next = ws.slice(end + 1, end + 4);
  for (let j = 0; j < next.length; j++) {
    const w = next[j] as Token;
    if (isHalf(w)) {
      m = 30;
      break;
    }
    if (isQuarter(w)) {
      m = 15;
      break;
    }
    if (numOf(X, w.l) != null) {
      const after = next[j + 1];
      if (numOf(X, w.l) === 1 && after && isQuarter(after)) {
        m = 15;
        break;
      }
      return null;
    } // zh 一刻 = a quarter; minutes in numbers (三点十分, שָׁלוֹשׁ וְעֶשְׂרִים): not read here
  }
  // the gloss must confirm it (in English: "at six", "six o'clock", "half past three"; any language: "6:30")
  const g = (s.gloss || '').toLowerCase().replace(/’/g, "'"),
    hw = h <= 20 ? String(EN_CARD[h]) : String(h);
  const digits = new RegExp(`\\b${h}:${String(m).padStart(2, '0')}\\b`).test(g);
  if (!digits && /\d:\d\d/.test(g)) return null;
  const enHour =
    new RegExp(`\\b(at|by|until|till|from|since|after|before) (${hw}|${h})\\b`).test(g) ||
    new RegExp(`\\b(${hw}|${h}) o'clock`).test(g) ||
    new RegExp(`\\b(half|quarter) past (${hw}|${h})\\b`).test(g);
  const enMin =
    m === 0
      ? !/\b(half|quarter|past|to|minutes?)\b/.test(g.replace(/\b(at|by|until|from|since|after|before) /g, ''))
      : m === 30
        ? new RegExp(`half past (${hw}|${h})\\b`).test(g)
        : new RegExp(`quarter past (${hw}|${h})\\b`).test(g);
  return digits || (C.masterLang === 'en' && enHour && enMin) ? { h, m } : null;
}
/** The date a bank sentence names → {d, m} or null (a day number or ordinal next to a month word; the gloss must confirm it). */
export function dateOf(C: Course, code: string, s: BankSentence): unknown {
  if (s.date !== undefined) return s.date; // D19 §3: computed from the master gloss (tools/build.py, applyFacade)
  if (C.explainLang !== C.masterLang) return null; // a translated gloss is never read
  const X = C.lang[code];
  if (!X) return null;
  const ws = flatWords(s);
  const isMonth = (k: Token): boolean => !!k.l && sensesOf(X, k.l).some(c => MONTHS.includes(c)),
    mi = ws.findIndex(isMonth);
  if (mi < 0 || ws.filter(isMonth).length > 1) return null;
  const mc = String(sensesOf(X, ws[mi]?.l).find(c => MONTHS.includes(c))),
    m = MONTHS.indexOf(mc) + 1;
  const between = (w: Token | undefined): boolean =>
    !!w && !!w.l && (['ADP', 'DET'].includes(String(X.lex[w.l]?.pos)) || !!X.lex[w.l]?.prefix); // am dritten März, الْخَامِسُ مِنْ مَايُو, אַרְבָּעָה בְּ־יוּלִי
  const near: { d: number; v: number }[] = [];
  for (const d of [-2, -1, 1, 2]) {
    const w = ws[mi + d];
    if (!w || !w.l) continue;
    if (Math.abs(d) === 2 && !between(ws[mi + d / 2])) continue;
    const v = ordOf(X, w.l) ?? numOf(X, w.l);
    if (v != null && v >= 1 && v <= 31) near.push({ d: Math.abs(d), v });
  }
  near.sort((a, b) => a.d - b.d);
  const n0 = near[0],
    n1 = near[1];
  if (!n0 || (n1 && n1.d === n0.d && n1.v !== n0.v)) return null;
  const day = n0.v,
    g = (s.gloss || '').toLowerCase(),
    mg = (C.concepts[mc]?.gloss || '').toLowerCase();
  const D = `(${day}(st|nd|rd|th)?${C.masterLang === 'en' && EN_ORD[day] ? '|' + EN_ORD[day] : ''})`; // i18n-ignore (a regular expression over English glosses)
  const ok =
    mg &&
    (new RegExp(`\\b(the )?${D} of ${mg}\\b`).test(g) ||
      new RegExp(`\\b${mg} ${D}\\b`).test(g) ||
      new RegExp(`\\b${D}\\.? ?${mg}\\b`).test(g));
  return ok ? { d: day, m } : null;
}
