/**
 * P7 — production and reading (engine/langcore.js §P7, lines ~3317–3811; docs/LANGUAGES.md §6.5, §7.1 (3), §8 Tutor):
 * translation, rewriting, writing, graded readers, numbers / clock / date, register, the tutor's context. Every automatic answer
 * comes from stored data (the bank, the lexicon); an AI model only grades open answers (labelled "AI-judged" by the UI) and talks in
 * the tutor — what it writes is tokenized and checked against the form index. The module registers its exercise types (GEN).
 */
import { textOf } from '../../../kernel/text.ts';
import { canon, cellHas, decapFirst, hasMarks, joinTokens, nfc, shuffled, stripMarks, uniqStr } from './lang-basics.ts';
import { lessonFunctions } from './lang-course.ts';
import { cmpText, endPunct, registerGenerators, sentenceTiles, wrongTile, type ExerciseItem } from './lang-exercises.ts';
import { GENDER_WORD, VARIANT_KEY, variantLabel } from './lang-labels.ts';
import { functionState, known } from './lang-learner.ts';
import { nativeRule, ruleLangs, type Native } from './lang-native.ts';
import { selectSentences, tokenize, type Selected, type TextToken } from './lang-sentences.ts';
import { lcEn, lcU, lcX } from './lang-text.ts';
import type { BankSentence, Course, CourseLang, Known, Learner, Lexeme, Rng, Sentence, Token } from './lang-types.ts';

const glossOfLex = (C: Course, X: CourseLang, l: string): string => {
  const x = X.lex[l];
  if (!x) return '';
  const c = (x.senses || [])[0];
  return c ? C.concepts[c]?.gloss || c : x.role || '';
};
const langOf = (C: Course, code: string): CourseLang => C.lang[code] as CourseLang;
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

/* ---------- typed answers and texts checked against the form index ---------- */
const readKey = (l: string, f: string | null | undefined): string => l + '|' + (f ? canon(f) : '');
/** Does a typed text say exactly the words (lexeme + form) of a stored sentence, spelled any way the form index accepts
    (without vowel marks, full spelling, a capital at the start …)? Word order and every form must be the same. */
export function sameWords(C: Course, code: string, s: { tokens?: Token[] }, text: string): boolean {
  const X = langOf(C, code),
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
    const l = k.l;
    if (hasMarks(code, w.t) && nfc(w.t) !== nfc(k.t) && !Object.values(X.lex[l]?.forms || {}).some(f => nfc(f) === nfc(w.t))) return false; // vowel marks written must be right
    if (w.keys.includes(readKey(l, k.f))) return true;
    if (!k.f && w.keys.some(x => x.startsWith(l + '|'))) return true; // an invariant word or a prefix: the same word
    const lx = X.lex[l],
      cell = k.f && Object.keys(lx?.forms || {}).find(c => canon(c) === canon(k.f)),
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
  if (!textOf(text || '').trim()) return { ok: false, how: null };
  // letters as written (German nouns keep their capital), only the first letter of the answer is free; punctuation and spaces do not count
  const norm = (t: unknown): string => {
    const x = nfc(t)
      .replace(/[\p{P}\s]+/gu, ' ')
      .trim();
    return langOf(C, code).language.capitalizeFirst ? decapFirst(x) : x.toLowerCase();
  };
  const bare = !hasMarks(code, text);
  if (want.some(a => norm(a) === norm(text) || (bare && norm(stripMarks(code, a)) === norm(text)))) return { ok: true, how: 'exact' };
  if (sameWords(C, code, s, text as string)) return { ok: true, how: 'variant' };
  return { ok: false, how: null };
}
export interface CheckedText {
  tokens: TextToken[];
  words: { t: string; l: string | null; known: boolean; inCourse: boolean }[];
  unknown: string[];
  unlearned: string[];
}
/** A text written by the learner or by an AI, checked against the form index (§7.2): every word with its reading.
    → {tokens, words: [{t, l, known, inCourse}], unknown: [not in the course], unlearned: [lexeme ids in the course, not known yet]} */
export function checkText(C: Course, code: string, text: string, knownSet?: ReadonlySet<string> | null): CheckedText {
  const X = langOf(C, code),
    tokens = tokenize(C, code, text),
    words: CheckedText['words'] = [],
    unlearned: string[] = [],
    unknown: string[] = [];
  for (const k of tokens) {
    if (k.p) continue;
    if (k.unknown) {
      words.push({ t: k.t, l: null, known: false, inCourse: false });
      unknown.push(k.t);
      continue;
    }
    const ids = k.parts ? k.parts.map(p => p.matches.map(m => m.l)) : [k.matches.map(m => m.l)];
    const content = ids[ids.length - 1] as string[],
      kn = !knownSet || ids.every(alts => alts.some(l => knownSet.has(l)));
    const l = content.find(x => knownSet?.has(x)) || content[0] || null;
    words.push({ t: k.t, l, known: kn, inCourse: true });
    if (!kn)
      for (const alts of ids)
        if (!alts.some(x => knownSet.has(x)) && X.lex[alts[0] as string] && !unlearned.includes(alts[0] as string))
          unlearned.push(alts[0] as string);
  }
  return { tokens, words, unknown, unlearned };
}

/* ---------- translate: the meaning → the sentence (early: tiles, later typed) ---------- */
export interface ProdOptions {
  k?: Known | null | undefined;
  rng?: Rng | undefined;
  max?: number | undefined;
  fn?: string | undefined;
  mode?: unknown;
  kind?: string | undefined;
  sentences?: readonly Selected[] | null | undefined;
  strictKnown?: boolean | undefined;
  variants?: boolean | undefined;
  functions?: readonly string[] | null | undefined;
  storedOnly?: boolean | undefined;
  node?: string | undefined;
  size?: number | undefined;
  maxUnknown?: number | undefined;
  perFamily?: number | undefined;
  n?: number | undefined;
}
export function translateItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code);
  const pool =
    opts.sentences ||
    selectSentences(C, code, {
      known: k.R,
      maxUnknown: opts.strictKnown ? 0 : 'auto',
      variants: opts.variants ?? true,
      ...(opts.functions ? { functions: opts.functions } : {}),
    });
  const out: ExerciseItem[] = [],
    seen = new Set<string>();
  for (const s of shuffled(pool, rng)) {
    if (!s.gloss || seen.has(s.gloss) || (s.nwords || 0) < 2) continue;
    seen.add(s.gloss);
    const unknown = (s.unknown as string[] | undefined) || s.req.filter(l => !k.R.has(l));
    // typed once every word of the sentence is known for production (§5.3 P); tiles before (or when asked)
    const typed = opts.mode === 'typed' || (opts.mode !== 'tiles' && s.req.every(l => k.P.has(l)));
    const tiles = sentenceTiles(s),
      wt = wrongTile(C, code, s, rng);
    out.push({
      type: 'translate',
      kind: 'translate',
      mode: typed ? 'typed' : 'tiles',
      ...(opts.fn ? { fn: opts.fn } : {}),
      lang: code,
      sentence: s.id,
      gloss: s.gloss,
      answers: [s.text, ...(s.alts || [])],
      tiles: shuffled(wt ? [...tiles, wt] : tiles, rng),
      size: tiles.length,
      punct: endPunct(s),
      why: s.text,
      unknown,
    });
    if (out.length >= (opts.max ?? 8)) break;
  }
  return out;
}
/* rewrite / expand: the same sentence under a constraint. A constraint the bank holds a variant for (negative, question, plural …)
   has stored answers (decided here); a paraphrase or an added detail is open: AI-judged, with the known-vocabulary check. */
