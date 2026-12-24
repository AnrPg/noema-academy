/**
 * P5v — vocabulary depth (engine/langcore.js §P5v, lines ~2423–2835; docs/LANGUAGES.md §6.2, §7.5): roots, compounds, semantic
 * splits, collocations, confusables, intensity, register, nuance, connotation, idioms, cloze, senses, origins.
 *
 * Every item is made from the stored lexemes and their profiles (never written at runtime) and reviews its word: R track, or P
 * where the learner picks or completes the word itself. Other course words appear only when the learner has met them. Profile
 * sentences follow D20 / §7.1: at most ⌈30 %⌉ unknown words besides the word trained (course words not known yet are marked new,
 * the others outside the course).
 * Item kinds (ask and prompt.text: a text or parts like why): {type:'vpick', ask, prompt:{word|text|sentence, tr?, trAfter?, lit?},
 * options, optLang, answer, why} · {type:'vsort', ask, buckets, cards, why} · {type:'vorder', ask, cards (in the right order), why}
 * · {type:'vsteps', prompt, steps:[{ask, options, optLang, answer}], why}; why = [text | {w, lang}].
 */
import { canon, capFirst, codePoints, joinTokens, nfc, pinyinMarksToNumbers, shuffled, stripMarks, uniqStr } from './lang-basics.ts';
import { textOf } from '../../../kernel/text.ts';
import { ARTICLE } from './lang-card.ts';
import { UNKNOWN_SHARE } from './lang-course.ts';
import { type ExerciseItem, type GenContext, registerGenerators } from './lang-exercises.ts';
import { cellLabel, GENDER_WORD } from './lang-labels.ts';
import { known, review } from './lang-learner.ts';
import { tokenize } from './lang-sentences.ts';
import { lcLabels, lcU, lcUP, lcXP, type TextPart } from './lang-text.ts';
import type { Course, CourseLang, Known, KnownIds, Learner, Lex, Profile, Rng, Sense } from './lang-types.ts';

/* i18n-ignore-start — type ids */
export const DEEP_TYPES = [
  'root_family',
  'compound_split',
  'sense_split',
  'collocation',
  'confusables',
  'intensity_scale',
  'register_pick',
  'nuance_pick',
  'connotation',
  'idiom_meaning',
  'example_cloze',
  'sense_pick',
  'etymology_link',
];
const DEEP_P = new Set(['sense_split', 'collocation', 'confusables', 'register_pick', 'nuance_pick', 'example_cloze']); // the learner gives the word: production
/* i18n-ignore-end */
export const deepTrack = (type: string): 'p' | 'r' => (DEEP_P.has(type) ? 'p' : 'r');
const MET = new Set(['seen', 'learning', 'known_r', 'known_p', 'mastered']);

/* ---------- the profile, loosely (course JSON) ---------- */
interface Example {
  text: string;
  sense?: string;
  tr?: string;
  py?: string;
  register?: unknown;
  context?: unknown;
}
interface Synonym {
  word?: string;
  register?: unknown;
  nuance?: string;
  region?: string;
}
interface Phrase {
  text?: string;
  meaning?: string;
  tr?: string;
  kind?: string;
  source?: string;
}
interface Collocation {
  text: string;
  tr?: string;
}
interface Contrast {
  concept?: string;
  axis?: string;
  value?: string;
}
const profOf = (lx: Lex): Profile => lx.profile || {};
const examplesOf = (lx: Lex): Example[] => profOf(lx).examples || [];
const synonymsOf = (lx: Lex): Synonym[] => profOf(lx).synonyms || [];
const phrasesOf = (lx: Lex): Phrase[] => (profOf(lx).phrases || []) as Phrase[];
const collocationsOf = (lx: Lex): Collocation[] => (profOf(lx).collocations || []) as Collocation[];
const contrastsOf = (lx: Lex): Contrast[] => lx.contrasts || [];
const intensityOf = (lx: Lex): number => profOf(lx).intensity as number;
const mainSenses = (lx: Lex): Sense[] => (profOf(lx).senses || []).filter(s => !s.of);
/** The main sense a sense belongs to (a nuance says `of`). */
const senseMain = (lx: Lex, sid: string | undefined): Sense | null => {
  const ss = profOf(lx).senses || [];
  let s = ss.find(x => x.id === sid);
  for (let i = 0; s && s.of && i < 5; i++) {
    const of = s.of;
    s = ss.find(x => x.id === of);
  }
  return s || null;
};
const plainOf = (code: string, s: unknown): string => stripMarks(code, nfc(s)).toLowerCase().replace(/\s+/g, ' ').trim();
const regsOf = (r: unknown): string[] => ([] as unknown[]).concat(r || []).filter(Boolean) as string[];
const lexOf = (X: CourseLang, id: string): Lex => X.lex[id] as Lex;
const deepGlossOf = (C: Course, X: CourseLang, id: string): string => {
  const lx = lexOf(X, id),
    c = (lx.senses || [])[0];
  return c ? C.concepts[c]?.gloss || c : lx.role || '';
};
const W = (w: string, lang: string): { w: string; lang: string } => ({ w, lang });
const firstSentences = (s0: unknown, max = 260): string => {
  const s = textOf(s0 || '').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max),
    i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return (i > 60 ? cut.slice(0, i + 1) : cut) + ' …';
};
const SCRIPT_MARKS: Readonly<Record<string, string>> = {
  Arab: '[\\u064B-\\u0652\\u0670]*',
  Hebr: '[\\u0591-\\u05BD\\u05BF\\u05C1\\u05C2\\u05C4\\u05C5\\u05C7]*',
}; // i18n-ignore (regular expressions)
const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MASK_RE = new Map<string, RegExp | null>();
const loosePlain = (s: string): string => stripMarks('he', stripMarks('ar', nfc(s))).toLowerCase();
/** Hide words in a text (an explanation that would give the answer away): with or without vowel marks, Latin words whole and in any case. */
export function maskWords(text: unknown, words: readonly unknown[] | null | undefined, mask = '…'): string {
  let out = nfc(text);
  const lp = loosePlain(out);
  const list = uniqStr(
    (words || [])
      .filter(Boolean)
      .map(w => nfc(String(w)).trim())
      .filter(Boolean),
  ).sort((a, b) => b.length - a.length);
  for (const w0 of list) {
    if (!lp.includes(loosePlain(w0).replace(/\s+/g, ' '))) continue; // not in the text at all (the cheap test first)
    if (MASK_RE.has(w0)) {
      const re = MASK_RE.get(w0);
      if (re) out = out.replace(re, mask);
      continue;
    }
    /* i18n-ignore-start (script codes, regular expressions) */
    const scr = /\p{Script=Arabic}/u.test(w0)
      ? 'Arab'
      : /\p{Script=Hebrew}/u.test(w0)
        ? 'Hebr'
        : /\p{Script=Han}/u.test(w0)
          ? 'Han'
          : 'Latn';
    const w = scr === 'Arab' ? stripMarks('ar', w0) : scr === 'Hebr' ? stripMarks('he', w0) : w0,
      n = codePoints(w.replace(/\s/g, '')).length;
    if (scr === 'Latn' && n < 2) {
      MASK_RE.set(w0, null);
      continue;
    }
    const body = codePoints(w)
      .map(ch => (/\s/.test(ch) ? '[\\s\\u05BE-]+' : escRe(ch) + (SCRIPT_MARKS[scr] || '')))
      .join('');
    const re =
      scr === 'Han'
        ? new RegExp(body, 'gu')
        : scr === 'Latn' || n < 3
          ? new RegExp('(?<![\\p{L}\\p{M}])' + body + '(?![\\p{L}])', 'giu')
          : new RegExp(body, 'gu');
    /* i18n-ignore-end */
    MASK_RE.set(w0, re);
    out = out.replace(re, mask);
  }
  return out;
}

