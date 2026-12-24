/**
 * P7 — production and reading (engine/langcore.js §P7, lines ~3317–3811; docs/LANGUAGES.md §6.5, §7.1 (3), §8 Tutor):
 * translation, rewriting, writing, graded readers, numbers / clock / date, register, the tutor's context. Every automatic answer
 * comes from stored data (the bank, the lexicon). The section is ported here piece by piece; the core already needs the time and
 * the date a bank sentence names (facades keep them, computed from the master).
 */
import { canon, cellHas, codePoints, decapFirst, hasMarks, nfc, stripMarks } from './lang-basics.ts';
import { tokenize } from './lang-sentences.ts';
import type { BankSentence, Course, CourseLang, KnownIds, Lex, Token } from './lang-types.ts';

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

/* ---------- typed sentences and number words: the part of P7 that P9 (listening and speaking) checks answers with ----------
   (sameWords, typedAnswer, numberWords, numberWord, heAnd: the rest of P7 is ported with its section) */
const readKey = (l: string | undefined, f: string | null | undefined): string => String(l) + '|' + (f ? canon(f) : '');
/** Does a typed text say exactly the words (lexeme + form) of a stored sentence, spelled any way the form index accepts
    (without vowel marks, full spelling, a capital at the start …)? Word order and every form must be the same. */
export function sameWords(C: Course, code: string, s: { tokens?: Token[] }, text: string): boolean {
  const X = C.lang[code] as CourseLang,
    typed = tokenize(C, code, text).filter(k => !k.p),
    stored = flatWords(s),
    flat: { t: string; keys: string[] }[] = [];
  for (const k of typed) {
    if (k.parts) k.parts.forEach(p => flat.push({ t: p.t, keys: p.matches.map(m => readKey(m.l, m.f)) }));
    else flat.push({ t: k.t, keys: k.matches.map(m => readKey(m.l, m.f)) });
  }
  if (flat.length !== stored.length) return false;
  const plain = (w: string): string => stripMarks(code, nfc(w)).toLowerCase();
  return stored.every((k, i) => {
    const w = flat[i] as { t: string; keys: string[] };
    if (k.name || !k.l) return plain(w.t) === plain(k.t); // a name: the same name
    const lx: Lex | undefined = X.lex[k.l];
    if (hasMarks(code, w.t) && nfc(w.t) !== nfc(k.t) && !Object.values(lx?.forms || {}).some(f => nfc(f) === nfc(w.t))) return false; // vowel marks written must be right
    if (w.keys.includes(readKey(k.l, k.f))) return true;
    if (!k.f && w.keys.some(x => x.startsWith(String(k.l) + '|'))) return true; // an invariant word or a prefix: the same word
    const kf = k.f,
      cell = kf && Object.keys(lx?.forms || {}).find(c => canon(c) === canon(kf)),
      alt = cell ? (lx?.formsAlt || {})[cell] || [] : []; // Onkel / Onkels
    return alt.some(a => plain(a) === plain(w.t));
  });
}
/** A typed answer to a sentence (translate, rewrite with a stored variant) → {ok, how: 'exact' | 'variant' | null}.
    Accepted: the sentence, its alts, and every orthographic variant the form index reads as the same words (without vowel
    marks, the full spelling, a capital at the start …). Anything else is not decided here: the UI may send it to the AI, labelled "AI-judged". */