const EXPAND: readonly { id: string; key: string; need: (x: Lexeme) => boolean }[] = [
  { id: 'time', key: 'lc.ui.expand.time', need: x => (x.senses || []).some(c => /^time\./.test(c)) || x.pos === 'ADV' },
  { id: 'place', key: 'lc.ui.expand.place', need: x => (x.senses || []).some(c => /^place\./.test(c)) },
  { id: 'describe', key: 'lc.ui.expand.describe', need: x => x.pos === 'ADJ' },
  { id: 'reason', key: 'lc.ui.expand.reason', need: x => (x.senses || []).includes('conj.because') },
  { id: 'and', key: 'lc.ui.expand.and', need: x => (x.senses || []).some(c => c === 'conj.and' || c === 'conj.but') },
];
/** A constraint shown to the learner, back in English for the AI's prompt (the prompts stay English): the expand / rewrite texts and the variant labels. */
function constraintEn(text: unknown): string {
  const keys = [
    ...EXPAND.map(e => e.key),
    'lc.ui.rewrite.otherWords',
    ...new Set(Object.values(VARIANT_KEY).flatMap(m => Object.values(m))),
  ];
  const one = (t: string): string => {
    const k = keys.find(x => lcU(x) === t);
    return k ? lcEn(k) : t;
  };
  return textOf(text || '')
    .split(' · ')
    .map(one)
    .join(' · ');
}
export function rewriteItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    K = k.R,
    max = opts.max ?? 6;
  const byBase: Record<string, Sentence[]> = {};
  for (const s of X.sentences) if (s.variantOf) (byBase[s.variantOf] = byBase[s.variantOf] || []).push(s);
  const fits = (s: Sentence): boolean => s.req.filter(l => !K.has(l)).length <= s.cap;
  const can = EXPAND.filter(e => [...K].some(l => X.lex[l] && e.need(X.lex[l])));
  const out: ExerciseItem[] = [];
  for (const s of shuffled(selectSentences(C, code, { known: K, maxUnknown: 'auto', variants: false }), rng)) {
    if (!s.gloss || (s.nwords || 0) < 2) continue;
    const vs = (byBase[s.id] || []).filter(fits);
    const kind = opts.kind || (vs.length && rng() < 0.6 ? 'rewrite' : rng() < 0.5 ? 'expand' : 'rewrite');
    const base = { type: 'rewrite', lang: code, sentence: s.id, source: s.text, sourceGloss: s.gloss, unknown: s.unknown };
    if (kind === 'rewrite' && vs.length) {
      const v = vs[Math.floor(rng() * vs.length)] as Sentence;
      out.push({
        ...base,
        kind: 'rewrite',
        constraint: variantLabel(v.variant),
        target: v.id,
        gloss: v.gloss,
        answers: [v.text, ...(v.alts || [])],
        why: v.text,
      });
    } else if (kind === 'rewrite' && !opts.storedOnly)
      out.push({ ...base, kind: 'rewrite', constraint: lcU('lc.ui.rewrite.otherWords'), answers: [] });
    else if (kind === 'expand' && can.length) {
      const e = can[Math.floor(rng() * can.length)] as (typeof EXPAND)[number];
      out.push({ ...base, kind: 'expand', constraint: lcU(e.key), expand: e.id, answers: [] });
    }
    if (out.length >= max) break;
  }
  return out;
}
/* guided_compose: a prompt (or a picture) + required words → the learner writes a few sentences → the AI rubric per aspect */
const TEXT_TYPES = [
  { id: 'message', sentences: '2–3' },
  { id: 'description', sentences: '3–4' },
  { id: 'narration', sentences: '3–5' },
]; // the task: lc.ui.compose.task
export interface ComposeTask {
  type: 'compose';
  kind: 'compose';
  lang: string;
  node: string;
  topic: unknown;
  textType: string;
  prompt: string;
  required: string[];
  picture: string | null;
}
export function composeTask(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ComposeTask | null {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code);
  const content = (l: string): boolean => ['NOUN', 'VERB', 'ADJ'].includes(String(X.lex[l]?.pos)) && !!(X.lex[l]?.senses || []).length;
  // the topic: the node asked for, else one of the learner's latest nodes with at least 3 known content words
  const cand = (opts.node ? [opts.node] : C.order.slice().reverse()).filter(
    nid => (X.byNode[nid] || []).filter(l => k.R.has(l) && content(l)).length >= 3,
  );
  const nid = opts.node && cand.includes(opts.node) ? opts.node : cand[Math.floor(rng() * Math.min(3, cand.length))];
  if (!nid) return null;
  const words = shuffled(
    (X.byNode[nid] || []).filter(l => k.R.has(l) && content(l)),
    rng,
  );
  const required: string[] = [];
  for (const pos of ['NOUN', 'VERB', 'ADJ']) {
    const w = words.find(l => X.lex[l]?.pos === pos && !required.includes(l));
    if (w) required.push(w);
  }
  for (const w of words) if (required.length < 3 && !required.includes(w)) required.push(w);
  const pastKnown = X.grammar['fn.past'] && [...k.R].some(l => X.lex[l]?.pos === 'VERB') && functionState(C, L, code, 'fn.past') !== 'new';
  const tt = TEXT_TYPES[k.R.size < 150 ? 0 : pastKnown && rng() < 0.4 ? 2 : Math.floor(rng() * 2)] as (typeof TEXT_TYPES)[number];
  const node = C.nodes[nid] as NonNullable<Course['nodes'][string]>;
  const pic =
    ((node.concepts as string[] | undefined) || []).find(
      cid => C.concepts[cid]?.media && (X.byConcept[cid] || []).some(l => required.includes(l)),
    ) || null;
  return {
    type: 'compose',
    kind: 'compose',
    lang: code,
    node: nid,
    topic: node.title,
    textType: tt.id,
    prompt: lcU('lc.ui.compose.task', { type: tt.id, sentences: tt.sentences, topic: node.title as string }),
    required,
    picture: pic,
  };
}
/** The deterministic part of judging a written text: which required words it uses (in any form), which words are new or not in the course. */
export function composeCheck(
  C: Course,
  code: string,
  text: string,
  task: { required?: string[] | undefined },
  knownSet?: ReadonlySet<string> | null,
): CheckedText & { used: string[]; missing: string[]; sentences: number } {
  const r = checkText(C, code, text, knownSet),
    used = new Set<string>();
  for (const k of r.tokens) {
    if (k.p || k.unknown) continue;
    for (const ids of k.parts ? k.parts.map(p => p.matches) : [k.matches])
      for (const m of ids) if ((task.required || []).includes(m.l)) used.add(m.l);
  }
  const sentences = (textOf(text).match(/[^.!?。！？؟]+[.!?。！？؟]*/g) || []).filter(x => x.trim()).length;
  return { ...r, used: [...used], missing: (task.required || []).filter(l => !used.has(l)), sentences };
}