/** A token of a profile sentence as a depth item shows it. */
export interface DeepToken {
  t: string;
  p?: boolean | 'open';
  target?: boolean;
  form?: string;
  cell?: string | null;
  pre?: string;
  post?: string;
  l?: string;
  new?: boolean;
  out?: boolean;
}
export interface DeepSentence {
  tokens: DeepToken[];
  target: number;
  words: number;
  unknown: string[];
  outside: number;
  cap: number;
  ok: boolean;
}
/** A profile sentence as a vocabulary item shows it (D20): tokens with the trained word (target: its form, cell, attached prefixes),
 *  course words not known yet (new, with the lexeme for its card) and words outside the course (out); ok when the unknown words besides
 *  the target are at most ⌈30 %⌉ of the words ('auto') or maxUnknown. */
export function deepSentence(
  C: Course,
  code: string,
  text: string,
  lexId: string,
  K: KnownIds,
  maxUnknown: number | string = 'auto',
): DeepSentence {
  const toks = tokenize(C, code, text),
    out: DeepToken[] = [],
    unknown: string[] = [];
  let words = 0,
    bad = 0,
    target = -1;
  for (const k of toks) {
    if (k.p) {
      out.push({ t: k.t, p: k.p });
      continue;
    }
    words++;
    const parts = k.parts || [{ t: k.t, matches: k.matches }];
    const ti = target < 0 ? parts.findIndex(p => p.matches.some(m => m.l === lexId)) : -1;
    if (ti >= 0) {
      const part = parts[ti] as { t: string; matches: { l: string; f: string | null }[] };
      const m = part.matches.find(x => x.l === lexId);
      target = out.length;
      out.push({
        t: k.t,
        target: true,
        form: part.t,
        cell: m?.f || null,
        pre: parts
          .slice(0, ti)
          .map(p => p.t)
          .join(''),
        post: parts
          .slice(ti + 1)
          .map(p => p.t)
          .join(''),
      });
      continue;
    }
    const ls = parts.map(p => p.matches.map(m => m.l));
    if (ls.some(a => !a.length)) {
      bad++;
      out.push({ t: k.t, out: true });
      continue;
    }
    const miss = ls.find(a => !a.some(l => K.has(l)));
    if (miss) {
      bad++;
      unknown.push(miss[0] as string);
      out.push({ t: k.t, l: miss[0] as string, new: true });
      continue;
    }
    const last = ls[ls.length - 1] as string[];
    out.push({ t: k.t, l: last.find(l => K.has(l)) || (last[0] as string) });
  }
  const cap = K.strict ? 0 : maxUnknown === 'auto' ? Math.ceil(UNKNOWN_SHARE * words) : +maxUnknown || 0; // D23: foundations: only known words
  return { tokens: out, target, words, unknown: uniqStr(unknown), outside: out.filter(x => x.out).length, cap, ok: bad <= cap };
}
/** The tokens with the target replaced by a gap (its attached prefixes stay). */
const gapped = (s: DeepSentence): (DeepToken | { gap: true; pre: string | undefined; post: string | undefined })[] =>
  s.tokens.map((k, i) => (i === s.target ? { gap: true, pre: k.pre, post: k.post } : k));

/** Where a compound splits (§6.2 compound_split): the parts of features.compound found from the end of the lemma (the head last; a
 *  linker stays with the part before it: Kranken|pfleger). → {cuts, pieces, head} or null when the parts are not found in the word. */
export function compoundSplit(lx: Lex): { cuts: number[]; pieces: string[]; head: string } | null {
  const comp = (Array.isArray(lx.compound) ? lx.compound : Array.isArray(lx.features?.compound) ? lx.features.compound : null) as
    { part?: string }[] | null;
  if (!comp || comp.length < 2) return null;
  const lem = nfc(lx.lemma),
    low = lem.toLowerCase(),
    cuts: number[] = [];
  let end = lem.length;
  for (let i = comp.length - 1; i >= 1; i--) {
    const p = nfc(comp[i]?.part || '').toLowerCase();
    if (!p || !low.slice(0, end).endsWith(p)) return null;
    end -= p.length;
    if (end <= 0) return null;
    cuts.unshift(end);
  }
  return {
    cuts,
    pieces: [lem.slice(0, cuts[0]), ...cuts.map((c, i) => lem.slice(c, cuts[i + 1] ?? lem.length))],
    head: (comp[comp.length - 1] as { part: string }).part,
  };
}
const oneEdit = (a: string, b: string): boolean => {
  if (a === b) return false;
  const A = codePoints(a),
    B = codePoints(b);
  if (Math.abs(A.length - B.length) > 1) return false;
  let i = 0,
    j = 0,
    d = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) {
      i++;
      j++;
      continue;
    }
    if (++d > 1) return false;
    if (A.length > B.length) i++;
    else if (B.length > A.length) j++;
    else {
      i++;
      j++;
    }
  }
  return d + (A.length - i) + (B.length - j) <= 1;
};