export function typedAnswer(
  C: Course,
  code: string,
  s: { text: string; alts?: string[]; tokens?: Token[] },
  text: unknown,
  alts?: readonly string[] | null,
): { ok: boolean; how: 'exact' | 'variant' | null } {
  const want = [s.text, ...(s.alts || []), ...(alts || [])];
  const typed = text == null ? '' : typeof text === 'string' ? text : nfc(text);
  if (!typed.trim()) return { ok: false, how: null };
  // letters as written (German nouns keep their capital), only the first letter of the answer is free; punctuation and spaces do not count
  const norm = (t: string): string => {
    const x = nfc(t)
      .replace(/[\p{P}\s]+/gu, ' ')
      .trim();
    return C.lang[code]?.language.capitalizeFirst ? decapFirst(x) : x.toLowerCase();
  };
  const bare = !hasMarks(code, typed);
  if (want.some(a => norm(a) === norm(typed) || (bare && norm(stripMarks(code, a)) === norm(typed)))) return { ok: true, how: 'exact' };
  if (sameWords(C, code, s, typed)) return { ok: true, how: 'variant' };
  return { ok: false, how: null };
}
/** The stored number words of a language: n → [lexeme ids] (only known ones when K is given). */
export function numberWords(C: Course, code: string, K?: ReadonlySet<string> | null): Record<number, string[]> {
  const X = C.lang[code] as CourseLang,
    out: Record<number, string[]> = {};
  for (const [id, x] of Object.entries(X.lex)) {
    const n = numOf(X, id);
    if (n == null || x.pos !== 'NUM' || (K && !K.has(id))) continue;
    (out[n] = out[n] || []).push(id);
  }
  return out;
}
const findCell = (lx: Lex, ...tagSets: (readonly string[])[]): string | null => {
  const f = lx.forms || {};
  for (const tags of tagSets) {
    const c = Object.keys(f).find(x => cellHas(x, tags) && !/(^|;)(CONST|PFX|ALT)(;|$)/.test(x));
    if (c) return f[c] ?? null;
  }
  return null;
};
/** A number word in the form used when counting things of one gender (ar / he; MASC is the form used with masculine nouns). */
function numberForm(C: Course, code: string, id: string, gender: string): string | null {
  const lx = C.lang[code]?.lex[id];
  if (!lx) return null;
  if (!Object.keys(lx.forms || {}).length) return lx.lemma;
  if (code === 'ar') return findCell(lx, ['NOM', gender, 'INDF'], ['NOM', gender], ['NOM', 'INDF'], ['NOM']) || lx.lemma;
  return findCell(lx, [gender], []) || lx.lemma;
}
/** Hebrew וְ "and" before a word: וּ before a shva and before ב מ פ, וַ / וֶ / וָ before a hataf; null where the course has no rule (a begadkefat letter with dagesh). */
export function heAnd(word: unknown): string | null {
  const w = nfc(word),
    cs = codePoints(w),
    first = String(cs[0]),
    marks: string[] = [];
  for (let i = 1; i < cs.length && /\p{M}/u.test(String(cs[i])); i++) marks.push(String(cs[i]));
  if ('\u05d1\u05d2\u05d3\u05db\u05e4\u05ea'.includes(first) && marks.includes('\u05bc')) return null;
  if (marks.includes('\u05b0') || '\u05d1\u05de\u05e4'.includes(first)) return nfc('\u05d5\u05bc' + w);
  if (marks.includes('\u05b2')) return nfc('\u05d5\u05b7' + w);
  if (marks.includes('\u05b1')) return nfc('\u05d5\u05b6' + w);
  if (marks.includes('\u05b3')) return nfc('\u05d5\u05b8' + w);
  return nfc('\u05d5\u05b0' + w);
}
/** The number n in words, built from the stored number words (deterministic): 0–20, the tens, 100, 1000 as stored; 21–99 as the
    language builds them (de einundzwanzig, zh 二十一, ar: unit + وَ + ten, he: ten + וְ + unit).
    opts: {gender: 'MASC' | 'FEM' (ar, he), K: only known words}. → {text, lex: [ids]} or null when the course cannot say it. */
export function numberWord(
  C: Course,
  code: string,
  n: number,
  opts: { gender?: string; K?: KnownIds | ReadonlySet<string> | null } = {},
): { text: string; lex: string[] } | null {
  const X = C.lang[code] as CourseLang,
    W = numberWords(C, code),
    g = opts.gender || 'MASC',
    K = opts.K;
  const lemma = (id: string): string => String(X.lex[id]?.lemma);
  const pick = (v: number): string | null =>
    (W[v] || []).filter(id => !(code === 'zh' && v === 2 && X.lex[id]?.lemma === '\u4e24'))[0] || null; // zh: 二 inside numbers, 两 only before a measure word
  const ok = (ids: readonly string[]): boolean => !K || ids.every(id => K.has(id));
  const one = (v: number): { text: string; lex: string[] } | null => {
    const id = pick(v);
    if (!id) return null;
    return { text: String(code === 'ar' || code === 'he' ? numberForm(C, code, id, g) : lemma(id)), lex: [id] };
  };
  if (W[n]) {
    const r = one(n);
    return r && ok(r.lex) ? r : null;
  }
  if (n < 21 || n > 99) return null;
  const u = n % 10,
    t = n - u,
    ui = pick(u),
    ti = pick(t);
  if (!ui || !ti) return null;
  const andId = Object.keys(X.lex).find(
    id => (X.lex[id]?.senses || []).includes('conj.and') && (code === 'de' || code === 'zh' || X.lex[id]?.prefix),
  );
  let text: string;
  const lex = [ui, ti];
  if (code === 'de') {
    // einundzwanzig: eins loses its s
    if (!andId) return null;
    text = (u === 1 ? 'ein' : lemma(ui)) + lemma(andId) + lemma(ti);
    lex.push(andId);
  } else if (code === 'zh')
    text = lemma(ti) + lemma(ui); // 二十 + 一
  else if (code === 'ar') {
    // 21 with a feminine noun is إِحْدَى وَعِشْرُونَ: not built here
    if (!andId || (g === 'FEM' && u === 1)) return null;
    text = String(numberForm(C, code, ui, g)) + ' ' + nfc(lemma(andId) + String(numberForm(C, code, ti, g)));
    lex.push(andId);
  } else if (code === 'he') {
    const a = heAnd(numberForm(C, code, ui, g));
    if (!andId || !a) return null;
    text = lemma(ti) + ' ' + a;
    lex.push(andId);
  } else return null;
  return ok(lex) ? { text: nfc(text), lex } : null;
}