/* ---------- graded_reader: texts made of bank sentences of related frames, at most one unknown word per sentence (§3.8) ---------- */
export const frameFamily = (id: unknown): string => {
  const f = textOf(id || '').split('.')[1] || textOf(id);
  return f === 'notlike' ? 'like' : f;
};
export interface ReaderText {
  id: string;
  lang: string;
  family: string;
  title: string;
  pattern: string;
  frames: string[];
  sentences: string[];
  unknown: string[];
}
export function readerTexts(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ReaderText[] {
  const X = langOf(C, code),
    k = opts.k || known(C, L, code),
    K = k.R,
    size = opts.size || 6;
  const fam: Record<string, { s: Sentence; unknown: string[] }[]> = {};
  for (const s of X.sentences) {
    if (s.variantOf || !s.gloss) continue;
    const unknown = s.req.filter(l => !K.has(l));
    if (unknown.length > (K.strict ? 0 : (opts.maxUnknown ?? 1))) continue;
    const f = frameFamily(s.frame);
    (fam[f] = fam[f] || []).push({ s, unknown });
  }
  const out: ReaderText[] = [];
  for (const [f, list] of Object.entries(fam)) {
    const seen = new Set<unknown>(),
      uniq = list
        .filter(x => !seen.has(x.s.gloss) && seen.add(x.s.gloss))
        .sort((a, b) => a.unknown.length - b.unknown.length || (a.s.id < b.s.id ? -1 : 1));
    if (uniq.length < 4) continue;
    for (let i = 0; i + 3 < uniq.length && out.filter(t => t.family === f).length < (opts.perFamily || 3); i += size) {
      const part = uniq.slice(i, i + size).sort((a, b) => (a.s.id < b.s.id ? -1 : 1));
      if (part.length < 4) break;
      const frames: Record<string, number> = {};
      part.forEach(x => (frames[String(x.s.frame)] = (frames[String(x.s.frame)] || 0) + 1));
      const main = (Object.entries(frames).sort((a, b) => b[1] - a[1])[0] as [string, number])[0];
      const unknown = uniqStr(part.flatMap(x => x.unknown));
      const lead = ((part[0] as { s: Sentence }).s.gloss || '').replace(/[.!?。！？]+$/, '').trim(); // titled by its first sentence, not by the frame's pattern (PERSON is ADJECTIVE)
      const meaning = C.frames[main]?.meaning as string | undefined;
      out.push({
        id: `${code}:${f}:${i / size}`,
        lang: code,
        family: f,
        title: lead ? `${lead} …` : (meaning || f).replace(/\s*\(.*?\)\s*/g, ' ').trim(),
        pattern: meaning || f,
        frames: Object.keys(frames),
        sentences: part.map(x => x.s.id),
        unknown,
      });
    }
  }
  return out.sort((a, b) => a.unknown.length - b.unknown.length || b.sentences.length - a.sentences.length || (a.id < b.id ? -1 : 1));
}
/** Comprehension questions of a text: "Which of these does the text say?" — the meaning of one of its sentences among meanings
    of sentences of the same frames that are not in the text (never one that means the same). Answers from the stored glosses. */
export function readerQuestions(
  C: Course,
  L: Learner,
  code: string,
  text: { id: string; family: string; sentences: string[] },
  opts: ProdOptions = {},
): ExerciseItem[] {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    n = opts.n || 3,
    ids = new Set(text.sentences);
  const conceptKey = (o: Sentence): string =>
    o.req
      .map(l => (X.lex[l]?.senses || [])[0] || l)
      .sort()
      .join('|');
  const inText = text.sentences.map(id => X.sentenceById[id] as Sentence),
    glosses = new Set(inText.map(s => s.gloss)),
    keys = new Set(inText.map(conceptKey));
  const pool = X.sentences.filter(
    o => !ids.has(o.id) && o.gloss && !glosses.has(o.gloss) && !keys.has(conceptKey(o)) && frameFamily(o.frame) === text.family,
  );
  const wide = X.sentences.filter(o => !ids.has(o.id) && o.gloss && !glosses.has(o.gloss) && !keys.has(conceptKey(o)));
  const out: ExerciseItem[] = [];
  for (const s of shuffled(inText, rng)) {
    const wrong = uniqStr([...shuffled(pool, rng), ...shuffled(wide, rng)].map(o => o.gloss)).slice(0, 3);
    if (wrong.length < 2) continue;
    out.push({
      type: 'choose',
      kind: 'quiz',
      reader: text.id,
      lang: code,
      sentence: s.id,
      prompt: lcU('lc.ui.ask.textSays'),
      ask: '',
      options: shuffled([s.gloss, ...wrong], rng),
      answer: s.gloss,
      why: s.gloss,
    });
    if (out.length >= n) break;
  }
  return out;
}

/* ---------- number_words: digits ↔ words, from the number words of the lexicon (concepts num.N) and the way the language builds 21–99 ---------- */
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export const digitsIn = (code: string, n: unknown): string =>
  code === 'ar' ? String(n).replace(/\d/g, d => AR_DIGITS[Number(d)] as string) : String(n);
/** The stored number words of a language: n → [lexeme ids] (only known ones when K is given). */
export function numberWords(C: Course, code: string, K?: ReadonlySet<string> | null): Record<number, string[]> {
  const X = langOf(C, code),
    out: Record<number, string[]> = {};
  for (const [id, x] of Object.entries(X.lex)) {
    const n = numOf(X, id);
    if (n == null || x.pos !== 'NUM' || (K && !K.has(id))) continue;
    (out[n] = out[n] || []).push(id);
  }
  return out;
}
const findCell = (lx: Lexeme, ...tagSets: string[][]): string | null => {
  const f = lx.forms || {};
  for (const tags of tagSets) {
    const c = Object.keys(f).find(x => cellHas(x, tags) && !/(^|;)(CONST|PFX|ALT)(;|$)/.test(x));
    if (c) return f[c] as string;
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
/* i18n-ignore-start (Hebrew letters and points) */
const HE_DAGESH = '\u05bc',
  HE_SHVA = '\u05b0',
  HE_HATAF_PATAH = '\u05b2',
  HE_HATAF_SEGOL = '\u05b1',
  HE_HATAF_QAMATS = '\u05b3',
  HE_VAV = '\u05d5';
/** Hebrew וְ "and" before a word: וּ before a shva and before ב מ פ, וַ / וֶ / וָ before a hataf; null where the course has no rule (a begadkefat letter with dagesh). */
export function heAnd(word: string): string | null {
  const cs = Array.from(nfc(word)),
    first = cs[0] as string,
    marks: string[] = [];
  for (let i = 1; i < cs.length && /\p{M}/u.test(cs[i] as string); i++) marks.push(cs[i] as string);
  if ('\u05d1\u05d2\u05d3\u05db\u05e4\u05ea'.includes(first) && marks.includes(HE_DAGESH)) return null;
  if (marks.includes(HE_SHVA) || '\u05d1\u05de\u05e4'.includes(first)) return nfc(HE_VAV + HE_DAGESH + word);
  if (marks.includes(HE_HATAF_PATAH)) return nfc(HE_VAV + '\u05b7' + word);
  if (marks.includes(HE_HATAF_SEGOL)) return nfc(HE_VAV + '\u05b6' + word);
  if (marks.includes(HE_HATAF_QAMATS)) return nfc(HE_VAV + '\u05b8' + word);
  return nfc(HE_VAV + HE_SHVA + word);
}
/* i18n-ignore-end */
/** The number n in words, built from the stored number words (deterministic): 0–20, the tens, 100, 1000 as stored; 21–99 as the
    language builds them (de einundzwanzig, zh 二十一, ar وَاحِدٌ وَعِشْرُونَ — unit + وَ + ten —, he עֶשְׂרִים וְאַחַת — ten + וְ + unit).
    opts: {gender: 'MASC' | 'FEM' (ar, he), K: only known words}. → {text, lex: [ids]} or null when the course cannot say it. */
export function numberWord(
  C: Course,
  code: string,
  n: number,
  opts: { gender?: string | undefined; K?: ReadonlySet<string> | null | undefined } = {},
): { text: string; lex: string[] } | null {
  const X = langOf(C, code),
    W = numberWords(C, code),
    g = opts.gender || 'MASC',
    K = opts.K;
  const lexOf = (id: string): Lexeme => X.lex[id] as Lexeme;
  const pick = (v: number): string | null => (W[v] || []).filter(id => !(code === 'zh' && v === 2 && lexOf(id).lemma === '两'))[0] || null; // zh: 二 inside numbers, 两 only before a measure word
  const ok = (ids: string[]): boolean => !K || ids.every(id => K.has(id));
  const one = (v: number): { text: string; lex: string[] } | null => {
    const id = pick(v);
    if (!id) return null;
    return { text: (code === 'ar' || code === 'he' ? numberForm(C, code, id, g) : lexOf(id).lemma) as string, lex: [id] };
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
    id => (lexOf(id).senses || []).includes('conj.and') && (code === 'de' || code === 'zh' || lexOf(id).prefix),
  );
  let text: string | null = null;
  const lex = [ui, ti];
  if (code === 'de') {
    if (!andId) return null;
    text = (u === 1 ? 'ein' : lexOf(ui).lemma) + lexOf(andId).lemma + lexOf(ti).lemma; // einundzwanzig: eins loses its s
    lex.push(andId);
  } else if (code === 'zh')
    text = lexOf(ti).lemma + lexOf(ui).lemma; // 二十 + 一
  else if (code === 'ar') {
    if (!andId || (g === 'FEM' && u === 1)) return null;
    text = String(numberForm(C, code, ui, g)) + ' ' + nfc(lexOf(andId).lemma + String(numberForm(C, code, ti, g))); // 21 with a feminine noun is إِحْدَى وَعِشْرُونَ: not built here
    lex.push(andId);
  } else if (code === 'he') {
    const a = heAnd(numberForm(C, code, ui, g) as string);
    if (!andId || !a) return null;
    text = lexOf(ti).lemma + ' ' + a;
    lex.push(andId);
  } else return null;
  return ok(lex) ? { text: nfc(text), lex } : null;
}
/** Numbers that are easily confused with n (13 / 30, 16 / 60, neighbours, swapped digits) — for the wrong options. */
const confusables = (n: number): number[] =>
  uniqStr(
    [
      n < 20 && n > 12 ? (n - 10) * 10 : null,
      n % 10 === 0 && n >= 30 && n <= 90 ? n / 10 + 10 : null,
      n > 9 && n < 100 ? (n % 10) * 10 + Math.floor(n / 10) : null,
      n + 1,
      n - 1,
      n + 10,
      n - 10,
      n + 2,
    ].filter((x): x is number => x != null && x >= 0 && x !== n),
  );
export function numberItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    K = k.R,
    max = opts.max ?? 10,
    out: ExerciseItem[] = [];
  const say = (n: number, g?: string): { text: string; lex: string[] } | null => numberWord(C, code, n, { K, gender: g });
  const range: number[] = [];
  for (let n = 0; n <= 1000; n++) if (say(n)) range.push(n);
  for (const n of shuffled(range, rng)) {
    const w = say(n) as { text: string; lex: string[] };
    const others = confusables(n).filter(x => say(x));
    for (const x of shuffled(range, rng)) if (others.length < 6 && x !== n && !others.includes(x)) others.push(x);
    const wrong = uniqStr(others.map(x => (say(x) as { text: string }).text))
      .filter(t => t !== w.text)
      .slice(0, 3);
    if (wrong.length < 2) continue;
    const masc = code === 'ar' || code === 'he' ? 'yes' : 'no';
    if (rng() < 0.5)
      out.push({
        type: 'number',
        kind: 'digits2word',
        lang: code,
        n,
        prompt: digitsIn(code, n),
        ask: lcU('lc.ui.ask.numberInWords', { masc }),
        options: shuffled([w.text, ...wrong], rng),
        answer: w.text,
        why: `${n} = ${w.text}`,
        lex: w.lex,
      });
    else {
      const ws = others.slice(0, 3).map(String);
      out.push({
        type: 'number',
        kind: 'word2digits',
        lang: code,
        n,
        prompt: w.text,
        ask: lcU('lc.ui.ask.whichNumber'),
        options: shuffled([String(n), ...ws], rng),
        answer: String(n),
        why: `${w.text} = ${n}`,
        lex: w.lex,
      });
    }
    if (out.length >= Math.ceil(max * 0.6)) break;
  }
  out.push(...countingItems(C, L, code, { k, rng, max: max - out.length }));
  return shuffled(out, rng).slice(0, max);
}
/** Counting things: ar / he — the gender of 3–10 is the opposite of the noun's (ar ثَلَاثَةُ كُتُبٍ, he שְׁלוֹשָׁה סְפָרִים: the form in -a with a masculine noun);
    zh — 两 before a measure word (两本书), never 二. Everything from the stored forms, the noun's gender and its measure word. */
export function countingItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    K = k.R,
    out: ExerciseItem[] = [],
    max = opts.max ?? 4;
  if (max <= 0) return out;
  const nouns = shuffled(
    Object.values(X.lex).filter(
      x => K.has(x.id) && x.pos === 'NOUN' && ['MASC', 'FEM'].includes(String(x.gender)) && x.class !== 'collective' && !x.collective,
    ),
    rng,
  );
  if (code === 'ar' || code === 'he') {
    const W = numberWords(C, code, K),
      plCell = code === 'ar' ? ['N', 'GEN', 'PL', 'INDF'] : ['N', 'PL', 'INDF'];
    for (const nn of nouns) {
      const pl = findCell(nn, plCell);
      if (!pl) continue;
      const n = 3 + Math.floor(rng() * 8),
        id = (W[n] || [])[0];
      if (!id) continue;
      const lx = X.lex[id] as Lexeme,
        forms = lx.forms || {},
        cell = (g: string): string | undefined =>
          code === 'ar'
            ? Object.keys(forms).find(c => cellHas(c, ['NOM', g, 'CONST']))
            : Object.keys(forms).find(c => canon(c) === canon('NUM;' + g)); // i18n-ignore (a cell)
      const m = cell('MASC'),
        f = cell('FEM');
      if (!m || !f || forms[m] === forms[f]) continue;
      const right = String(forms[nn.gender === 'MASC' ? m : f]),
        wrong = String(forms[nn.gender === 'MASC' ? f : m]);
      out.push({
        type: 'number',
        kind: 'counting',
        lang: code,
        n,
        noun: nn.id,
        prompt: `${digitsIn(code, n)} × ${nn.lemma}`,
        ask: lcU('lc.ui.ask.countingPlural', { n: String(n), gloss: glossOfLex(C, X, nn.id) }),
        options: shuffled([right + ' ' + pl, wrong + ' ' + pl], rng),
        answer: right + ' ' + pl,
        why: lcX('lc.expl.countingGender', { noun: nn.lemma, gender: GENDER_WORD[String(nn.gender)], phrase: right + ' ' + pl }),
        lex: [id, nn.id],
      });
      if (out.length >= max) break;
    }
  } else if (code === 'zh') {
    const two = Object.keys(X.lex).filter(id => numOf(X, id) === 2),
      liang = two.find(id => X.lex[id]?.lemma === '两'),
      er = two.find(id => X.lex[id]?.lemma === '二');
    if (liang && er && K.has(liang))
      for (const nn of shuffled(
        Object.values(X.lex).filter(x => K.has(x.id) && x.pos === 'NOUN' && (x.measure || []).length),
        rng,
      )) {
        const m = (nn.measure as string[])[0] as string,
          ph = (w: string): string => w + m + nn.lemma;
        out.push({
          type: 'number',
          kind: 'counting',
          lang: code,
          n: 2,
          noun: nn.id,
          prompt: `2 × ${nn.lemma}`,
          ask: lcU('lc.ui.ask.countingTwo', { gloss: glossOfLex(C, X, nn.id) }),
          options: shuffled([ph('两'), ph('二')], rng),
          answer: ph('两'),
          why: lcX('lc.expl.liang', { phrase: ph('两') }),
          lex: [liang, nn.id],
        });
        if (out.length >= max) break;
      }
  }
  return out;
}

/* ---------- clock and date items ---------- */
type HM = { h: number; m: number };
const hm = (t: HM): string => `${t.h}:${String(t.m).padStart(2, '0')}`;
export function clockItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    max = opts.max ?? 6;
  const all = selectSentences(C, code, { known: k.R, maxUnknown: 'auto' })
    .map(s => ({ s, t: clockOf(C, code, s) as HM | null }))
    .filter((x): x is { s: Selected; t: HM } => !!x.t);
  const out: ExerciseItem[] = [];
  for (const { s, t } of shuffled(all, rng)) {
    const times = uniqStr([
      hm(t),
      ...shuffled(
        [
          { h: (t.h % 12) + 1, m: t.m },
          { h: t.h, m: (t.m + 30) % 60 },
          { h: ((t.h + 10) % 12) + 1, m: t.m },
          { h: ((t.h + 5) % 12) + 1, m: t.m === 0 ? 30 : 0 },
        ],
        rng,
      ).map(hm),
    ]).slice(0, 4);
    const others: { s: Selected; t: HM }[] = [];
    for (const o of shuffled(all, rng)) if (hm(o.t) !== hm(t) && !others.some(x => hm(x.t) === hm(o.t))) others.push(o); // other times, one sentence each
    if (others.length >= 2 && rng() < 0.5) {
      out.push({
        type: 'clock',
        kind: 'time2sentence',
        lang: code,
        time: t,
        sentence: s.id,
        ask: lcU('lc.ui.ask.whichSentenceTime'),
        options: shuffled([s.id, ...others.slice(0, 3).map(o => o.s.id)], rng),
        answer: s.id,
        why: `${hm(t)} — ${s.text}`,
        unknown: s.unknown,
      });
    } else
      out.push({
        type: 'clock',
        kind: 'sentence2time',
        lang: code,
        time: t,
        sentence: s.id,
        ask: lcU('lc.ui.ask.whatTime'),
        options: shuffled(times, rng),
        answer: hm(t),
        why: `${s.text} — ${hm(t)}`,
        unknown: s.unknown,
      });
    if (out.length >= max) break;
  }
  return out;
}
type DM = { d: number; m: number };
export function dateItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    K = k.R,
    max = opts.max ?? 8,
    out: ExerciseItem[] = [];
  const words = (cs: string[]): { c: string; i: number; ids: string[] }[] =>
    cs.map((c, i) => ({ c, i, ids: (X.byConcept[c] || []).filter(id => K.has(id)) })).filter(x => x.ids.length);
  const months = words(MONTHS),
    days = words(WEEKDAYS);
  const lemma = (id: string | undefined): string => (X.lex[id as string] as Lexeme).lemma;
  const gl = (c: string): unknown => (C.concepts[c] as { gloss?: unknown }).gloss;
  for (const mo of shuffled(months, rng).slice(0, 3)) {
    const wrong = shuffled(
      months.filter(x => x.c !== mo.c),
      rng,
    )
      .slice(0, 3)
      .map(x => lemma(x.ids[0]));
    if (wrong.length < 2) break;
    const id = mo.ids[Math.floor(rng() * mo.ids.length)];
    if (rng() < 0.5)
      out.push({
        type: 'date',
        kind: 'month2word',
        lang: code,
        prompt: digitsIn(code, mo.i + 1) + '.',
        ask: lcU('lc.ui.ask.whichMonth'),
        options: shuffled([lemma(id), ...wrong], rng),
        answer: lemma(id),
        why: `${mo.i + 1} = ${mo.ids.map(lemma).join(' / ')} (${String(gl(mo.c))})`,
        lex: [id],
      });
    else {
      const nums = shuffled(
        months.filter(x => x.c !== mo.c),
        rng,
      )
        .slice(0, 3)
        .map(x => String(x.i + 1));
      out.push({
        type: 'date',
        kind: 'word2month',
        lang: code,
        prompt: lemma(id),
        ask: lcU('lc.ui.ask.monthNumber'),
        options: shuffled([String(mo.i + 1), ...nums], rng),
        answer: String(mo.i + 1),
        why: `${lemma(id)} = ${mo.i + 1} (${String(gl(mo.c))})`,
        lex: [id],
      });
    }
  }
  for (const dy of shuffled(days, rng).slice(0, 2)) {
    const nx = days.find(x => x.i === (dy.i + 1) % 7);
    if (!nx) continue;
    const wrong = shuffled(
      days.filter(x => x.c !== nx.c && x.c !== dy.c),
      rng,
    )
      .slice(0, 3)
      .map(x => lemma(x.ids[0]));
    if (wrong.length < 2) continue;
    out.push({
      type: 'date',
      kind: 'nextday',
      lang: code,
      prompt: lemma(dy.ids[0]),
      ask: lcU('lc.ui.ask.nextDay'),
      options: shuffled([lemma(nx.ids[0]), ...wrong], rng),
      answer: lemma(nx.ids[0]),
      why: `${lemma(dy.ids[0])} → ${lemma(nx.ids[0])} (${String(gl(dy.c))} → ${String(gl(nx.c))})`,
      lex: [dy.ids[0], nx.ids[0]],
    });
  }
  const ords = Object.keys(X.lex).filter(
    id => K.has(id) && ordOf(X, id) != null && (X.lex[id]?.senses || [])[0] === `num.ord.${String(ordOf(X, id))}`,
  );
  for (const id of shuffled(ords, rng).slice(0, 2)) {
    const n = ordOf(X, id) as number,
      wrong = uniqStr(
        shuffled(
          ords.filter(x => ordOf(X, x) !== n),
          rng,
        ).map(lemma),
      ).slice(0, 3);
    if (wrong.length < 2) continue;
    out.push({
      type: 'date',
      kind: 'ordinal',
      lang: code,
      prompt: digitsIn(code, n) + '.',
      ask: lcU('lc.ui.ask.ordinal', { n }),
      options: shuffled([lemma(id), ...wrong], rng),
      answer: lemma(id),
      why: `${n}. = ${lemma(id)}`,
      lex: [id],
    });
  }
  const fmt = (t: DM): string => `${t.d} ${String(C.concepts[MONTHS[t.m - 1] as string]?.gloss || t.m)}`;
  for (const s of shuffled(selectSentences(C, code, { known: K, maxUnknown: 'auto' }), rng)) {
    const t = dateOf(C, code, s) as DM | null;
    if (!t) continue;
    const opts2 = uniqStr([
      fmt(t),
      fmt({ d: t.d, m: (t.m % 12) + 1 }),
      fmt({ d: (t.d % 28) + 1, m: t.m }),
      fmt({ d: ((t.d + 9) % 28) + 1, m: ((t.m + 5) % 12) + 1 }),
    ]);
    out.push({
      type: 'date',
      kind: 'sentence2date',
      lang: code,
      sentence: s.id,
      ask: lcU('lc.ui.ask.whichDate'),
      options: shuffled(opts2, rng),
      answer: fmt(t),
      why: `${s.text} — ${fmt(t)}`,
      unknown: s.unknown,
    });
    if (out.filter(x => x.kind === 'sentence2date').length >= 2) break;
  }
  return shuffled(out, rng).slice(0, max);
}