interface Partner {
  lex: string;
  pos: string | undefined;
  col: string;
  tr: string;
  text: string;
  plain: string;
  side: 'before' | 'after';
  n: number;
  from: number;
  to: number;
  s: DeepSentence;
}
interface Pools {
  rootKey: (r: unknown) => string;
  byRoot: Record<string, string[]>;
  readonly look: Record<string, string[]>;
  readonly partners: Partner[];
  phrases: (Phrase & { lex: string })[];
  scale: Record<string, string[]>;
  scaleOf: (id: string) => string[];
}
/** Per-language indexes the depth types share (built once): roots, look-alikes, collocation partners, phrases, intensity scales. */
function deepPools(C: Course, code: string): Pools {
  const X = C.lang[code] as CourseLang;
  if (X._deep) return X._deep as Pools;
  const lexes = Object.values(X.lex);
  const rootKey = (r: unknown): string =>
    stripMarks(code, nfc(r || ''))
      .replace(/[\s\-–.]+/g, ' ')
      .trim();
  const byRoot: Record<string, string[]> = {};
  for (const lx of lexes)
    if (typeof lx.root === 'string' && lx.root.trim()) (byRoot[rootKey(lx.root)] = byRoot[rootKey(lx.root)] || []).push(lx.id);
  // look-alikes: one letter apart, the same unvocalized skeleton (ar, he), the same toneless pinyin or one character apart (zh)
  const key = (lx: Lex): string => (code === 'zh' ? nfc(lx.lemma) : plainOf(code, lx.lemma).replace(/[\s-]/g, ''));
  const py = (lx: Lex): string | null => (lx.pinyin ? pinyinMarksToNumbers(lx.pinyin).replace(/[\d\s']/g, '') : null);
  const makeLook = (): Record<string, string[]> => {
    const look: Record<string, string[]> = {};
    const cand = lexes.filter(lx => (lx.senses || []).length),
      K1 = cand.map(key),
      PY = cand.map(py),
      CH = K1.map(codePoints),
      LEM = cand.map(lx => nfc(lx.lemma));
    for (let a = 0; a < cand.length; a++)
      for (let b = a + 1; b < cand.length; b++) {
        const cha = CH[a] as string[],
          chb = CH[b] as string[];
        if (Math.abs(cha.length - chb.length) > 1 && !(PY[a] && PY[a] === PY[b])) continue; // too different in length (the cheap test first)
        const x = cand[a] as Lex,
          y = cand[b] as Lex,
          kx = K1[a] as string,
          ky = K1[b] as string;
        if (LEM[a] === LEM[b]) continue;
        if ((x.senses || []).some(s => (y.senses || []).includes(s))) continue; // the same concept: those are contrasts, not look-alikes
        let hit: boolean;
        if (code === 'zh')
          hit =
            !!(PY[a] && PY[a] === PY[b]) ||
            (cha.length >= 2 && cha.length === chb.length && cha.filter((ch, i) => ch !== chb[i]).length === 1);
        else hit = kx === ky || (cha.length >= (code === 'de' ? 4 : 3) && oneEdit(kx, ky));
        if (hit) {
          (look[x.id] = look[x.id] || []).push(y.id);
          (look[y.id] = look[y.id] || []).push(x.id);
        }
      }
    return look;
  };
  // collocation partners: the collocation without the word, and on which side of it
  const makePartners = (): Partner[] => {
    const partners: Partner[] = [];
    for (const lx of lexes)
      for (const col of collocationsOf(lx)) {
        const s = deepSentence(C, code, col.text, lx.id, new Set(), 99);
        if (s.target < 0) continue;
        const idx = s.tokens.map((k, i) => (!k.p && i !== s.target ? i : -1)).filter(i => i >= 0);
        const i0 = idx[0],
          i1 = idx[idx.length - 1];
        if (i0 === undefined || i1 === undefined || i1 - i0 + 1 !== idx.length) continue;
        const span = s.tokens.slice(i0, i1 + 1).map(k => ({ t: k.t, p: k.p }));
        const text = joinTokens(span, X.language.tokenJoin);
        partners.push({
          lex: lx.id,
          pos: lx.pos,
          col: col.text,
          tr: col.tr || '',
          text,
          plain: plainOf(code, text),
          side: i0 < s.target ? 'before' : 'after',
          n: idx.length,
          from: i0,
          to: i1,
          s,
        });
      }
    return partners;
  };
  let look: Record<string, string[]> | undefined, partners: Partner[] | undefined; // built when a type first needs them
  const phrases: (Phrase & { lex: string })[] = [];
  for (const lx of lexes) for (const ph of phrasesOf(lx)) if (ph.text && ph.meaning) phrases.push({ lex: lx.id, ...ph });
  // intensity scales: words with a strength (1–5) that share a concept or name each other as synonym / antonym
  const withI = lexes.filter(lx => typeof profOf(lx).intensity === 'number'),
    parent: Record<string, string> = {};
  const find = (id: string): string => (parent[id] === id ? id : (parent[id] = find(parent[id] as string)));
  withI.forEach(lx => (parent[lx.id] = lx.id));
  const names = (lx: Lex): Set<string> =>
    new Set([...synonymsOf(lx), ...((profOf(lx).antonyms || []) as Synonym[])].map(s => plainOf(code, s.word || '')));
  for (const x of withI)
    for (const y of withI)
      if (
        x.id < y.id &&
        ((x.senses || []).some(s => (y.senses || []).includes(s)) ||
          names(x).has(plainOf(code, y.lemma)) ||
          names(y).has(plainOf(code, x.lemma)))
      )
        parent[find(x.id)] = find(y.id);
  const scale: Record<string, string[]> = {};
  for (const x of withI) (scale[find(x.id)] = scale[find(x.id)] || []).push(x.id);
  const P: Pools = {
    rootKey,
    byRoot,
    get look() {
      return (look ??= makeLook());
    },
    get partners() {
      return (partners ??= makePartners());
    },
    phrases,
    scale,
    scaleOf: id => (parent[id] ? (scale[find(id)] as string[]).filter(i => i !== id) : []),
  };
  X._deep = P;
  return P;
}
/** The words a learner might mix up with this one, with why: the other words of one of its concepts (contrasts) and look-alikes. */
export function confusablesOf(C: Course, code: string, lexId: string): { lex: string; why: 'contrast' | 'lookalike'; concept?: string }[] {
  const X = C.lang[code] as CourseLang,
    lx = lexOf(X, lexId),
    P = deepPools(C, code),
    out: { lex: string; why: 'contrast' | 'lookalike'; concept?: string }[] = [];
  for (const c of lx.senses || [])
    for (const id of X.byConcept[c] || [])
      if (id !== lexId && !out.some(o => o.lex === id)) out.push({ lex: id, why: 'contrast', concept: c });
  for (const id of P.look[lexId] || []) if (!out.some(o => o.lex === id)) out.push({ lex: id, why: 'lookalike' });
  return out;
}
/** The registers a word is marked with, in words (keys lc.expl.reg.<register>; another register stays as written). */
const REG_LABEL = lcLabels(
  Object.fromEntries(
    [
      'neutral',
      'colloquial',
      'formal',
      'informal',
      'literary',
      'regional',
      'technical',
      'religious',
      'slang',
      'dated',
      'honorific',
      'archaic',
      'humorous',
      'pejorative',
      'children',
      'euphemistic',
      'dialectal',
      'poetic',
      'vulgar',
      'obsolete',
    ].map(r => [r, 'lc.expl.reg.' + r]), // i18n-ignore (ids)
  ),
);
const regLabel = (r: string): string => (Object.hasOwn(REG_LABEL, r) ? REG_LABEL[r] : null) || r;
/** The kind of a phrase of a word profile (idiom, proverb …), in words; another kind stays as written. */
const PHRASE_KIND = lcLabels(
  Object.fromEntries(['idiom', 'proverb', 'saying', 'quote', 'colloquial', 'phrase'].map(k => [k, 'lc.expl.phraseKind.' + k])), // i18n-ignore (ids)
);
const phraseKind = (k: string): string => (Object.hasOwn(PHRASE_KIND, k) ? PHRASE_KIND[k] : null) || k;

/** What the generators get: x = {C, L, code, X, K (known, for 🆕), M (met), rng, maxUnknown, P (pools)}. */
interface DeepCtx {
  C: Course;
  L: Learner;
  code: string;
  X: CourseLang;
  K: KnownIds;
  M: Set<string>;
  rng: Rng;
  maxUnknown: number | string;
  P: Pools;
}
type DeepFn = (x: DeepCtx, lx: Lex) => ExerciseItem[];
const deepBase = (x: DeepCtx, type: string, lx: Lex, more: Record<string, unknown>): ExerciseItem => ({
  deep: true,
  kind: type,
  lang: x.code,
  lex: lx.id,
  track: deepTrack(type),
  ...more,
});
const pickN = <T>(x: DeepCtx, arr: readonly T[], n: number): T[] => shuffled(arr, x.rng).slice(0, n);
/** Sort by a score computed once per element (the scores may include a random tie-breaker). */
const rankBy = <T>(arr: readonly T[], f: (v: T) => number): T[] =>
  arr
    .map((v): [number, T] => [f(v), v])
    .sort((a, b) => a[0] - b[0])
    .map(p => p[1]);
const joinParts = <T>(arr: readonly T[], sep: string, each: (v: T, i: number) => TextPart[]): TextPart[] =>
  arr.flatMap((v, i) => [i ? sep : '', ...each(v, i)]);

const rootFamily: DeepFn = (x, lx) => {
  if (typeof lx.root !== 'string' || !lx.root.trim()) return [];
  const { P, X, code } = x,
    r = P.rootKey(lx.root),
    fam = P.byRoot[r] || [],
    out: ExerciseItem[] = [];
  const shared = (q: string): number => q.split(' ').filter(ch => r.split(' ').includes(ch)).length;
  const wrong = rankBy(
    shuffled(
      Object.keys(P.byRoot).filter(q => q !== r),
      x.rng,
    ),
    q => -shared(q),
  ).slice(0, 3);
  const rootShown = (q: string): string => String(lexOf(X, (P.byRoot[q] as string[])[0] as string).root).trim();
  const family = fam.filter(id => id !== lx.id && (x.M.has(id) || x.K.has(id)));
  const why = family.length
    ? lcXP('lc.expl.rootFamily', {
        word: W(lx.lemma, code),
        root: W(lx.root.trim(), code),
        family: family.slice(0, 6).flatMap((id, i) => [i ? ', ' : '', W(lexOf(X, id).lemma, code), ` (${deepGlossOf(x.C, X, id)})`]),
      })
    : lcXP('lc.expl.rootOf', { word: W(lx.lemma, code), root: W(lx.root.trim(), code) });
  if (wrong.length >= 2)
    out.push(
      deepBase(x, 'root_family', lx, {
        type: 'vpick',
        ask: lcU('lc.ui.ask.root'),
        prompt: { word: lx.lemma },
        options: shuffled([lx.root.trim(), ...wrong.map(rootShown)], x.rng),
        optLang: code,
        answer: lx.root.trim(),
        why,
      }),
    );
  // sort met words into two families
  const metFam = (q: string): string[] => (P.byRoot[q] || []).filter(id => id === lx.id || x.M.has(id));
  const mine = metFam(r);
  if (mine.length >= 2) {
    const other = shuffled(
      Object.keys(P.byRoot).filter(q => q !== r && metFam(q).length >= 2),
      x.rng,
    )[0];
    if (other) {
      const cards = [
        ...[
          lx.id,
          ...pickN(
            x,
            mine.filter(id => id !== lx.id),
            2,
          ),
        ].map(id => ({ id, bucket: r })),
        ...pickN(x, metFam(other), 3).map(id => ({ id, bucket: other })),
      ];
      out.push(
        deepBase(x, 'root_family', lx, {
          type: 'vsort',
          ask: lcU('lc.ui.ask.sortByRoot'),
          buckets: [r, other].map(q => ({ id: q, label: rootShown(q), lang: code })),
          cards: shuffled(
            cards.map(c => ({ ...c, text: lexOf(X, c.id).lemma, lang: code, lex: c.id, note: deepGlossOf(x.C, X, c.id) })),
            x.rng,
          ),
          why: joinParts([r, other], ' · ', q => [
            W(rootShown(q), code),
            ': ',
            ...joinParts(metFam(q), ', ', id => [W(lexOf(X, id).lemma, code)]),
          ]),
        }),
      );
    }
  }
  return out;
};
const compoundSplitItems: DeepFn = (x, lx) => {
  const sp = compoundSplit(lx);
  if (!sp) return [];
  const { X, code } = x,
    lem = nfc(lx.lemma),
    n = lem.length,
    show = (cuts: number[]): string => [lem.slice(0, cuts[0]), ...cuts.map((c, i) => lem.slice(c, cuts[i + 1] ?? n))].join('·');
  const right = show(sp.cuts),
    wrongs: string[] = [];
  for (const d of shuffled([-3, -2, -1, 1, 2, 3], x.rng)) {
    const j = Math.floor(x.rng() * sp.cuts.length),
      cuts = sp.cuts.slice();
    const cj = (cuts[j] as number) + d;
    cuts[j] = cj;
    if (cj < 2 || cj > n - 2 || cuts.some((c, i) => i && c <= (cuts[i - 1] as number))) continue;
    const s = show(cuts);
    if (s !== right && !wrongs.includes(s)) wrongs.push(s);
    if (wrongs.length === 3) break;
  }
  if (wrongs.length < 2) return [];
  const head = Object.values(X.lex).find(y => y.id !== lx.id && y.pos === 'NOUN' && nfc(y.lemma) === nfc(sp.head));
  const steps: Record<string, unknown>[] = [
    { ask: lcU('lc.ui.ask.whereSplit'), options: shuffled([right, ...wrongs], x.rng), optLang: code, answer: right },
  ];
  const g = GENDER_WORD[String(lx.gender)];
  const article = (gender: unknown): string => String(ARTICLE[String(gender)]);
  if (g && lx.class !== 'plt')
    steps.push(
      code === 'de'
        ? { ask: lcU('lc.ui.ask.andArticle'), options: ['der', 'die', 'das'], optLang: code, answer: ARTICLE[String(lx.gender)] }
        : { ask: lcU('lc.ui.ask.andGender'), options: ['MASC', 'FEM', 'NEUT'].map(t => GENDER_WORD[t]), answer: g },
    );
  const last = sp.pieces[sp.pieces.length - 1] as string;
  const why = lcXP('lc.expl.compoundHead', {
    split: W(right, code),
    last: W(last, code),
    hasGender: g ? 'yes' : 'no',
    gender: g || '',
    hasExample: g && head ? 'yes' : 'no',
    example: g && head ? W((code === 'de' ? article(head.gender) + ' ' : '') + head.lemma, code) : '',
    hasArticle: g && code === 'de' ? 'yes' : 'no',
    withArticle: g && code === 'de' ? W(article(lx.gender) + ' ' + lx.lemma, code) : '',
  });
  return [deepBase(x, 'compound_split', lx, { type: 'vsteps', prompt: { word: lx.lemma }, steps, why })];
};
/** Profile examples of a word for one concept (its sense's concept), fit for an item (D20) and with the word found. */
const contexts = (x: DeepCtx, lx: Lex, cid: string): { e: Example; s: DeepSentence }[] =>
  examplesOf(lx)
    .filter(e => e.text && senseMain(lx, e.sense)?.concept === cid)
    .map(e => ({ e, s: deepSentence(x.C, x.code, e.text, lx.id, x.K, x.maxUnknown) }))
    .filter(o => o.s.ok && o.s.target >= 0);
const senseSplit: DeepFn = (x, lx) => {
  const { X, code } = x,
    out: ExerciseItem[] = [];
  for (const cid of lx.senses || []) {
    const group = uniqStr([lx.id, ...(X.byConcept[cid] || []).filter(id => id !== lx.id && x.M.has(id))]).slice(0, 4);
    if (group.length < 2 || new Set(group.map(id => nfc(lexOf(X, id).lemma))).size !== group.length) continue;
    const val = (id: string | undefined): Contrast => (id ? contrastsOf(lexOf(X, id)).find(t => t.concept === cid) : undefined) || {};
    const axis = val(lx.id).axis || val(group[1]).axis || '';
    const words = joinParts(group, ' · ', id => [W(lexOf(X, id).lemma, code), val(id).value ? ' = ' + String(val(id).value) : '']);
    const why = lcXP(axis ? 'lc.expl.senseSplitAxis' : 'lc.expl.senseSplit', { gloss: x.C.concepts[cid]?.gloss || cid, axis, words });
    const mine = contexts(x, lx, cid);
    const hint = (e: Example): string => ([] as unknown[]).concat(e.register || [], e.context || []).join(' · '); // the register and context of the example: often what separates the words
    for (const { e, s } of mine.slice(0, 3))
      out.push(
        deepBase(x, 'sense_split', lx, {
          type: 'vpick',
          ask: lcU('lc.ui.ask.fillGap'),
          prompt: { sentence: gapped(s), tr: e.tr || '', trAfter: e.py || '', hint: hint(e) },
          options: shuffled(
            group.map(id => lexOf(X, id).lemma),
            x.rng,
          ),
          optLang: code,
          answer: lx.lemma,
          unknown: s.unknown,
          why: [...why, '. ', W(e.text, code)],
        }),
      );
    // sorting contexts into the words (kennen / wissen)
    const all = group.map(id => ({ id, cs: id === lx.id ? mine : contexts(x, lexOf(X, id), cid) })).filter(g => g.cs.length);
    if (all.length >= 2 && all.reduce((a, g) => a + Math.min(2, g.cs.length), 0) >= 3) {
      const cards = all.flatMap(g =>
        g.cs.slice(0, 2).map((o, i) => ({
          id: g.id + '#' + String(i),
          tokens: gapped(o.s),
          tr: o.e.tr || '',
          hint: hint(o.e),
          bucket: g.id,
          lex: g.id,
          lang: code,
          unknown: o.s.unknown,
        })),
      );
      out.push(
        deepBase(x, 'sense_split', lx, {
          type: 'vsort',
          ask: lcU('lc.ui.ask.sortGaps'),
          buckets: all.map(g => ({ id: g.id, label: lexOf(X, g.id).lemma, lang: code })),
          cards: shuffled(cards, x.rng),
          unknown: uniqStr(cards.flatMap(c => c.unknown)),
          why,
        }),
      );
    }
  }
  return out;
};
const collocation: DeepFn = (x, lx) => {
  const { X, code, P } = x,
    out: ExerciseItem[] = [],
    own = P.partners.filter(p => p.lex === lx.id);
  const mine = [...collocationsOf(lx), ...examplesOf(lx), ...phrasesOf(lx)].map(o => plainOf(code, o.text || '')).join(' | ');
  for (const p of own) {
    const others = shuffled(P.partners, x.rng)
      .filter(q => q.lex !== lx.id && q.plain !== p.plain && !mine.includes(q.plain))
      .slice(0, 150);
    const wrong = uniqStr(
      rankBy(others, q => (q.side === p.side ? 0 : 2) + (q.n === p.n ? 0 : 1) + (lexOf(X, q.lex).pos === lx.pos ? 0 : 1) + x.rng()).map(
        q => q.text,
      ),
    ).slice(0, 3);
    if (wrong.length < 2) continue;
    const toks = [...p.s.tokens.slice(0, p.from), { gap: true, pre: '', post: '' }, ...p.s.tokens.slice(p.to + 1)];
    out.push(
      deepBase(x, 'collocation', lx, {
        type: 'vpick',
        ask: lcUP('lc.ui.ask.goesWith', { word: W(lx.lemma, code) }),
        prompt: { sentence: toks, tr: p.tr },
        options: shuffled([p.text, ...wrong], x.rng),
        optLang: code,
        answer: p.text,
        why: [W(p.col, code), p.tr ? ' — ' + p.tr : ''],
      }),
    );
  }
  return out;
};
const confusables: DeepFn = (x, lx) => {
  const { X, code, C } = x,
    out: ExerciseItem[] = [],
    conf = confusablesOf(C, code, lx.id).filter(o => x.M.has(o.lex));
  for (const t of contrastsOf(lx)) {
    const group = uniqStr([lx.id, ...conf.filter(o => o.why === 'contrast' && o.concept === t.concept).map(o => o.lex)]).slice(0, 4);
    const val = (id: string): string => contrastsOf(lexOf(X, id)).find(u => u.concept === t.concept)?.value || '';
    if (
      group.length < 2 ||
      !t.value ||
      new Set(group.map(val)).size !== group.length ||
      new Set(group.map(id => nfc(lexOf(X, id).lemma))).size !== group.length
    )
      continue;
    const clue = maskWords(
      t.value,
      group.flatMap(id => [lexOf(X, id).lemma, ...Object.values(lexOf(X, id).forms || {})]),
    );
    out.push(
      deepBase(x, 'confusables', lx, {
        type: 'vpick',
        ask: lcU('lc.ui.ask.whichWord'),
        prompt: { text: `“${C.concepts[String(t.concept)]?.gloss || String(t.concept)}” — ${String(t.axis)}: ${clue}` },
        options: shuffled(
          group.map(id => lexOf(X, id).lemma),
          x.rng,
        ),
        optLang: code,
        answer: lx.lemma,
        why: joinParts(group, ' · ', id => [W(lexOf(X, id).lemma, code), ' = ' + val(id)]),
      }),
    );
  }
  const lemmas = new Set([nfc(lx.lemma)]),
    look: string[] = [];
  for (const o of shuffled(conf, x.rng))
    if (o.why === 'lookalike' && deepGlossOf(C, X, o.lex) !== deepGlossOf(C, X, lx.id) && !lemmas.has(nfc(lexOf(X, o.lex).lemma))) {
      lemmas.add(nfc(lexOf(X, o.lex).lemma));
      look.push(o.lex);
    }
  if (look.length) {
    const group = [lx.id, ...look.slice(0, 3)];
    out.push(
      deepBase(x, 'confusables', lx, {
        type: 'vpick',
        ask: lcU('lc.ui.ask.whichMeans', { gloss: deepGlossOf(C, X, lx.id) }),
        prompt: { text: lcU('lc.ui.prompt.lookAlike') },
        options: shuffled(
          group.map(id => lexOf(X, id).lemma),
          x.rng,
        ),
        optLang: code,
        answer: lx.lemma,
        why: joinParts(group, ' · ', id => {
          const y = lexOf(X, id);
          return [W(y.lemma, code), y.pinyin ? ` ${y.pinyin}` : '', ' = ' + deepGlossOf(C, X, id)];
        }),
      }),
    );
  }
  return out;
};
const intensityScale: DeepFn = (x, lx) => {
  const { X, code, P } = x,
    me = profOf(lx).intensity;
  if (typeof me !== 'number') return [];
  const others = P.scaleOf(lx.id).filter(id => x.M.has(id) && intensityOf(lexOf(X, id)) !== me),
    byVal: Record<string, string> = {};
  for (const id of shuffled(others, x.rng)) {
    const v = intensityOf(lexOf(X, id));
    if (!byVal[v]) byVal[v] = id;
  }
  const group = [lx.id, ...Object.values(byVal)].sort((a, b) => intensityOf(lexOf(X, a)) - intensityOf(lexOf(X, b)));
  if (group.length < 2) return [];
  const why = joinParts(group, ' < ', id => [W(lexOf(X, id).lemma, code), ` (${deepGlossOf(x.C, X, id)}, ${intensityOf(lexOf(X, id))}/5)`]);
  if (group.length >= 3)
    return [
      deepBase(x, 'intensity_scale', lx, {
        type: 'vorder',
        ask: lcU('lc.ui.ask.weakestFirst'),
        cards: group.map(id => ({ text: lexOf(X, id).lemma, lang: code, lex: id, note: deepGlossOf(x.C, X, id) })),
        why,
      }),
    ];
  const strong = group[group.length - 1] as string;
  return [
    deepBase(x, 'intensity_scale', lx, {
      type: 'vpick',
      ask: lcU('lc.ui.ask.stronger'),
      prompt: { text: joinParts(group, ' · ', id => [W(lexOf(X, id).lemma, code), ' = ' + deepGlossOf(x.C, X, id)]) },
      options: shuffled(
        group.map(id => lexOf(X, id).lemma),
        x.rng,
      ),
      optLang: code,
      answer: lexOf(X, strong).lemma,
      why,
    }),
  ];
};
interface RegOption {
  w: string;
  regs: string[];
  nuance: string;
  region?: string | undefined;
}
const registerPick: DeepFn = (x, lx) => {
  const p = profOf(lx),
    { code } = x,
    seen = new Set<string>(),
    opts: RegOption[] = [];
  const cands: RegOption[] = [
    { w: lx.lemma, regs: regsOf(p.register), nuance: mainSenses(lx)[0]?.def || '' },
    ...synonymsOf(lx).map(s => ({ w: s.word as string, regs: regsOf(s.register), nuance: s.nuance || '', region: s.region })),
  ];
  for (const o of cands) {
    const k = plainOf(code, o.w || '');
    if (!k || seen.has(k) || !o.regs.length) continue;
    seen.add(k);
    opts.push(o);
  }
  if (opts.length < 2) return [];
  const out: ExerciseItem[] = [],
    gl = deepGlossOf(x.C, x.X, lx.id);
  for (const r of uniqStr(opts.flatMap(o => o.regs))) {
    const holders = opts.filter(o => o.regs.includes(r));
    const h = holders[0];
    if (holders.length !== 1 || !h) continue;
    const others = opts.filter(o => !o.regs.includes(r));
    if (!others.length) continue;
    const reg = r === 'regional' ? (h.region ? 'regionalNamed' : 'regional') : r;
    const shown = [h, ...pickN(x, others, 3)];
    out.push(
      deepBase(x, 'register_pick', lx, {
        type: 'vpick',
        ask: lcU('lc.ui.ask.registerFits', { reg, region: h.region || '' }),
        prompt: { text: lcU('lc.ui.prompt.wordsAround', { gloss: gl }) },
        options: shuffled(
          shown.map(o => o.w),
          x.rng,
        ),
        optLang: code,
        answer: h.w,
        why: joinParts(shown, ' · ', o => [
          W(o.w, code),
          ` (${o.regs.map(regLabel).join(', ')}${o.region ? ', ' + o.region : ''})`,
          o.nuance ? ' — ' + o.nuance : '',
        ]),
        register: r,
      }),
    );
  }
  return out.sort((a, b) => Number(a.register === 'neutral') - Number(b.register === 'neutral'));
};
interface NuanceOption {
  w: string;
  nuance: string;
  forms: string[];
  clue?: string;
}
const nuancePick: DeepFn = (x, lx) => {
  const { code } = x,
    seen = new Set<string>(),
    opts: NuanceOption[] = [];
  const cands: NuanceOption[] = [
    { w: lx.lemma, nuance: mainSenses(lx)[0]?.def || '', forms: Object.values(lx.forms || {}) },
    ...synonymsOf(lx).map(s => ({ w: s.word as string, nuance: s.nuance || '', forms: [] })),
  ];
  for (const o of cands) {
    const k = plainOf(code, o.w || '');
    if (!k || seen.has(k) || !o.nuance) continue;
    seen.add(k);
    opts.push(o);
  }
  if (opts.length < 2) return [];
  const all = opts.flatMap(o => [o.w, ...o.forms, ...o.w.split(/\s+/).filter(t => codePoints(t).length >= 2)]),
    out: ExerciseItem[] = [];
  for (const o of opts) o.clue = maskWords(o.nuance, all);
  for (const o of opts) {
    const clue = String(o.clue);
    if (clue.replace(/[…\s\p{P}]/gu, '').length < 5) continue;
    const shown = [
      o,
      ...pickN(
        x,
        opts.filter(q => q !== o && q.clue !== clue),
        3,
      ),
    ];
    if (shown.length < 2) continue;
    out.push(
      deepBase(x, 'nuance_pick', lx, {
        type: 'vpick',
        ask: lcU('lc.ui.ask.nuance'),
        prompt: { text: clue },
        options: shuffled(
          shown.map(q => q.w),
          x.rng,
        ),
        optLang: code,
        answer: o.w,
        why: joinParts(shown, ' · ', q => [W(q.w, code), ' — ' + q.nuance]),
      }),
    );
  }
  return out;
};
const connotation: DeepFn = (x, lx) => {
  const p = profOf(lx),
    c = p.connotation;
  if (typeof c !== 'string' || !['positive', 'negative', 'neutral', 'mixed'].includes(c)) return [];
  const word = (v: string): string => lcU('lc.ui.connotation.' + v); // i18n-ignore (key prefix)
  return [
    deepBase(x, 'connotation', lx, {
      type: 'vpick',
      ask: lcU('lc.ui.ask.feeling'),
      prompt: { word: lx.lemma },
      options: (c === 'mixed' ? ['positive', 'neutral', 'negative', 'mixed'] : ['positive', 'neutral', 'negative']).map(word),
      answer: word(c),
      why: [W(lx.lemma, x.code), ` — ${word(c)}`, p.feeling ? '. ' + p.feeling : ''],
    }),
  ];
};
const idiomMeaning: DeepFn = (x, lx) => {
  const { code, P } = x,
    out: ExerciseItem[] = [];
  for (const ph of phrasesOf(lx)) {
    if (!ph.text || !ph.meaning) continue;
    const text = ph.text,
      meaning = ph.meaning;
    const others = P.phrases.filter(q => q.lex !== lx.id && q.meaning !== meaning && plainOf(code, q.text) !== plainOf(code, text));
    const near = rankBy(others, q => (q.kind === ph.kind ? 0 : 1) + x.rng());
    const wrongM = uniqStr(near.map(q => q.meaning)).slice(0, 3),
      wrongT = uniqStr(near.map(q => q.text)).slice(0, 3);
    const s = deepSentence(x.C, code, text, lx.id, x.K, 99),
      why = [W(text, code), ph.tr ? ` (“${ph.tr}”)` : '', ' — ' + meaning, ph.source ? ` — ${ph.source}` : ''];
    if (wrongM.length >= 2)
      out.push(
        deepBase(x, 'idiom_meaning', lx, {
          type: 'vpick',
          ask: ph.kind ? lcU('lc.ui.ask.meaningOfKind', { kind: phraseKind(ph.kind) }) : lcU('lc.ui.ask.meaning'),
          prompt: { sentence: s.tokens, lit: ph.tr || '' },
          options: shuffled([meaning, ...wrongM], x.rng),
          answer: meaning,
          unknown: s.unknown,
          why,
        }),
      );
    if (wrongT.length >= 2)
      out.push(
        deepBase(x, 'idiom_meaning', lx, {
          type: 'vpick',
          ask: lcU('lc.ui.ask.whichExpression'),
          prompt: { text: meaning },
          options: shuffled([text, ...wrongT], x.rng),
          optLang: code,
          answer: text,
          why,
        }),
      );
  }
  return out;
};
const exampleCloze: DeepFn = (x, lx) => {
  const { X, code } = x,
    out: ExerciseItem[] = [],
    ownForms = new Set([lx.lemma, ...Object.values(lx.forms || {}), ...(lx.alts || [])].map(f => plainOf(code, f)));
  const con = x.C.concepts[String((lx.senses || [])[0])] || { field: undefined },
    sc = (y: Lex): number => {
      const k = x.C.concepts[String((y.senses || [])[0])] || { field: undefined };
      return (x.M.has(y.id) ? 0 : 2) + (k.field && k.field === con.field ? 0 : 1) + x.rng();
    };
  const pool = shuffled(
    Object.values(X.lex).filter(
      y => y.id !== lx.id && y.pos === lx.pos && (y.senses || []).length && !(y.senses || []).some(c => (lx.senses || []).includes(c)),
    ),
    x.rng,
  ).slice(0, 80);
  const ranked = rankBy(pool, sc);
  for (const e of examplesOf(lx)) {
    if (!e.text) continue;
    const s = deepSentence(x.C, code, e.text, lx.id, x.K, x.maxUnknown);
    if (!s.ok || s.target < 0) continue;
    const tg = s.tokens[s.target] as DeepToken,
      ans = String(tg.form),
      cap = /^\p{Lu}/u.test(ans) && !/^\p{Lu}/u.test(lx.lemma);
    if (!ownForms.has(plainOf(code, ans))) continue; // a form changed by an attached prefix (لِ + الْـ → لِلْـ): no clean gap
    const formOf = (y: Lex): string | null | undefined => {
      if (tg.cell) {
        const f = y.forms || {},
          kk = Object.keys(f).find(c => canon(c) === canon(tg.cell));
        return kk ? f[kk] : null;
      }
      return Object.keys(y.forms || {}).length ? null : y.lemma;
    };
    const wrong = uniqStr(
      ranked
        .map(formOf)
        .filter((f): f is string => !!f && !ownForms.has(plainOf(code, f)) && plainOf(code, f) !== plainOf(code, ans))
        .map(f => (cap ? capFirst(f) : f)),
    ).slice(0, 3);
    if (wrong.length < 2) continue;
    out.push(
      deepBase(x, 'example_cloze', lx, {
        type: 'vpick',
        ask: lcU('lc.ui.ask.fillGap'),
        prompt: { sentence: gapped(s), tr: e.tr || '', trAfter: e.py || '' },
        options: shuffled([ans, ...wrong], x.rng),
        optLang: code,
        answer: ans,
        unknown: s.unknown,
        why: [W(e.text, code), e.tr ? ' — ' + e.tr : '', tg.cell ? ` (${cellLabel(tg.cell)})` : ''],
      }),
    );
  }
  return out;
};
const sensePick: DeepFn = (x, lx) => {
  const ms = mainSenses(lx).filter(s => s.def);
  if (ms.length < 2) return [];
  const out: ExerciseItem[] = [];
  for (const e of examplesOf(lx)) {
    const m = senseMain(lx, e.sense);
    if (!m || !ms.includes(m) || !e.text) continue;
    const s = deepSentence(x.C, x.code, e.text, lx.id, x.K, x.maxUnknown);
    if (!s.ok) continue;
    const shown = [
      m,
      ...pickN(
        x,
        ms.filter(o => o !== m && o.def !== m.def),
        3,
      ),
    ];
    out.push(
      deepBase(x, 'sense_pick', lx, {
        type: 'vpick',
        ask: lcUP('lc.ui.ask.whichMeaning', { word: W(lx.lemma, x.code) }),
        prompt: { sentence: s.tokens, trAfter: [e.tr, e.py].filter(Boolean).join(' · ') },
        options: shuffled(
          shown.map(o => o.def),
          x.rng,
        ),
        answer: m.def,
        unknown: s.unknown,
        why: [W(e.text, x.code), e.tr ? ' — ' + e.tr : '', ' → ' + String(m.def)],
      }),
    );
  }
  return out;
};
const etymologyLink: DeepFn = (x, lx) => {
  const { X, code, C } = x,
    ety = profOf(lx).etymology;
  if (!ety?.text) return [];
  const hide = [
    lx.lemma,
    ...Object.values(lx.forms || {}),
    lx.trad,
    lx.translit,
    lx.pinyin,
    lx.pinyin && pinyinMarksToNumbers(lx.pinyin).replace(/\d/g, ''),
    ...lx.lemma.split(/\s+/),
    ...(code === 'zh' ? [...codePoints(lx.lemma), ...(lx.trad ? codePoints(lx.trad) : [])] : []),
  ];
  const clue = firstSentences(maskWords(ety.text, hide));
  if (plainOf(code, clue).includes(plainOf(code, lx.lemma)) || clue.replace(/[…\s\p{P}]/gu, '').length < 10) return [];
  const con = C.concepts[String((lx.senses || [])[0])] || { field: undefined };
  const pool = shuffled(
    Object.values(X.lex).filter(y => {
      const t = profOf(y).etymology?.text;
      return y.id !== lx.id && t && t !== ety.text && nfc(y.lemma) !== nfc(lx.lemma);
    }),
    x.rng,
  ).slice(0, 80);
  const sc = (y: Lex): number =>
    (x.M.has(y.id) ? 0 : 2) +
    (y.pos === lx.pos ? 0 : 1) +
    ((C.concepts[String((y.senses || [])[0])] || { field: undefined }).field === con.field ? 0 : 1) +
    x.rng();
  const wrong = uniqStr(rankBy(pool, sc).map(y => y.lemma)).slice(0, 3);
  if (wrong.length < 2) return [];
  return [
    deepBase(x, 'etymology_link', lx, {
      type: 'vpick',
      ask: lcU('lc.ui.ask.comesFrom'),
      prompt: { text: clue },
      options: shuffled([lx.lemma, ...wrong], x.rng),
      optLang: code,
      answer: lx.lemma,
      why: [W(lx.lemma, code), ' — ' + textOf(ety.text), ety.src ? ` (${textOf(ety.src)})` : ''],
    }),
  ];
};
/** The generators: DEEP[type](x, lx) → items for one word. */
const DEEP: Readonly<Record<string, DeepFn>> = {
  root_family: rootFamily,
  compound_split: compoundSplitItems,
  sense_split: senseSplit,
  collocation,
  confusables,
  intensity_scale: intensityScale,
  register_pick: registerPick,
  nuance_pick: nuancePick,
  connotation,
  idiom_meaning: idiomMeaning,
  example_cloze: exampleCloze,
  sense_pick: sensePick,
  etymology_link: etymologyLink,
};

export interface DeepOptions {
  types?: readonly string[];
  max?: number;
  rng?: Rng;
  k?: Known;
  maxUnknown?: number | string;
  strictKnown?: boolean;
  perWord?: number;
}
/** Depth items for some words of one language, the types mixed (one per word and type in turn). opts: {types, max = 10, rng, k, maxUnknown = 'auto', strictKnown, perWord} */
export function deepItems(C: Course, L: Learner, code: string, lexIds: readonly string[], opts: DeepOptions = {}): ExerciseItem[] {
  const X = C.lang[code] as CourseLang,
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    max = opts.max ?? 10,
    perWord = opts.perWord ?? (lexIds.length > 1 ? 2 : Infinity);
  const M = new Set(Object.keys(k.state).filter(id => MET.has(String(k.state[id]))));
  const x: DeepCtx = {
    C,
    L,
    code,
    X,
    K: k.R,
    M,
    rng,
    maxUnknown: opts.strictKnown ? 0 : (opts.maxUnknown ?? 'auto'),
    P: deepPools(C, code),
  };
  const types = (opts.types || DEEP_TYPES).filter(t => Object.hasOwn(DEEP, t)),
    pools: ExerciseItem[][] = [];
  for (const t of shuffled(types, rng)) {
    const gen = DEEP[t] as DeepFn;
    const per = lexIds
        .filter(id => X.lex[id])
        .map(id => shuffled(gen(x, lexOf(X, id)), rng))
        .filter(a => a.length),
      q: ExerciseItem[] = [];
    while (per.some(a => a.length)) for (const a of per) if (a.length) q.push(a.shift() as ExerciseItem);
    if (q.length) pools.push(q);
  }
  const out: ExerciseItem[] = [],
    used: Record<string, number> = {};
  let i = 0;
  while (out.length < max && pools.some(p => p.length)) {
    const p = pools[i++ % pools.length] as ExerciseItem[];
    if (!p.length) continue;
    const j = p.findIndex(it => (used[String(it.lex)] || 0) < perWord);
    if (j < 0) {
      p.length = 0;
      continue;
    }
    const it = p.splice(j, 1)[0] as ExerciseItem,
      lex = String(it.lex);
    used[lex] = (used[lex] || 0) + 1;
    out.push(it);
  }
  return out;
}
/** The depth types a word's data allows for this learner (for 🏋️ practise this word). */
export function deepTypes(C: Course, L: Learner, code: string, lexId: string, opts: DeepOptions = {}): string[] {
  const its = deepItems(C, L, code, [lexId], { ...opts, max: 999, rng: opts.rng || (() => 0.5) });
  return DEEP_TYPES.filter(t => its.some(it => it.kind === t));
}
/** Record a depth item as a review of its word(s): its track; a sorting item reviews every word on it (perLex: {lexId: right}). */
export function deepRecord(
  C: Course,
  L: Learner,
  code: string,
  item: { lex?: unknown; track?: unknown; kind?: unknown },
  ok: boolean,
  day: number,
  perLex?: Readonly<Record<string, boolean>> | null,
): void {
  const X = C.lang[code] as CourseLang;
  if (perLex && Object.keys(perLex).length) {
    for (const [id, good] of Object.entries(perLex))
      if (X.lex[id]) review(C, L, code, id, textOf(item.track || 'r'), good ? 'good' : 'again', day);
  } else review(C, L, code, textOf(item.lex), textOf(item.track || deepTrack(textOf(item.kind))), ok ? 'good' : 'again', day);
}
/** Deepening for the daily session (§7.5): 1–3 items for words already known (≥ known_r), not due today, the least recently reviewed first,
 *  languages in turn. → [{lang, lex, item}] */
export function deepenPlan(
  C: Course,
  L: Learner,
  { day, languages, n = 3, rng = Math.random }: { day?: number; languages?: readonly string[]; n?: number; rng?: Rng } = {},
): { lang: string; lex: string; item: ExerciseItem }[] {
  const langs = (languages || L.settings.languages || C.languages).filter(c => C.lang[c]),
    queues: { c: string; k: Known; cand: string[] }[] = [];
  for (const c of langs) {
    const k = known(C, L, c),
      items = L.langs[c]?.items || {},
      lex = (C.lang[c] as CourseLang).lex;
    const last = (id: string): number => Math.max(items[id]?.r?.last ?? -1, items[id]?.p?.last ?? -1);
    const due = (id: string): boolean =>
      (['r', 'p'] as const).some(t => {
        const tr = items[id]?.[t];
        return !!tr && day !== undefined && tr.due <= day;
      });
    const cand = shuffled(
      Object.keys(lex).filter(id => ['known_r', 'known_p', 'mastered'].includes(String(k.state[id])) && lex[id]?.profile && !due(id)),
      rng,
    ).sort((a, b) => last(a) - last(b));
    queues.push({ c, k, cand });
  }
  const out: { lang: string; lex: string; item: ExerciseItem }[] = [];
  let tries = 0;
  while (out.length < n && queues.some(q => q.cand.length) && tries++ < 60) {
    for (const q of queues) {
      if (out.length >= n || !q.cand.length) continue;
      const id = q.cand.shift() as string;
      let it: ExerciseItem | undefined;
      for (const t of shuffled(DEEP_TYPES, rng)) if ((it = deepItems(C, L, q.c, [id], { k: q.k, rng, max: 1, types: [t] })[0])) break; // one type at a time: only the indexes it needs are built
      if (it) out.push({ lang: q.c, lex: id, item: it });
    }
  }
  return out;
}
const deepGen =
  (type: string) =>
  (ctx: GenContext): ExerciseItem[] => {
    const gc = ctx.gen.concepts;
    return deepItems(
      ctx.C,
      ctx.L,
      ctx.code,
      [...ctx.K].filter(id => {
        const lx = ctx.C.lang[ctx.code]?.lex[id];
        return lx && (!ctx.gen.pos || lx.pos === ctx.gen.pos) && (!gc || (lx.senses || []).some(c => gc.some(p => c.startsWith(p))));
      }),
      { k: ctx.k, rng: ctx.rng, types: [type], max: ctx.max },
    ).map(it => ({ ...it, fn: ctx.fid }));
  };
registerGenerators(Object.fromEntries(DEEP_TYPES.map(t => [t, deepGen(t)])));