/* ---------- register and dialogue_turn: choose the right formula, complete a turn — from bank sentences with a register (variants by
   formality or by the person addressed) and the exchanges the bank holds (greetings first) ---------- */
const REGISTER_ASK: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Formality: { formal: 'lc.ui.ask.whichPolite', informal: 'lc.ui.ask.whichInformal' },
  Address: { formal: 'lc.ui.ask.whichPolite', informal: 'lc.ui.ask.whichInformal' },
  Addressee: { FEM: 'lc.ui.ask.toWoman', MASC: 'lc.ui.ask.toMan', PL: 'lc.ui.ask.toSeveral' },
}; // i18n-ignore (keys)
export function registerItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    max = opts.max ?? 6,
    out: ExerciseItem[] = [];
  const fits = (s: Sentence): boolean => s.req.filter(l => !k.R.has(l)).length <= s.cap;
  for (const s2 of shuffled(
    X.sentences.filter(s => s.variantOf && fits(s)),
    rng,
  )) {
    const [key, val] = Object.entries(s2.variant || {}).find(([kk]) => REGISTER_ASK[kk]) || [];
    if (!key) continue;
    const table = REGISTER_ASK[key] as Readonly<Record<string, string>>;
    const askKey = table[String(val)] || table[String(val).toLowerCase()],
      ask = askKey ? lcU(askKey) : null;
    const s1 = X.sentenceById[s2.variantOf as string];
    if (!ask || !s1 || !fits(s1) || cmpText(code, s1.text) === cmpText(code, s2.text)) continue;
    out.push({
      type: 'register',
      kind: 'register',
      lang: code,
      sentence: s2.id,
      ask,
      gloss: (s2.gloss as string).replace(/\s*\((polite|formal|informal|to a (wo)?man|to several people)\)\s*/gi, ' ').trim(),
      options: shuffled([s2.text, s1.text], rng),
      answer: s2.text,
      why: `${s2.text} — ${String(s2.gloss)}`,
      unknown: uniqStr([...s2.req, ...s1.req].filter(l => !k.R.has(l))),
    });
    if (out.length >= max) break;
  }
  return out;
}
/** The turns of an exchange stored as one sentence (Wie geht's? Gut, danke.) → [[tokens of turn 1], [tokens of turn 2] …] */
export function turnsOf(s: { tokens?: Token[] }): Token[][] {
  const ts = s.tokens || [],
    out: Token[][] = [[]];
  ts.forEach((k, i) => {
    (out[out.length - 1] as Token[]).push(k);
    if (k.p === true && /[.?!。？！؟]/.test(k.t) && ts.slice(i + 1).some(x => !x.p)) out.push([]);
  });
  return out.filter(t => t.some(k => !k.p));
}
export function dialogueItems(C: Course, L: Learner, code: string, opts: ProdOptions = {}): ExerciseItem[] {
  const X = langOf(C, code),
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    max = opts.max ?? 6,
    out: ExerciseItem[] = [];
  const lem = (ts: Token[]): Set<string> =>
    new Set(ts.flatMap(t => (t.parts ? t.parts.map(p => p.l) : [t.l])).filter((l): l is string => !!l));
  const join = (ts: Token[]): string => joinTokens(ts, X.language.tokenJoin);
  const ex = selectSentences(C, code, { known: k.R, maxUnknown: 'auto' })
    .map(s => ({ s, turns: turnsOf(s) }))
    .filter(x => x.turns.length === 2)
    .map(x => {
      const [t0, t1] = x.turns as [Token[], Token[]];
      return { ...x, a: join(t0), b: join(t1), la: lem(t0), lb: lem(t1) };
    });
  const ordered = [
    ...shuffled(
      ex.filter(x => x.s.frame === 'fr.greet'),
      rng,
    ),
    ...shuffled(
      ex.filter(x => x.s.frame !== 'fr.greet' && /[?？؟]\s*$/.test(x.a)),
      rng,
    ),
  ];
  const used = new Set<string>();
  for (const x of ordered) {
    if (used.has(x.a)) continue;
    const wrong = uniqStr(
      shuffled(
        ex.filter(o => o.b !== x.b && ![...o.la].some(l => x.la.has(l)) && ![...o.lb].some(l => x.lb.has(l))),
        rng,
      ).map(o => o.b),
    ).slice(0, 3);
    if (wrong.length < 2) continue;
    used.add(x.a);
    const [ga, gb] = String(x.s.gloss).split(/\s+[–—]\s+/);
    out.push({
      type: 'dialogue',
      kind: 'dialogue',
      lang: code,
      sentence: x.s.id,
      prompt: x.a,
      promptGloss: gb ? ga : '',
      ask: lcU('lc.ui.ask.fitsAnswer'),
      options: shuffled([x.b, ...wrong], rng),
      answer: x.b,
      why: `${x.s.text} — ${String(x.s.gloss)}`,
      unknown: x.s.unknown,
    });
    if (out.length >= max) break;
  }
  return out;
}

/* i18n-ignore-start — the AI's prompts stay English (docs/i18n.md §5.2, approach 6: they ask for the learner's language) */
/* the AI's tasks — built here (pure), sent by the UI with the learner's own key; their answers are never an answer key */
const AI_VERDICT = {
  type: 'object',
  required: ['verdict', 'feedback'],
  properties: {
    verdict: { type: 'string', enum: ['correct', 'acceptable', 'wrong'] },
    corrected: { type: 'string' },
    mistakes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['wrong', 'right', 'why'],
        properties: { wrong: { type: 'string' }, right: { type: 'string' }, why: { type: 'string' } },
      },
    },
    feedback: { type: 'string' },
  },
};
const AI_RUBRIC = {
  type: 'object',
  required: ['aspects', 'feedback'],
  properties: {
    aspects: {
      type: 'object',
      required: ['grammar', 'vocabulary', 'spelling', 'cohesion'],
      properties: Object.fromEntries(
        ['grammar', 'vocabulary', 'spelling', 'cohesion'].map(a => [
          a,
          {
            type: 'object',
            required: ['score', 'comment'],
            properties: { score: { type: 'integer', minimum: 0, maximum: 5 }, comment: { type: 'string' } },
          },
        ]),
      ),
    },
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        required: ['from', 'to', 'why'],
        properties: { from: { type: 'string' }, to: { type: 'string' }, why: { type: 'string' } },
      },
    },
    corrected: { type: 'string' },
    feedback: { type: 'string' },
  },
};
const langLabel = (C: Course, code: string): string => C.lang[code]?.language.name || code;
/** The learner and the language of an AI prompt: the known words (opts.k), how many (cap), the native language, the chat's language. */
export interface AiOptions {
  k?: Known | null | undefined;
  cap?: number | undefined;
  chatLang?: string | undefined;
  native?: Native | null | undefined;
  sentences?: number | undefined;
  topic?: string | undefined;
  tutorName?: string | undefined;
}
/** An open answer to grade: {kind: translate | rewrite | expand | compose, …}. */
export interface AiAnswerTask {
  kind: string;
  gloss?: unknown;
  reference?: readonly string[] | undefined;
  answer?: unknown;
  source?: unknown;
  sourceGloss?: unknown;
  constraint?: unknown;
  textType?: string | undefined;
  topic?: unknown;
  prompt?: unknown;
  required?: readonly string[] | undefined;
}
const q = (x: unknown): string => String(x);
/** The prompt for grading an open answer. task: {kind: translate | rewrite | expand | compose, lang, …} → {system, prompt, schema, name} */
export function aiTask(
  C: Course,
  L: Learner,
  code: string,
  task: AiAnswerTask,
  opts: AiOptions = {},
): { system: string; prompt: string; schema: object; name: string } {
  const X = langOf(C, code),
    name = langLabel(C, code),
    expl = opts.chatLang || C.explainLang || 'en';
  const k = opts.k || known(C, L, code),
    words = [...k.R]
      .slice(0, opts.cap || 120)
      .map(l => `${(X.lex[l] as Lexeme).lemma} = ${glossOfLex(C, X, l)}`)
      .join('; ');
  const system =
    `[noema:lang-judge] You grade the open answer of a learner of ${name} (course "${q(C.data.course.title)}"). Write every explanation in the language with code "${expl}". Judge only what is asked; be precise and kind. ` +
    `The course's stored answers are the reference: you do not replace them. Accept every answer that is correct ${name} and says what was asked, even when it differs from the reference. ` +
    `When you correct, change as little as possible and keep the learner's words. Never invent facts about the language; when unsure, say so in the feedback.\n${nativeRule(opts.native, ruleLangs(C, L, opts.native))}\nThe learner knows these words: ${words || '(few yet)'}.`;
  let prompt: string,
    schema: object = AI_VERDICT;
  const refs = (): string => (task.reference as readonly string[]).map(r => `"${r}"`).join(' / ');
  if (task.kind === 'translate')
    prompt = `The learner had to say in ${name}: "${q(task.gloss)}".\nThe course's answer(s): ${refs()}.\nThe learner wrote: "${q(task.answer)}".\nIs it correct ${name} with this meaning? verdict: correct (fully right), acceptable (right meaning, small slips), wrong. corrected: the learner's sentence, minimally corrected (or unchanged when it is right). mistakes: each error with the right form and why.`;
  else if (task.kind === 'rewrite')
    prompt = `The sentence: "${q(task.source)}" ("${q(task.sourceGloss)}").\nThe task: ${constraintEn(task.constraint)}\n${task.reference?.length ? `One answer the course knows: ${refs()}.\n` : ''}The learner wrote: "${q(task.answer)}".\nDoes it do the task in correct ${name}? verdict: correct, acceptable (does it, small slips) or wrong (wrong language, wrong meaning or the task not done). corrected: the learner's sentence minimally corrected. mistakes: each error.`;
  else if (task.kind === 'expand')
    prompt = `The sentence: "${q(task.source)}" ("${q(task.sourceGloss)}").\nThe task: keep the sentence and ${((c: string): string => c.charAt(0).toLowerCase() + c.slice(1))(constraintEn(task.constraint))}\nThe learner wrote: "${q(task.answer)}".\nDoes it keep the meaning, add what was asked and stay correct ${name}? verdict: correct, acceptable or wrong. corrected: minimally corrected. mistakes: each error.`;
  else {
    schema = AI_RUBRIC;
    const tt = TEXT_TYPES.find(t => t.id === task.textType);
    prompt = `The task: ${task.textType && tt ? lcEn('lc.ui.compose.task', { type: task.textType, sentences: tt.sentences, topic: task.topic as string }) : q(task.prompt)}\nWords the learner had to use: ${(task.required || []).map(l => `${q(X.lex[l]?.lemma)} (${glossOfLex(C, X, l)})`).join(', ')}.\nThe learner wrote:\n"""${q(task.answer)}"""\nGrade each aspect 0–5 with a short comment: grammar, vocabulary (fits the task, the required words used well), spelling (and vowel marks / characters as written), cohesion (the sentences connect). corrections: every error as {from: the exact wrong text, to: the fix, why}. corrected: the whole text minimally corrected. feedback: two or three sentences.`;
  }
  return { system, prompt, schema, name: task.kind === 'compose' ? 'rubric' : 'verdict' };
}
type ReaderData = { sentences?: { text: string; gloss?: string }[] };
/** The prompt for a new graded text written by the AI and checked by the tokenizer (the LLM proposes, the validator decides). */
export function readerTask(
  C: Course,
  L: Learner,
  code: string,
  opts: AiOptions = {},
): { name: string; system: string; prompt: string; schema: object; validate: (data: ReaderData) => string[] } {
  const X = langOf(C, code),
    k = opts.k || known(C, L, code),
    name = langLabel(C, code);
  const words = [...k.R]
    .slice(0, opts.cap || 200)
    .map(l => (X.lex[l] as Lexeme).lemma)
    .join(', ');
  return {
    name: 'reader',
    system: `[noema:lang-reader] You write graded reading texts for a learner of ${name}. Use ONLY words from the learner's list, in any of their forms; at most one word per sentence may be outside it. Simple, natural, neutral sentences; no names of real people. ${nativeRule(opts.native, ruleLangs(C, L, opts.native))}`,
    prompt: `The learner's words: ${words}.\nWrite a short text (${opts.sentences || 5} sentences) in ${name}${opts.topic ? ` about "${opts.topic}"` : ''}: one object per sentence, with its translation into the language with code "${opts.chatLang || C.explainLang}".`,
    schema: {
      type: 'object',
      required: ['title', 'sentences'],
      properties: {
        title: { type: 'string' },
        sentences: {
          type: 'array',
          minItems: 2,
          items: { type: 'object', required: ['text', 'gloss'], properties: { text: { type: 'string' }, gloss: { type: 'string' } } },
        },
      },
    },
    // the validator decides: sentences that fail are dropped by the UI; a repair is asked only when fewer than three would remain
    validate: data => {
      const errs = readerProblems(C, code, data, k.R),
        bad = new Set(errs.map(e => +(e.match(/\d+/) as RegExpMatchArray)[0]));
      return (data.sentences || []).length - bad.size >= Math.min(3, (data.sentences || []).length) ? [] : errs;
    },
  };
}
/** The checks of an AI-written text: every word in the course, at most one unknown word per sentence. → [problems] (empty = accepted) */
export function readerProblems(C: Course, code: string, data: ReaderData, knownSet?: ReadonlySet<string> | null): string[] {
  const errs: string[] = [];
  (data.sentences || []).forEach((s, i) => {
    const r = checkText(C, code, s.text, knownSet);
    if (r.unknown.length) errs.push(`sentence ${i + 1}: words not in the course: ${r.unknown.join(', ')} — use other words`);
    if (r.unlearned.length > 1) errs.push(`sentence ${i + 1}: ${r.unlearned.length} words the learner does not know yet — at most one`);
  });
  return errs;
}

/* the tutor in a language (§8 Tutor): the context, the learner's known words (capped), the rule, the intent of the button */
export const TUTOR_RULE =
  "Use the learner's known words for everything you write in the language; at most one new word per sentence, and gloss it right after the sentence (word = meaning). Never give the answers of the app's exercises: the app checks those against its stored answers.";
export const TUTOR_INTENTS: Readonly<Record<string, string>> = {
  explain:
    'The learner pressed "Explain this rule": explain the grammar point below in depth — what it is, how it works, the traps — with short examples made of their known words.',
  compare:
    'The learner pressed "Compare the languages": show how the same point works in each language of the course (below), what is the same, what differs, and where one language misleads in another. Neutral: no language is the norm.',
  quiz: 'The learner pressed "Quiz this node": ask one short question at a time about the words and the grammar below; wait for the answer, say whether it is right and why, then ask the next.',
  chat: 'The learner pressed "A conversation at my level": hold a simple conversation in the language, one or two short sentences per turn, made of their known words; correct their mistakes gently after their turn.',
};
export interface TutorCtx {
  fn?: string | undefined;
  node?: string | undefined;
  intent?: string | undefined;
}
export interface TutorContext {
  lang: string;
  langName: string;
  words: { lex: string; lemma: string; gloss: string; p: boolean }[];
  total: number;
  rule: string;
  intent: string;
  context: string;
}
type Block = {
  title?: unknown;
  text?: unknown;
  items?: (string | { title?: unknown; points?: unknown[]; term?: unknown; def?: unknown })[];
  rows?: unknown[][];
  questions?: unknown[];
};
export function tutorContext(C: Course, L: Learner, code: string, ctx: TutorCtx = {}, opts: AiOptions = {}): TutorContext {
  const X = langOf(C, code),
    k = opts.k || known(C, L, code),
    cap = opts.cap || 150;
  const ids = [...k.P, ...[...k.R].filter(l => !k.P.has(l))].filter(l => X.lex[l]);
  const words = ids.slice(0, cap).map(l => ({ lex: l, lemma: (X.lex[l] as Lexeme).lemma, gloss: glossOfLex(C, X, l), p: k.P.has(l) }));
  const parts: string[] = [],
    blockText = (b: Block): string =>
      [
        b.title,
        b.text,
        ...(b.items || []).map(x => (typeof x === 'string' ? x : [x.title, ...(x.points || []), x.term, x.def].filter(Boolean).join(': '))),
        ...(b.rows || []).map(r => r.join(' | ')),
        ...(b.questions || []),
      ]
        .filter(Boolean)
        .join(' ');
  const fnText = (c: string, fid: string, full: boolean): string => {
    const g = langOf(C, c).grammar[fid] as
      | (NonNullable<CourseLang['grammar'][string]> & { blocks?: Block[]; procedure?: { askYourself?: string[] }; traps?: string[] })
      | undefined;
    if (!g) return `${langLabel(C, c)}: not written yet.`;
    return (
      `${langLabel(C, c)} (${g.status || 'realized'}): ${g.summary || ''}` +
      (full
        ? `\n${(g.blocks || []).map(blockText).join('\n').slice(0, 6000)}\nAsk yourself: ${(g.procedure?.askYourself || []).join(' | ')}\nTraps: ${(g.traps || []).join(' | ')}`
        : '')
    );
  };
  if (ctx.fn) {
    parts.push(`THE GRAMMAR POINT: "${q(C.functions[ctx.fn]?.title || ctx.fn)}"\n${fnText(code, ctx.fn, true)}`);
    if (ctx.intent === 'compare') {
      const fn = ctx.fn;
      parts.push(
        'THE SAME POINT IN THE OTHER COURSE LANGUAGES:\n' +
          C.languages
            .filter(c => c !== code)
            .map(c => fnText(c, fn, false))
            .join('\n'),
      );
    }
  }
  const node = ctx.node ? C.nodes[ctx.node] : undefined;
  if (ctx.node && node) {
    const nw = (X.byNode[ctx.node] || []).map(l => `${(X.lex[l] as Lexeme).lemma} = ${glossOfLex(C, X, l)}`);
    parts.push(
      `THE LESSON / NODE: "${q(node.title)}"\nIts words in ${langLabel(C, code)}: ${nw.join('; ') || '(none)'}\nIts grammar: ${
        lessonFunctions(C, code, ctx.node)
          .map(f => q(C.functions[f]?.title || f))
          .join(', ') || '—'
      }`,
    );
  }
  return {
    lang: code,
    langName: langLabel(C, code),
    words,
    total: k.R.size,
    rule: TUTOR_RULE,
    intent: TUTOR_INTENTS[String(ctx.intent)] || '',
    context: parts.join('\n\n'),
  };
}
export function tutorTask(
  C: Course,
  L: Learner,
  code: string,
  ctx: TutorCtx = {},
  opts: AiOptions = {},
): { system: string; schema: object; name: string; context: TutorContext } {
  const t = tutorContext(C, L, code, ctx, opts),
    lang = opts.chatLang || C.explainLang;
  const system =
    `[noema:lang-tutor] You are ${opts.tutorName ? `"${opts.tutorName}", ` : ''}the tutor of a learner of ${t.langName} (course "${q(C.data.course.title)}"). Explain in the language with code "${lang}"; write ${t.langName} where you give examples or talk in it. ` +
    `Describe languages neutrally: no language is the norm. ${nativeRule(opts.native, ruleLangs(C, L, opts.native))}\nRULE: ${t.rule}\n${t.intent ? 'WHY THIS CONVERSATION WAS OPENED: ' + t.intent + '\n' : ''}` +
    `THE LEARNER'S KNOWN WORDS in ${t.langName} (${t.words.length} of ${t.total}${t.total > t.words.length ? ', the best known first' : ''}): ${t.words.map(w => `${w.lemma} = ${w.gloss}`).join('; ') || '(none yet — use very simple words and gloss each one)'}\n` +
    (t.context ? '\n' + t.context + '\n' : '') +
    `\nAnswer with: reply (your message; markdown **bold** allowed) and target (every sentence or phrase in ${t.langName} that your reply contains, exactly as written in it).`;
  return {
    system,
    schema: {
      type: 'object',
      required: ['reply', 'target'],
      properties: { reply: { type: 'string' }, target: { type: 'array', items: { type: 'string' } } },
    },
    name: 'tutor',
    context: t,
  };
}
/* i18n-ignore-end */

registerGenerators({
  translate: ctx =>
    translateItems(ctx.C, ctx.L, ctx.code, {
      k: ctx.k,
      rng: ctx.rng,
      max: ctx.max,
      sentences: ctx.bank(),
      fn: ctx.fid,
      mode: ctx.gen.mode,
    }),
  rewrite: ctx =>
    rewriteItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max, kind: 'rewrite' }).map(it => ({ ...it, fn: ctx.fid })),
  expand: ctx =>
    rewriteItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max, kind: 'expand' }).map(it => ({ ...it, fn: ctx.fid })),
  number_words: ctx => numberItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max }).map(it => ({ ...it, fn: ctx.fid })),
  clock: ctx => clockItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max }).map(it => ({ ...it, fn: ctx.fid })),
  date: ctx => dateItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max }).map(it => ({ ...it, fn: ctx.fid })),
  register: ctx => registerItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max }).map(it => ({ ...it, fn: ctx.fid })),
  dialogue_turn: ctx => dialogueItems(ctx.C, ctx.L, ctx.code, { k: ctx.k, rng: ctx.rng, max: ctx.max }).map(it => ({ ...it, fn: ctx.fid })),
});
