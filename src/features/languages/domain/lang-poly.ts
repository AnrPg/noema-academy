/**
 * P6 — the polyglot layer (engine/langcore.js §P6, lines ~2836–3315; docs/LANGUAGES.md §6.6, §7.5, §9): parallel sentences,
 * bridges, comparison statements, polyglot exercises, interleaved sessions. Every answer comes from the stored data. The module
 * registers its exercise types (GEN) and its step of the daily plan (polyPlan: bridged words side by side, one polyglot item).
 */
import { textOf } from '../../../kernel/text.ts';
import { codePoints, decapFirst, hasMarks, nfc, shuffled, stripMarks, uniqStr } from './lang-basics.ts';
import { endPunct, registerGenerators, sentenceTiles, wrongTile, type ExerciseItem, type GenContext } from './lang-exercises.ts';
import { known } from './lang-learner.ts';
import { nativeKnows, nativeOf } from './lang-native.ts';
import { selectSentences, type Selected } from './lang-sentences.ts';
import { registerSessionStep, SECONDS, type SessionPlanStep } from './lang-session.ts';
import { lcLocale, lcX } from './lang-text.ts';
import type { Course, CourseLang, Known, KnownLang, Learner, Lexeme, Rng, Token, WorldFeature } from './lang-types.ts';

/** A small seeded random generator: the plan of a day stays the same when the home is drawn again. */
export function seeded(n: number): Rng {
  let a = n >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The marks a bracket note of a gloss carries: G gender of the person, N number of “you”, R formality. */
export interface GlossMarks {
  G?: 'F' | 'M';
  N?: 'PL' | 'DU' | 'SG';
  R?: 'INF' | 'FORM';
}

// ---- the same meaning in several languages: same frame + same gloss (bracket notes set aside, but never contradicting) ----
const CONTRACT: readonly [RegExp, string][] = [
  [/\bcan't\b/g, 'can not'],
  [/\bwon't\b/g, 'will not'],
  [/\bcannot\b/g, 'can not'],
  [/n't\b/g, ' not'],
  [/'m\b/g, ' am'],
  [/'re\b/g, ' are'],
  [/'ve\b/g, ' have'],
  [/'ll\b/g, ' will'],
  [/'d\b/g, ' would'],
  [/'s\b/g, ' is'],
];
function noteMarks(s0: string, m: GlossMarks): GlossMarks {
  const s = s0.toLowerCase();
  if (/\b(wom[ae]n|female|feminine|fem|f|girls?)\b/.test(s)) m.G = 'F';
  else if (/\b(m[ae]n|male|masculine|masc|m|boys?)\b/.test(s)) m.G = 'M';
  if (/\b(pl|plural|you all|all of you|several people|a group)\b/.test(s)) m.N = 'PL';
  else if (/\b(two|dual|both)\b/.test(s)) m.N = 'DU';
  else if (/\b(sg|singular|one person)\b/.test(s)) m.N = 'SG';
  if (/\b(informal|familiar|casual)\b/.test(s)) m.R = 'INF';
  else if (/\b(formal|polite|respectful)\b/.test(s)) m.R = 'FORM';
  return m;
}
/** A gloss → {key: the meaning folded, marks: {G: gender of the person, N: number of “you”, R: formality}} */
export function glossKey(g: unknown): { key: string; marks: GlossMarks } {
  const marks: GlossMarks = {};
  let t = nfc(g)
    .replace(/[’‘`´]/g, "'")
    .replace(/[([]([^)\]]*)[)\]]/g, (_x, inner: string) => {
      noteMarks(inner, marks);
      return ' ';
    })
    .toLowerCase();
  for (const [re, to] of CONTRACT) t = t.replace(re, to);
  return {
    key: t
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    marks,
  };
}
/** A short stable hash of a text (cyrb53, base 36). */
export function hash36(str: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
/** The meaning key of a sentence (D19 §3: computed from the master gloss, stored as s.mk at build, kept by a facade):
 *  {k: hash of the folded gloss, G?, N?, R?: the bracket marks}. A sentence without s.mk gets it from its gloss (the master). */
export function meaningKeyOf(s: { mk?: unknown; gloss?: unknown } | null | undefined): unknown {
  if (s && s.mk && typeof s.mk === 'object') return s.mk;
  if (!s || !s.gloss) return null;
  const g = glossKey(s.gloss);
  return { k: hash36(g.key), ...g.marks };
}

/* ---------- shared helpers ---------- */
/** A word folded for comparison across languages: no marks, no case, letters and digits only. */
const polyFold = (code: string, s: unknown): string =>
  stripMarks(code, nfc(s))
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
const sharedSenses = (a: Lexeme | null | undefined, b: Lexeme | null | undefined): string[] =>
  (a?.senses || []).filter(s => (b?.senses || []).includes(s));
/** The active languages of a learner (or the ones asked for) that the course has. */
const polyLangs = (C: Course, L: Learner, langs: readonly string[] | null | undefined): string[] =>
  uniqStr((langs || (L.settings.languages as string[] | undefined) || C.languages).filter(c => C.lang[c]));
type KnownMap = Record<string, Known>;
const knownMap = (C: Course, L: Learner, langs: readonly string[], k: Readonly<Record<string, Known>> | null | undefined): KnownMap => {
  const K: KnownMap = { ...(k || {}) };
  for (const c of langs) if (!K[c]) K[c] = known(C, L, c);
  return K;
};
const langOf = (C: Course, code: string): CourseLang => C.lang[code] as CourseLang;
const kOf = (K: KnownMap, c: string): Known => K[c] as Known;

/* ---------- parallel sentences ---------- */
type Marks = Partial<Record<'G' | 'N' | 'R', string>>;
/** A group of bank sentences that mean the same in ≥ 2 course languages. */
export interface ParallelGroup {
  key: string;
  frame: string;
  gloss: string;
  by: Record<string, { id: string; marks: Marks }[]>;
}
/** A word of a course language. */
export interface WordRef {
  lang: string;
  lex: string;
}
/** A bridge between two words of the course languages. */
export interface Bridge {
  kind: 'cognate' | 'loan' | 'falseFriend';
  a: WordRef;
  b: WordRef;
  via: string[];
  same: boolean;
  note: string;
  roots?: [string, string];
}
/** A link of a course word to a language outside the course (the learner's, by its etymology). */
export interface KnownLink {
  lang: string;
  lex: string;
  code: string;
  word: string;
  kind: string;
  note: string;
  noteAt?: number;
}
export interface Bridges {
  stamp: string;
  list: Bridge[];
  known: KnownLink[];
  byWord: Map<string, Bridge[]>;
}
/** A word of another language named in a text. */
export interface Mention {
  code: string;
  word: string;
  kind: string;
  note: string;
  named: boolean;
  s?: number;
}
type PolyCourse = Course & {
  _par?: { groups: ParallelGroup[]; of: Record<string, ParallelGroup> };
  _names?: { names: Record<string, string>; re: RegExp | null };
  _bridges?: Bridges;
  _romans?: Record<string, Set<string>>;
};
type MarkKey = { k: string; G?: string; N?: string; R?: string };

/** Groups of bank sentences that mean the same in ≥ 2 course languages: [{key, frame, gloss, by: {lang: [{id, marks}]}}] (cached). */
export function parallelGroups(C0: Course): ParallelGroup[] {
  const C = C0 as PolyCourse;
  if (C._par) return C._par.groups;
  const map = new Map<string, ParallelGroup>(),
    of: Record<string, ParallelGroup> = {};
  for (const code of C.languages)
    for (const s of langOf(C, code).sentences) {
      if (!s.frame || !s.gloss) continue;
      const mk = meaningKeyOf(s) as MarkKey,
        key = s.frame + '|' + mk.k,
        marks: Marks = {};
      for (const m of ['G', 'N', 'R'] as const) if (mk[m]) marks[m] = mk[m];
      let G = map.get(key);
      if (!G) map.set(key, (G = { key, frame: s.frame, gloss: s.gloss, by: {} }));
      (G.by[code] = G.by[code] || []).push({ id: s.id, marks });
      of[code + '|' + s.id] = G;
    }
  const groups = [...map.values()].filter(G => Object.keys(G.by).length >= 2);
  C._par = { groups, of };
  return groups;
}
/** The sentences of language `to` that say what sentence `sid` of `code` says (the bracket notes decide between variants). */
export function equivalents(C0: Course, code: string, sid: string, to: string): string[] {
  const C = C0 as PolyCourse;
  parallelGroups(C);
  const G = C._par?.of[code + '|' + sid];
  const toList = G?.by[to];
  if (!G || !toList || code === to) return [];
  const src = (G.by[code] || []).find(x => x.id === sid);
  let cands = toList.slice();
  for (const cat of ['G', 'N', 'R'] as const) {
    const want = src?.marks[cat];
    if (want) {
      const same = cands.filter(x => x.marks[cat] === want);
      cands = same.length ? same : cands.filter(x => !x.marks[cat]);
    } else {
      const plain = cands.filter(x => !x.marks[cat]);
      if (plain.length) cands = plain;
    }
  }
  return cands.map(x => x.id);
}
/** {lang: [ids]} — the same meaning as sentence `sid` in every other language (langs: which ones). */
export function parallelOf(C: Course, code: string, sid: string, langs?: readonly string[] | null): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of langs || C.languages) {
    if (c === code) continue;
    const e = equivalents(C, code, sid, c);
    if (e.length) out[c] = e;
  }
  return out;
}

/* ---------- bridges: related words across the course languages and to the learner's languages (computed from the stored data) ---------- */
/* i18n-ignore-start — letters, and the English words of etymology texts the parser skips */
const AR_HE: Readonly<Record<string, string>> = {
  ا: 'א',
  أ: 'א',
  إ: 'א',
  آ: 'א',
  ء: 'א',
  ئ: 'א',
  ؤ: 'א',
  ب: 'ב',
  ت: 'ת',
  ث: 'ש',
  ج: 'ג',
  ح: 'ח',
  خ: 'ח',
  د: 'ד',
  ذ: 'ז',
  ر: 'ר',
  ز: 'ז',
  س: 'שס',
  ش: 'ש',
  ص: 'צ',
  ض: 'צ',
  ط: 'ט',
  ظ: 'צט',
  ع: 'ע',
  غ: 'ע',
  ف: 'פ',
  ق: 'ק',
  ك: 'כ',
  ل: 'ל',
  م: 'מ',
  ن: 'נ',
  ه: 'ה',
  و: 'וי',
  ي: 'יו',
  ى: 'יו',
};
const HE_FINAL: Readonly<Record<string, string>> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
const rootLetters = (code: string, r: unknown): string[] =>
  typeof r === 'string'
    ? codePoints(stripMarks(code, r))
        .filter(ch => /\p{L}/u.test(ch))
        .map(ch => HE_FINAL[ch] || ch)
    : [];
/** The root of a word as its facade states it (D14: {none: why} = no root), else the top-level field. */
const polyRootOf = (lx: Lexeme | null | undefined): string | null => {
  const f = lx?.features;
  if (f && 'root' in f) return typeof f.root === 'string' ? f.root : null;
  return typeof lx?.root === 'string' ? lx.root : null;
};
/** Do an Arabic and a Hebrew root correspond by the regular sound correspondences? */
export function rootsCorrespond(ra: unknown, rh: unknown): boolean {
  const a = rootLetters('ar', ra),
    b = rootLetters('he', rh);
  return a.length >= 2 && a.length === b.length && a.every((ch, i) => (AR_HE[ch] || '').includes(b[i] as string));
}
const QUALIFIER =
  /(?:Proto-|Pre-|Old|Middle|Classical|Ancient|Byzantine|Late|Medieval|Biblical|Mishnaic|Koine|Vulgar|Early|Ottoman|Egyptian|Levantine|Gulf|Literary|Moroccan|Iraqi|Syrian|Palestinian|Swiss|Austrian|American|British|Brazilian|Western|Eastern|Northern|Southern|Upper|Lower|High|Low|Judeo-|Jewish|Imperial|Archaic|Colloquial|Dialectal|Regional|Taiwanese|Mainland|Hong Kong)\s*$/;
const NOT_A_WORD = new Set(
  (
    'and or for entry word words people the a an in au la le el from speakers speaker also via with to of as is was are has have it its this that which who form forms name names spelling origin source sense meaning ' +
    'edition cognate cognates loan loanword term verb noun adjective plural dialect dialects variety cousin equivalent translation calque version influence ultimately itself one same'
  ).split(' '),
);
const NON_LATIN_LANGS = new Set(
  'el ru uk bg mk be kk ky mn tg hi bn ur fa ps hy pa gu mr ne ar he yi am ti zh yue my bo ja ko ka ta te ml kn si km th lo dv'.split(' '),
); // codes of languages not written in Latin letters
/* i18n-ignore-end */
/** A text in the Markdown subset of the notes (R2) as plain sentences: list marks, → and the emphasis stars go (a star glued to one
 *  form only, a wrong form *gegesst, stays). */
const mdPlain = (t: string): string =>
  t
    .replace(/^[ \t]*(?:[-→•]|\d+\.)[ \t]+/gm, '')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/(^|[^\p{L}\p{M}*])\*([^*\s][^*\n]*?)\*(?![\p{L}\p{M}*])/gu, '$1$2');
const CUES: readonly [string, RegExp][] = [
  ['other', /\b(another word|other words?|different word|unrelated|not related|instead)\b/g],
  ['calque', /\b(calques?|loan[- ]translation|translated from|built (?:exactly )?like)\b/g],
  ['loan', /\b(borrow\w*|loan\w*|internationalism|from|via|through|passed into|whence|derived?s?|adopted|taken over|goes back|go back)\b/g],
  ['cognate', /\b(cognates?|related|akin|inherited|same root|continues|shares?|doublet)\b/g],
  ['compare', /\b(compare[sd]?|cf|see|like|as in|matches|similar)\b/g],
];
function cueOf(before: string, after: string, sentence: string): string {
  if (/false friend/i.test(sentence)) return 'falseFriend';
  let best = 'mention',
    at = -1;
  for (const [kind, re] of CUES)
    for (const m of before.toLowerCase().matchAll(re))
      if (m.index > at) {
        at = m.index;
        best = kind;
      }
  if (best === 'mention')
    for (const [kind, re] of CUES.slice(2, 4))
      if (new RegExp(re.source).test(after.toLowerCase())) {
        best = kind;
        break;
      }
  return best;
}
const SCRIPT_RUN: Readonly<Record<string, RegExp>> = {
  Arab: /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]+(?:\s[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]+)?/g,
  Hebr: /[\u0590-\u05ff\ufb1d-\ufb4f]+(?:\s[\u0590-\u05ff\ufb1d-\ufb4f]+)?/g,
  Hani: /[\u3400-\u9fff\uf900-\ufaff]+/g,
  Hans: /[\u3400-\u9fff\uf900-\ufaff]+/g,
  Hant: /[\u3400-\u9fff\uf900-\ufaff]+/g,
};
/** The language names a text may use: those of the world profiles and of the course languages → code (cached on C). */
function nameIndex(C0: Course): { names: Record<string, string>; re: RegExp | null } {
  const C = C0 as PolyCourse;
  if (C._names) return C._names;
  const names: Record<string, string> = {};
  for (const l of C.data.world?.languages || []) names[String(l.name).split(' (')[0] as string] = l.code;
  for (const c of C.languages) {
    const n = langOf(C, c).language.name;
    if (n) names[n.split(' (')[0] as string] = c;
  }
  if (names.Chinese) names.Mandarin = names.Chinese;
  const list = Object.keys(names)
    .sort((a, b) => b.length - a.length)
    .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return (C._names = {
    names,
    re: list.length ? new RegExp(`(?<![\\p{L}\\p{M}-])(${list.join('|')})(?![\\p{L}-])[ \\u00a0]+`, 'gu') : null,
  });
}
/** Words of other languages named in a text: [{code, word, kind: loan|cognate|compare|falseFriend|mention, note, named}] */
export function mentionsIn(C: Course, text0: unknown, ownCode: string): Mention[] {
  const out: Mention[] = [],
    spans: [number, number][] = [],
    subjects: { s: number; at: number }[] = [],
    NI = nameIndex(C);
  const text = mdPlain(nfc(text0 || ''));
  if (!text) return out;
  const sentenceAt = (i: number): [number, number] => {
    const s = Math.max(text.lastIndexOf('. ', i), text.lastIndexOf('; ', i), text.lastIndexOf('? ', i), text.lastIndexOf('\n', i)) + 1;
    let e = text.slice(i).search(/[.;?](\s|$)|\n/);
    e = e < 0 ? text.length : i + e + 1;
    return [s, e];
  };
  if (NI.re)
    for (const m of text.matchAll(NI.re)) {
      const m1 = m[1] as string;
      const pre = text.slice(Math.max(0, m.index - 14), m.index),
        [s, e] = sentenceAt(m.index),
        before = text.slice(s, m.index);
      // a sentence about another word (“English shallot is from French échalote”): a language named with no cue before it; what follows is about that word
      const subject = NI.names[m1] !== ownCode && !CUES.some(([, re]) => new RegExp(re.source, 'i').test(before)),
        about = subjects.some(x => x.s === s && x.at < m.index);
      if (subject && !QUALIFIER.test(pre)) subjects.push({ s, at: m.index });
      if (QUALIFIER.test(pre) || /\b(an?|the)\s+$/i.test(pre) || /[“‘"]\s*$/.test(pre)) continue;
      const rest = text.slice(m.index + m[0].length);
      let word: string | null = null;
      if (/^[A-Za-zÀ-ɏ]/.test(rest)) {
        const w = (rest.match(/^[\p{L}\p{M}'’-]+/u) || [''])[0].replace(/['’-]+$/, ''),
          after = rest.slice(w.length);
        const adjective =
          NON_LATIN_LANGS.has(String(NI.names[m1])) && /^[A-Za-z'’-]+$/.test(w) && /\bin\s+$/i.test(pre) && !/\bas\s+in\s+$/i.test(pre); // “in Russian history”: the name is an adjective, the English word no citation
        if (
          w.length >= 2 &&
          !adjective &&
          !NOT_A_WORD.has(w.toLowerCase()) &&
          /^(?:['’]?\s*[(,;:.)”’—–]|\s+(?:and|or)\b|\s*$)/u.test(after)
        )
          word = w;
      } else if (!/^[“"‘(\s]/.test(rest)) {
        const w = (rest.match(/^[^\s,;:.()“”"!?،؛。，、]+/u) || [''])[0];
        if (codePoints(w).length >= 2 || /[㐀-鿿]/.test(w)) word = w;
      }
      if (!word) continue;
      const code = NI.names[m1] as string,
        at = m.index + m[0].length,
        sentence = text.slice(s, e).trim();
      spans.push([at, at + word.length]);
      const ff = /false friend/i.test(sentence),
        again = ff && out.some(x => x.s === s && x.code === code); // a false-friend sentence: the first word of each language is the one it is about
      if (code !== ownCode)
        out.push({
          code,
          word,
          kind: again ? 'other' : about && !ff ? 'other' : cueOf(before, text.slice(at + word.length, e), sentence),
          note: sentence,
          named: true,
          s,
        });
      else out.push({ code, word, kind: 'own', note: sentence, named: true, s });
    }
  // runs of another course language's own script, without its name (they count only when they mean the same, or in a false-friend sentence: see bridges)
  for (const c of C.languages) {
    const re = SCRIPT_RUN[String(langOf(C, c).language.script)];
    if (!re || c === ownCode || C.lang[ownCode]?.language.script === langOf(C, c).language.script) continue;
    for (const m of text.matchAll(re)) {
      if (spans.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
      const [s, e] = sentenceAt(m.index),
        sentence = text.slice(s, e).trim();
      out.push({
        code: c,
        word: m[0],
        kind: cueOf(text.slice(s, m.index), text.slice(m.index + m[0].length, e), sentence),
        note: sentence,
        named: false,
      });
    }
  }
  return out;
}
const familyOf = (C: Course, code: string): string | null => (C.data.world?.languages || []).find(l => l.code === code)?.family || null;
/** A word named in a text → the lexemes of a course language it is (direct readings of the form index; a two-word span is tried first). */
function resolveWord(C: Course, code: string, w: string): string[] {
  const X = langOf(C, code),
    tries = w.includes(' ') ? [w, w.split(' ')[0] as string] : [w];
  const trimEnd = (t: string): string => (code === 'ar' ? nfc(t).replace(/[\u064B-\u0650\u0652]+$/u, '') : nfc(t)); // the case ending a citation may leave out
  for (const t0 of tries) {
    const t = nfc(t0.replace(/[“”"'’(),.;:]+/g, ''));
    let ms = X.forms.get(t) || (X.language.capitalizeFirst ? X.forms.get(decapFirst(t)) : null);
    if (!ms) {
      ms = X.forms.get(stripMarks(code, t)) || [];
      if (hasMarks(code, t))
        ms = ms.filter(m => {
          const lx = X.lex[m.l] as Lexeme;
          return [lx.lemma, ...Object.values(lx.forms || {})].some(f => trimEnd(f) === trimEnd(t));
        }); // a vocalized word must match as written (أَبّ is not أَب)
    }
    if (ms.length) return uniqStr(ms.map(m => m.l));
  }
  return [];
}
interface ProfileTexts {
  etymology?: { text?: unknown } | undefined;
  pitfalls?: unknown[] | undefined;
  subtleties?: unknown[] | undefined;
  notes?: unknown;
}
interface MasterTexts {
  etymology?: unknown;
  pitfalls?: unknown[];
  subtleties?: unknown[];
  notes?: unknown;
}
type NoteEntry = { text?: unknown; for?: unknown } | null | undefined;
/** Every bridge of the course: {list: [{kind: cognate|loan|falseFriend, a:{lang,lex}, b:{lang,lex}, via: [root|etymology|source|pitfall], same, note, roots?}],
 *  known: [{lang, lex, code, word, kind, note}] — links to languages outside the course (the learner's, by their etymology), byWord}.
 *  Cached until the profiles change. */
export function bridges(C0: Course): Bridges {
  const C = C0 as PolyCourse;
  const stamp =
    String(C.languages.reduce((n, c) => n + Object.values(langOf(C, c).lex).filter(x => x.profile).length, 0)) + '|' + lcLocale(); // the notes are in the current language
  if (C._bridges && C._bridges.stamp === stamp) return C._bridges;
  const pairs = new Map<string, Bridge>(),
    knownL: KnownLink[] = [],
    bySource = new Map<string, (WordRef & { word: string })[]>();
  const RANK: Readonly<Record<Bridge['kind'], number>> = { cognate: 1, loan: 2, falseFriend: 3 };
  const lexOf = (w: WordRef): Lexeme | undefined => C.lang[w.lang]?.lex[w.lex];
  const add = (kind: Bridge['kind'], a: WordRef, b: WordRef, via: string, note: string, extra: { roots?: [string, string] } = {}): void => {
    if (a.lang === b.lang) return;
    const [x, y] = [a, b].sort((p, q) => (p.lang + p.lex < q.lang + q.lex ? -1 : 1)) as [WordRef, WordRef],
      key = `${x.lang}:${x.lex}|${y.lang}:${y.lex}`;
    const same = sharedSenses(lexOf(a), lexOf(b)).length > 0;
    if (kind === 'falseFriend' && same) return; // the course gives them a meaning in common: not a false friend here
    const o = pairs.get(key);
    if (!o) {
      pairs.set(key, { kind, a: x, b: y, via: [via], same, note: note || '', ...extra });
      return;
    }
    if (RANK[kind] > RANK[o.kind]) {
      o.kind = kind;
      if (note) o.note = note;
    } else if (note && !o.note) o.note = note;
    if (!o.via.includes(via)) o.via.push(via);
    Object.assign(o, extra);
  };
  // 1 · roots: an Arabic and a Hebrew word with corresponding radicals and a meaning in common
  if (C.lang.ar && C.lang.he) {
    const heBy = new Map<string, Lexeme[]>();
    for (const lx of Object.values(C.lang.he.lex))
      if (polyRootOf(lx)) {
        const k = rootLetters('he', polyRootOf(lx)).join('');
        if (!heBy.has(k)) heBy.set(k, []);
        heBy.get(k)?.push(lx);
      }
    for (const lx of Object.values(C.lang.ar.lex)) {
      const ra = polyRootOf(lx);
      if (!ra) continue;
      let keys = [''];
      for (const ch of rootLetters('ar', ra)) {
        const opts = AR_HE[ch] || '';
        keys = keys.flatMap(k => codePoints(opts).map(o => k + o));
        if (!keys.length) break;
      }
      for (const k of uniqStr(keys))
        for (const h of heBy.get(k) || [])
          if (rootsCorrespond(ra, polyRootOf(h)) && sharedSenses(lx, h).length)
            add('cognate', { lang: 'ar', lex: lx.id }, { lang: 'he', lex: h.id }, 'root', '', { roots: [ra, polyRootOf(h) as string] });
    }
  }
  // 2 · texts: etymologies (cognates, loans, the sources of loans), and the sentences that say “false friend”
  for (const code of C.languages)
    for (const lx of Object.values(langOf(C, code).lex)) {
      const p0 = lx.profile;
      if (!p0) continue;
      const m0 = p0.$m as MasterTexts | undefined;
      const p: ProfileTexts = m0
        ? { etymology: { text: m0.etymology }, pitfalls: m0.pitfalls, subtleties: m0.subtleties, notes: m0.notes || p0.notes }
        : p0; // D19: always the master's texts (a facade keeps them in $m)
      // D19: the comparisons live in profile.notes ({for, rel, text}): a note for a language is read like an etymology (it names its own
      // language and the course languages only); the note's place is kept, so a facade can show its own translation of it
      const noteTexts: [unknown, string, string, number][] = (Array.isArray(p.notes) ? (p.notes as NoteEntry[]) : [])
        .map((n, i) => [n, i] as const)
        .filter(([n]) => n && typeof n.text === 'string' && typeof n.for === 'string' && !n.for.includes(':'))
        .map(([n, i]) => [(n as { text: string }).text, 'note', (n as { for: string }).for, i]);
      const texts: [unknown, string, string?, number?][] = [
        [p.etymology?.text || '', 'etymology'],
        ...(p.pitfalls || []).map((t): [unknown, string] => [t, 'pitfall']),
        ...(p.subtleties || []).map((t): [unknown, string] => [t, 'pitfall']),
        ...noteTexts,
      ];
      for (const [text, src, nFor, nAt] of texts) {
        if (!text || (src === 'pitfall' && !/false friend/i.test(textOf(text)))) continue;
        for (const m of mentionsIn(C, text, code)) {
          if (['own', 'other', 'calque'].includes(m.kind) || (src === 'pitfall' && m.kind !== 'falseFriend')) continue;
          if (src === 'note' && m.code !== nFor && !C.lang[m.code]) continue; // a note speaks of its own language (and the course languages)
          const XM = C.lang[m.code];
          if (XM) {
            // a word of another course language
            const ids = resolveWord(C, m.code, m.word);
            if (!ids.length) continue;
            const best = ids.find(id => sharedSenses(lx, XM.lex[id]).length) || ids[0] || '',
              same = sharedSenses(lx, XM.lex[best]).length > 0;
            if (m.kind === 'falseFriend') {
              if (!same) add('falseFriend', { lang: code, lex: lx.id }, { lang: m.code, lex: best }, 'pitfall', m.note);
              continue;
            }
            if (!m.named && !same) continue; // a bare word in that script: only when it means the same (it may be a word of another language written alike)
            if (m.kind === 'compare' && !(same && familyOf(C, code) && familyOf(C, code) === familyOf(C, m.code))) continue; // “compare”: a relation only between words of one family with the same meaning
            add(m.kind === 'loan' ? 'loan' : 'cognate', { lang: code, lex: lx.id }, { lang: m.code, lex: best }, 'etymology', m.note);
          } else if (m.named && m.kind !== 'mention') {
            // a language outside the course (the learner may speak it)
            knownL.push({
              lang: code,
              lex: lx.id,
              code: m.code,
              word: m.word,
              kind: m.kind,
              note: m.note,
              ...(src === 'note' ? { noteAt: nAt as number } : {}),
            });
            if (m.kind === 'loan' && src === 'etymology') {
              const k = m.code + '|' + polyFold('', m.word);
              if (!bySource.has(k)) bySource.set(k, []);
              bySource.get(k)?.push({ lang: code, lex: lx.id, word: m.word });
            }
          }
        }
      }
    }
  // 3 · the same source: two course words borrowed from the same word of a third language, with a meaning in common
  const NI = nameIndex(C),
    nameOf = (cd: string): string => Object.keys(NI.names).find(n => NI.names[n] === cd) || cd;
  for (const [k, ws] of bySource)
    for (let i = 0; i < ws.length; i++)
      for (let j = i + 1; j < ws.length; j++) {
        const a = ws[i] as WordRef & { word: string },
          b = ws[j] as WordRef & { word: string };
        if (a.lang === b.lang) continue;
        if (sharedSenses(lexOf(a), lexOf(b)).length)
          add('loan', a, b, 'source', lcX('lc.expl.bridgeSource', { lang: nameOf(k.split('|')[0] as string), word: a.word }));
      }
  const list = [...pairs.values()];
  if (C.explainLang !== C.masterLang) {
    // D19: a sentence of the master is not shown through a facade — a note is, in the facade's own translation
    const noteOf = (x: KnownLink): string => {
      const p = x.noteAt != null ? C.lang[x.lang]?.lex[x.lex]?.profile : null,
        n = (p?.notes as NoteEntry[] | undefined)?.[x.noteAt as number],
        m = ((p?.$m as MasterTexts | undefined)?.notes as NoteEntry[] | undefined)?.[x.noteAt as number];
      return n && m && typeof n.text === 'string' && n.text !== m.text ? n.text : '';
    };
    for (const b of list) if (!(b.via.length === 1 && b.via[0] === 'source')) b.note = '';
    for (const x of knownL) x.note = noteOf(x);
  }
  for (const b of list) if (!b.note && b.roots) b.note = lcX('lc.expl.bridgeRoots', { a: b.roots[0], b: b.roots[1] });
  const byWord = new Map<string, Bridge[]>();
  for (const b of list)
    for (const w of [b.a, b.b]) {
      const k = w.lang + '|' + w.lex;
      if (!byWord.has(k)) byWord.set(k, []);
      byWord.get(k)?.push(b);
    }
  return (C._bridges = { stamp, list, known: knownL, byWord });
}
/** The bridges of one word: [{…bridge, other: {lang, lex}}], false friends first. */
export function bridgesOf(C: Course, code: string, lexId: string): (Bridge & { other: WordRef })[] {
  const B = bridges(C),
    RANK: Readonly<Record<Bridge['kind'], number>> = { falseFriend: 0, loan: 1, cognate: 2 };
  return (B.byWord.get(code + '|' + lexId) || [])
    .map(b => ({ ...b, other: b.a.lang === code && b.a.lex === lexId ? b.b : b.a }))
    .sort((x, y) => RANK[x.kind] - RANK[y.kind]);
}
const knowCodes = (knows: readonly KnownLang[] | null | undefined): string[] =>
  (knows || []).map(k => (typeof k === 'string' ? k : k.code)).filter((c): c is string => !!c);
/** Links of one word to the learner's own languages (from its etymology): [{code, word, kind, note}] — all of them when knows is not given. */
export function knownLinks(C: Course, code: string, lexId: string, knows?: readonly KnownLang[] | null): KnownLink[] {
  const ks = knows ? new Set(knowCodes(knows)) : null;
  return bridges(C).known.filter(x => x.lang === code && x.lex === lexId && (!ks || ks.has(x.code)));
}

/* ---------- comparison statements of a function across the languages ---------- */
interface CompareRow {
  lang: string;
  status: unknown;
  first: string;
  summary: string;
  typology: { feature: string; value: string }[];
}
interface CompareValue {
  value: string;
  title: string;
  from: 'tag' | 'profile';
}
export interface CompareFn {
  fn: string;
  title: string;
  langs: string[];
  rows: CompareRow[];
  features: { feature: string; title: unknown; values: Record<string, CompareValue | null> }[];
  seeAlso: { from: string; lang: string; fn: string; note: string }[];
}
/** One function across the languages: {fn, title, langs, rows: [{lang, status, first, typology}], features: [{feature, title, values: {lang: {value, title, from}}}], seeAlso: [{from, lang, fn, note}]} */
export function compareFn(C: Course, fid: string, langs0?: readonly string[] | null): CompareFn {
  const W = C.data.world,
    feat = Object.fromEntries((W?.features || []).map(f => [f.id, f])),
    prof = Object.fromEntries((W?.languages || []).map(l => [l.code, l]));
  const langs = (langs0 || C.languages).filter(c => C.lang[c]?.grammar[fid]);
  const gOf = (c: string): NonNullable<CourseLang['grammar'][string]> =>
    langOf(C, c).grammar[fid] as NonNullable<CourseLang['grammar'][string]>;
  const rows: CompareRow[] = langs.map(c => {
    const g = gOf(c);
    return {
      lang: c,
      status: g.status,
      first: (textOf(g.summary || '').match(/^.*?[.!?](\s|$)/) || [g.summary || ''])[0].trim(),
      summary: g.summary || '',
      typology: Array.isArray(g.typology) ? (g.typology as { feature: string; value: string }[]) : [],
    };
  });
  const ids = uniqStr(rows.flatMap(r => r.typology.map(t => t.feature))).filter(f => feat[f]);
  const features = ids.map(f => {
    const F = feat[f] as NonNullable<(typeof feat)[string]>;
    const values: Record<string, CompareValue | null> = {};
    for (const r of rows) {
      const tag = r.typology.find(t => t.feature === f),
        v = tag ? tag.value : prof[r.lang]?.values[f];
      const vt = ((F.values as WorldFeature['values'] | undefined) || []).find(x => x.id === v);
      values[r.lang] = v && v !== 'unknown' ? { value: v, title: vt?.title || v, from: tag ? 'tag' : 'profile' } : null;
    }
    return { feature: f, title: F.title, values };
  });
  const seeAlso = rows.flatMap(r =>
    ((gOf(r.lang).seeAlso || []) as { lang: string; fn?: string; note?: string }[])
      .filter(x => langs.includes(x.lang) && x.lang !== r.lang)
      .map(x => ({ from: r.lang, lang: x.lang, fn: x.fn || fid, note: x.note || '' })),
  );
  return { fn: fid, title: (C.functions[fid]?.title as string) || fid, langs, rows, features, seeAlso };
}
export interface PolyOptions {
  langs?: readonly string[] | null | undefined;
  k?: Readonly<Record<string, Known>> | null | undefined;
  rng?: Rng | undefined;
  max?: number | undefined;
  fn?: string | undefined;
  fns?: readonly string[] | null | undefined;
  from?: string | undefined;
  to?: string | readonly string[] | undefined;
  pivot?: string | undefined;
  knows?: readonly KnownLang[] | null | undefined;
  focus?: string | undefined;
  sources?: readonly { id: string }[] | null | undefined;
  frame?: string | undefined;
}
interface Statement {
  text: string;
  holds: string[];
  differs: boolean;
  feature: string;
}
/** compare_rule (§6.6): statements × languages from the typological values and the status of the realizations; and “whose page says this?” */
export function compareItems(
  C: Course,
  L: Learner,
  { langs: langs0, fns: fns0, rng = Math.random, max = 4 }: PolyOptions = {},
): ExerciseItem[] {
  const langs = polyLangs(C, L, langs0);
  if (langs.length < 2) return [];
  const order: Record<string, number> = {};
  C.order.forEach((nid, i) => {
    const f = C.nodes[nid]?.functions || [];
    for (const x of Array.isArray(f) ? f : Object.values(f).flat()) if (!(x in order)) order[x] = i;
  });
  const fns =
    fns0 ||
    Object.keys(C.functions)
      .filter(f => f !== 'fn.overview')
      .sort((a, b) => (order[a] ?? 1e9) - (order[b] ?? 1e9));
  const names = C.languages
    .flatMap(c => [langOf(C, c).language.name, (langOf(C, c).language.name || '').split(' (')[0], langOf(C, c).language.nativeName])
    .filter(Boolean)
    .concat(['Mandarin', 'MSA']) as string[];
  const mask = (s: string): string => {
    let t = s;
    for (const n of names) t = t.split(n).join('…');
    for (const re of Object.values(SCRIPT_RUN)) t = t.replace(new RegExp(re.source, 'g'), '…');
    return t.replace(/(…\s*){2,}/g, '… ');
  };
  const out: ExerciseItem[] = [];
  for (const fid of fns) {
    const cf = compareFn(C, fid, langs);
    if (cf.langs.length < 2) continue;
    const st: Statement[] = [];
    for (const f of cf.features) {
      if (cf.langs.some(c => !f.values[c])) continue; // every value known, or the statement is not asked
      const by: Record<string, string[]> = {};
      for (const c of cf.langs) {
        const v = (f.values[c] as CompareValue).value;
        (by[v] = by[v] || []).push(c);
      }
      const groups = Object.entries(by);
      for (const [, hs] of groups)
        st.push({
          text: lcX('lc.expl.compareStatement', { feature: f.title as string, value: (f.values[hs[0] as string] as CompareValue).title }),
          holds: hs,
          differs: groups.length > 1,
          feature: f.feature,
        });
    }
    const sts: Record<string, string[]> = {};
    for (const r of cf.rows) (sts[String(r.status)] = sts[String(r.status)] || []).push(r.lang);
    if (Object.keys(sts).length > 1)
      for (const [s, hs] of Object.entries(sts))
        st.push({ text: lcX('lc.expl.statusStatement', { status: s }), holds: hs, differs: true, feature: 'status' });
    const diff = shuffled(
        st.filter(s => s.differs),
        rng,
      ),
      samek = shuffled(
        st.filter(s => !s.differs),
        rng,
      );
    const pick = [...diff.slice(0, 4)];
    if (pick.length < 4 && samek.length) pick.push(samek[0] as Statement);
    if (pick.length >= 2 && pick.some(s => s.holds.length < cf.langs.length))
      out.push({
        type: 'compare_rule',
        kind: 'compare',
        fn: fid,
        lang: cf.langs[0],
        langs: cf.langs,
        title: cf.title,
        multi: true,
        statements: shuffled(pick, rng).map(({ text, holds }) => ({ text, holds })),
        why: lcX('lc.expl.compareWhy', {
          title: cf.title,
          rows: cf.langs.map(c => lcX('lc.expl.compareWhyRow', { lang: c, rule: cf.rows.find(r => r.lang === c)?.first })).join(' · '), // i18n-ignore (' · ' joins the rows)
        }),
      });
    const firsts = cf.rows.filter(r => r.first);
    if (firsts.length >= 2)
      out.push({
        type: 'compare_rule',
        kind: 'whose',
        fn: fid,
        lang: cf.langs[0],
        langs: cf.langs,
        title: cf.title,
        multi: false,
        statements: shuffled(
          firsts.map(r => ({ text: mask(r.first), holds: [r.lang] })),
          rng,
        ),
        why: cf.title,
      });
    if (out.length >= max * 2) break;
  }
  const a = out.filter(x => x.kind === 'compare'),
    b = out.filter(x => x.kind === 'whose'),
    mix: ExerciseItem[] = [];
  while ((a.length || b.length) && mix.length < max) {
    const x = a.shift();
    if (x) mix.push(x);
    if (b.length && mix.length < max) mix.push(b.shift() as ExerciseItem);
  }
  return mix;
}

/* ---------- the polyglot items (§6.6): every answer from the stored data ---------- */
/** The romanization a learner reads a word in (transliteration, pinyin), or the word itself in Latin script; null when there is none. */
export function romanOf(C: Course, code: string, lx: Lexeme): string | null {
  if (lx.translit) return lx.translit;
  if (lx.pinyin) return lx.pinyin.replace(/\s+/g, '');
  return langOf(C, code).language.script === 'Latn' ? lx.lemma : null;
}
const usable = (lx: Lexeme): boolean => !!(lx.senses || []).length && !lx.prefix && lx.pos !== 'PROPN' && lx.pos !== 'PUNCT';
/** which_language: a known word (romanized) or a sentence (when two languages share a script) → which course language? */
function whichItems(C0: Course, L: Learner, { langs: langs0, k, rng = Math.random, max = 6 }: PolyOptions = {}): ExerciseItem[] {
  const C = C0 as PolyCourse;
  const langs = polyLangs(C, L, langs0);
  if (langs.length < 2) return [];
  const K = knownMap(C, L, langs, k),
    all = (C._romans = C._romans || {});
  for (const c of langs)
    if (!all[c]) {
      const set = (all[c] = new Set());
      for (const lx of Object.values(langOf(C, c).lex)) {
        const r = romanOf(C, c, lx);
        if (r) set.add(polyFold(c, r));
        set.add(polyFold(c, lx.lemma));
      }
    }
  const ok = (c: string, lx: Lexeme): string | null => {
    const r = romanOf(C, c, lx);
    if (!r || !usable(lx) || !kOf(K, c).R.has(lx.id) || codePoints(polyFold(c, r)).length < 2) return null;
    const f = polyFold(c, r);
    return langs.some(o => o !== c && all[o]?.has(f)) ? null : r;
  };
  const glossOf = (lx: Lexeme): string => C.concepts[(lx.senses || [])[0] as string]?.gloss || '';
  const item = (c: string, lx: Lexeme, r: string): ExerciseItem => ({
    type: 'which_language',
    kind: 'which',
    lang: c,
    lex: lx.id,
    prompt: r,
    roman: r !== lx.lemma,
    options: langs.slice(),
    answer: c,
    gloss: glossOf(lx),
    why: `${lx.lemma}${r !== lx.lemma ? ' (' + r + ')' : ''} — ${glossOf(lx)}`,
  });
  const out: ExerciseItem[] = [],
    used = new Set<string>();
  // confusables first: the two words of a bridge, both known, one after the other (§9.5)
  for (const b of shuffled(
    bridges(C).list.filter(b => langs.includes(b.a.lang) && langs.includes(b.b.lang)),
    rng,
  )) {
    if (out.length + 2 > max) break;
    const A = langOf(C, b.a.lang).lex[b.a.lex] as Lexeme,
      B = langOf(C, b.b.lang).lex[b.b.lex] as Lexeme,
      ra = ok(b.a.lang, A),
      rb = ok(b.b.lang, B);
    if (!ra || !rb || used.has(A.id) || used.has(B.id)) continue;
    out.push({ ...item(b.a.lang, A, ra), pair: true }, { ...item(b.b.lang, B, rb), pair: true });
    used.add(A.id);
    used.add(B.id);
  }
  // sentences, only where two of the languages share a script (otherwise the script alone answers it)
  const scripts: Record<string, string[]> = {};
  for (const c of langs) {
    const sc = String(langOf(C, c).language.script);
    (scripts[sc] = scripts[sc] || []).push(c);
  }
  for (const group of Object.values(scripts))
    if (group.length > 1)
      for (const c of group) {
        const s = shuffled(selectSentences(C, c, { known: kOf(K, c).R, maxUnknown: 'auto' }).slice(0, 20), rng)[0];
        if (s && out.length < max)
          out.push({
            type: 'which_language',
            kind: 'which',
            lang: c,
            sentence: s.id,
            prompt: s.text,
            roman: false,
            options: langs.slice(),
            answer: c,
            gloss: s.gloss,
            why: `${s.text} — ${String(s.gloss)}`,
            unknown: s.unknown,
          });
      }
  const pools = langs.map(c =>
    shuffled(
      Object.values(langOf(C, c).lex).filter(lx => !used.has(lx.id) && ok(c, lx)),
      rng,
    ).map(lx => [c, lx] as const),
  );
  let i = 0;
  while (out.length < max && pools.some(p => p.length)) {
    const p = pools[i++ % pools.length] as (readonly [string, Lexeme])[];
    const e = p.shift();
    if (e) out.push(item(e[0], e[1], ok(e[0], e[1]) as string));
  }
  return out.slice(0, max);
}
type Allowed = Record<string, Map<string, Selected>>;
const allowedOf = (C: Course, langs: readonly string[], K: KnownMap): Allowed => {
  const allowed: Allowed = {};
  for (const c of langs) allowed[c] = new Map(selectSentences(C, c, { known: kOf(K, c).R, maxUnknown: 'auto' }).map(s => [s.id, s]));
  return allowed;
};
/** parallel_translate: a sentence of one course language → build the same meaning in another with tiles. */
function parallelTranslateItems(
  C: Course,
  L: Learner,
  { langs: langs0, from, to, k, rng = Math.random, max = 6, sources, fn, frame }: PolyOptions = {},
): ExerciseItem[] {
  const langs = polyLangs(C, L, langs0);
  if (langs.length < 2) return [];
  const K = knownMap(C, L, langs, k),
    allowed = allowedOf(C, langs, K);
  const pairsL: [string, string][] = [];
  for (const a of from ? [from] : langs)
    for (const b of to ? ([] as string[]).concat(to) : langs) if (a !== b && allowed[a] && allowed[b]) pairsL.push([a, b]);
  const pools = pairsL.map(([a, b]) => {
    const A = allowed[a] as Map<string, Selected>,
      Bm = allowed[b] as Map<string, Selected>;
    const src = (sources ? sources.filter(s => A.has(s.id)).map(s => A.get(s.id) as Selected) : [...A.values()]).filter(
      s => !frame || s.frame === frame,
    );
    const items: ExerciseItem[] = [];
    for (const sA of shuffled(src, rng)) {
      const eq = equivalents(C, a, sA.id, b);
      if (!eq.length) continue;
      const ok = eq
        .map(id => Bm.get(id))
        .filter((s): s is Selected => !!s)
        .sort((x, y) => x.unknown.length - y.unknown.length);
      const sB = ok[0];
      if (!sB) continue;
      const tiles = sentenceTiles(sB);
      if (tiles.length < 2) continue;
      const wt = wrongTile(C, b, sB, rng),
        answers = uniqStr(
          eq.flatMap(id => {
            const s = langOf(C, b).sentenceById[id];
            return s ? [s.text, ...(s.alts || [])] : [];
          }),
        );
      items.push({
        type: 'parallel_translate',
        kind: 'parallel',
        lang: b,
        from: a,
        source: sA.id,
        sentence: sB.id,
        frame: sA.frame,
        gloss: sA.gloss,
        tiles: shuffled(wt ? [...tiles, wt] : tiles, rng),
        size: tiles.length,
        answers,
        punct: endPunct(sB),
        why: sB.text,
        unknown: sB.unknown,
        unknownFrom: sA.unknown,
        ...(fn && langOf(C, b).grammar[fn] ? { fn } : {}),
      });
      if (items.length >= max) break;
    }
    return items;
  });
  const out: ExerciseItem[] = [];
  let i = 0;
  while (out.length < max && pools.some(p => p.length)) {
    const p = pools[i++ % pools.length] as ExerciseItem[];
    const x = p.shift();
    if (x) out.push(x);
  }
  return out;
}
const tokConcepts = (X: CourseLang, t: Token): string[] =>
  uniqStr((t.l ? [t.l] : (t.parts || []).map(p => p.l).filter((l): l is string => !!l)).flatMap(l => X.lex[l]?.senses || []));
/** parallel_align: 2–4 realizations of one meaning; for words of the first, the words of the others with the same concept. */
function alignItems(
  C: Course,
  L: Learner,
  { langs: langs0, k, rng = Math.random, max = 4, pivot, sources, frame }: PolyOptions = {},
): ExerciseItem[] {
  const langs = polyLangs(C, L, langs0);
  if (langs.length < 2) return [];
  const K = knownMap(C, L, langs, k),
    allowed = allowedOf(C, langs, K);
  const al = (c: string): Map<string, Selected> => allowed[c] as Map<string, Selected>;
  const srcIds = sources ? new Set(sources.map(s => (pivot || '') + '|' + s.id)) : null;
  const out: ExerciseItem[] = [];
  for (const G of shuffled(parallelGroups(C), rng)) {
    if (out.length >= max) break;
    if (frame && G.frame !== frame) continue;
    const present = langs.filter(c => (G.by[c] || []).some(x => al(c).has(x.id)));
    if (present.length < 2 || (pivot && !present.includes(pivot))) continue;
    const pv = pivot || present[Math.floor(rng() * present.length)] || '';
    const sP = (G.by[pv] || [])
      .map(x => al(pv).get(x.id))
      .filter((s): s is Selected => !!s)
      .sort((a, b) => a.unknown.length - b.unknown.length)[0];
    if (!sP || (srcIds && !srcIds.has(pv + '|' + sP.id))) continue;
    const sents: Record<string, Selected> = { [pv]: sP };
    for (const c of shuffled(
      present.filter(c => c !== pv),
      rng,
    ).slice(0, 3)) {
      const id = equivalents(C, pv, sP.id, c).find(x => al(c).has(x));
      if (id) sents[c] = al(c).get(id) as Selected;
    }
    const others = Object.keys(sents).filter(c => c !== pv);
    if (!others.length) continue;
    const XP = langOf(C, pv),
      rows: { concept: string; gloss: string; pivot: number; hits: Record<string, number[]> }[] = [],
      usedTok = new Set<number>();
    const conceptsP = (sP.tokens as Token[]).map(t => (t.p || t.name ? [] : tokConcepts(XP, t)));
    for (const cid of uniqStr(conceptsP.flat())) {
      const at = conceptsP.map((cs, i) => (cs.includes(cid) ? i : -1)).filter(i => i >= 0);
      const at0 = at[0] as number;
      if (at.length !== 1 || usedTok.has(at0)) continue;
      const hits: Record<string, number[]> = {};
      for (const c of others) {
        const X = langOf(C, c),
          hs = ((sents[c] as Selected).tokens as Token[])
            .map((t, i) => (!t.p && !t.name && tokConcepts(X, t).includes(cid) ? i : -1))
            .filter(i => i >= 0);
        if (hs.length) hits[c] = hs;
      }
      if (!Object.keys(hits).length) continue;
      usedTok.add(at0);
      rows.push({ concept: cid, gloss: C.concepts[cid]?.gloss || cid, pivot: at0, hits });
      if (rows.length >= 5) break;
    }
    if (rows.length < 2) continue;
    out.push({
      type: 'parallel_align',
      kind: 'align',
      lang: pv,
      langs: [pv, ...others],
      sentences: Object.fromEntries(Object.entries(sents).map(([c, s]) => [c, s.id])),
      rows,
      gloss: sP.gloss,
      frame: G.frame,
      unknown: Object.fromEntries(Object.entries(sents).map(([c, s]) => [c, s.unknown])),
      why: Object.entries(sents)
        .map(([, s]) => s.text)
        .join(' · '),
    });
  }
  return out;
}
/** cognate_bridge: related words across the course languages, the links to the learner's languages, the false friend among related pairs. */
function bridgeItems(
  C: Course,
  L: Learner,
  { langs: langs0, k, rng = Math.random, max = 6, knows, focus }: PolyOptions = {},
): ExerciseItem[] {
  const langs = polyLangs(C, L, langs0);
  if (!langs.length) return [];
  const K = knownMap(C, L, langs, k),
    B = bridges(C),
    isKnown = (w: WordRef): boolean => !!K[w.lang]?.R.has(w.lex);
  const lexOf = (w: WordRef): Lexeme => langOf(C, w.lang).lex[w.lex] as Lexeme;
  const mine = B.list.filter(
    b =>
      langs.includes(b.a.lang) &&
      langs.includes(b.b.lang) &&
      isKnown(b.a) &&
      isKnown(b.b) &&
      (!focus || b.a.lang === focus || b.b.lang === focus),
  );
  const linked = (w: WordRef, x: WordRef): boolean =>
    (B.byWord.get(w.lang + '|' + w.lex) || []).some(
      b => (b.a.lang === x.lang && b.a.lex === x.lex) || (b.b.lang === x.lang && b.b.lex === x.lex),
    );
  const cand: Record<string, Lexeme[]> = {};
  for (const c of langs) cand[c] = Object.values(langOf(C, c).lex).filter(x => kOf(K, c).R.has(x.id) && usable(x));
  const distract = (lang: string, answer: string, prompt: WordRef, n: number): string[] => {
    const P = lexOf(prompt),
      A = langOf(C, lang).lex[answer] as Lexeme;
    return shuffled(
      shuffled(cand[lang] as Lexeme[], rng)
        .slice(0, 60)
        .filter(
          x =>
            x.id !== answer &&
            x.lemma !== A.lemma &&
            !sharedSenses(x, P).length &&
            !linked(prompt, { lang, lex: x.id }) &&
            !(
              polyRootOf(x) &&
              polyRootOf(P) &&
              (lang === 'ar'
                ? rootsCorrespond(polyRootOf(x), polyRootOf(P))
                : lang === 'he'
                  ? rootsCorrespond(polyRootOf(P), polyRootOf(x))
                  : false)
            ),
        ),
      rng,
    )
      .sort((x, y) => (x.pos === A.pos ? 0 : 1) - (y.pos === A.pos ? 0 : 1))
      .slice(0, n)
      .map(x => x.id);
  };
  const bridgeQ: ExerciseItem[] = [],
    ffQ: ExerciseItem[] = [],
    knownQ: ExerciseItem[] = [];
  for (const b of shuffled(
    mine.filter(b => b.kind !== 'falseFriend'),
    rng,
  )) {
    if (bridgeQ.length >= max) break;
    const [p, a] = rng() < 0.5 ? [b.a, b.b] : [b.b, b.a];
    if (focus && a.lang !== focus && p.lang !== focus) continue;
    const wrong = distract(a.lang, a.lex, p, 3);
    if (wrong.length < 2) continue;
    bridgeQ.push({
      type: 'cognate_bridge',
      kind: 'bridge',
      lang: a.lang,
      from: p.lang,
      lex: p.lex,
      prompt: lexOf(p).lemma,
      options: shuffled([a.lex, ...wrong], rng),
      answer: a.lex,
      bridge: b.kind,
      via: b.via,
      why: b.note,
    });
  }
  for (const f of shuffled(
    mine.filter(b => b.kind === 'falseFriend'),
    rng,
  )) {
    if (ffQ.length >= max) break;
    const same = shuffled(
      B.list.filter(
        b =>
          b.kind !== 'falseFriend' &&
          b.same &&
          isKnown(b.a) &&
          isKnown(b.b) &&
          [b.a.lang, b.b.lang].sort().join() === [f.a.lang, f.b.lang].sort().join(),
      ),
      rng,
    ).slice(0, 3);
    if (!same.length) continue;
    const pairsQ = shuffled([f, ...same], rng);
    ffQ.push({
      type: 'cognate_bridge',
      kind: 'false_friend',
      lang: f.a.lang,
      pairs: pairsQ.map(b => ({ a: b.a, b: b.b })),
      answer: pairsQ.indexOf(f),
      why: f.note,
    });
  }
  const ks = new Set(knowCodes(knows || nativeKnows(nativeOf(C, null, L.settings.knows)))); // D19: links to the learner's native language only
  for (const x of shuffled(
    B.known.filter(
      x => ks.has(x.code) && langs.includes(x.lang) && ['loan', 'cognate', 'falseFriend'].includes(x.kind) && kOf(K, x.lang).R.has(x.lex),
    ),
    rng,
  )) {
    if (knownQ.length >= max) break;
    if (focus && x.lang !== focus) continue;
    const others = new Set(
      B.known.filter(y => y.code === x.code && polyFold('', y.word) === polyFold('', x.word) && y.lang === x.lang).map(y => y.lex),
    );
    const wrong = distract(x.lang, x.lex, { lang: x.lang, lex: x.lex }, 5)
      .filter(id => !others.has(id))
      .slice(0, 3);
    if (wrong.length < 2) continue;
    knownQ.push({
      type: 'cognate_bridge',
      kind: 'known',
      lang: x.lang,
      other: { code: x.code, word: x.word },
      options: shuffled([x.lex, ...wrong], rng),
      answer: x.lex,
      bridge: x.kind,
      why: x.note,
    });
  }
  const out: ExerciseItem[] = [];
  const qs = [ffQ, bridgeQ, knownQ];
  let i = 0;
  while (out.length < max && qs.some(q => q.length)) {
    const x = (qs[i++ % qs.length] as ExerciseItem[]).shift();
    if (x) out.push(x);
  }
  return out;
}
/** Polyglot items of one type for the learner (§6.6). opts: {langs, k: {lang: known()}, rng, max, fn, from, to, pivot, knows}. */
export function polyItems(C: Course, L: Learner, type: string, opts: PolyOptions = {}): ExerciseItem[] {
  if (type === 'which_language') return whichItems(C, L, opts);
  if (type === 'parallel_translate') return parallelTranslateItems(C, L, opts);
  if (type === 'parallel_align') return alignItems(C, L, opts);
  if (type === 'cognate_bridge') return bridgeItems(C, L, opts);
  if (type === 'compare_rule') return compareItems(C, L, { ...opts, fns: opts.fn ? [opts.fn] : opts.fns });
  return [];
}
export const POLY_TYPES = ['which_language', 'parallel_translate', 'parallel_align', 'cognate_bridge', 'compare_rule'];

// as generators of a realization (§6.7): the function's sentences / the function itself, this language and the other active ones
const genLangs = (ctx: GenContext): string[] =>
  uniqStr([ctx.code, ...((ctx.gen.to || ctx.gen.langs || ctx.L.settings.languages || ctx.C.languages) as Iterable<string>)]).filter(
    c => ctx.C.lang[c],
  );
const genK = (ctx: GenContext): Record<string, Known> => ({ [ctx.code]: ctx.k });
registerGenerators({
  parallel_translate: ctx =>
    parallelTranslateItems(ctx.C, ctx.L, {
      langs: genLangs(ctx),
      from: ctx.code,
      k: genK(ctx),
      rng: ctx.rng,
      max: ctx.max,
      sources: ctx.bank(),
      fn: ctx.fid,
    }),
  parallel_align: ctx =>
    alignItems(ctx.C, ctx.L, { langs: genLangs(ctx), pivot: ctx.code, k: genK(ctx), rng: ctx.rng, max: ctx.max, sources: ctx.bank() }).map(
      it => ({
        ...it,
        fn: ctx.fid,
      }),
    ),
  which_language: ctx => whichItems(ctx.C, ctx.L, { langs: genLangs(ctx), k: genK(ctx), rng: ctx.rng, max: ctx.max }),
  cognate_bridge: ctx => bridgeItems(ctx.C, ctx.L, { langs: genLangs(ctx), k: genK(ctx), rng: ctx.rng, max: ctx.max, focus: ctx.code }),
  compare_rule: ctx => compareItems(ctx.C, ctx.L, { langs: genLangs(ctx), fns: [ctx.fid], rng: ctx.rng, max: ctx.max }),
});

/** The daily session (§7.5, §9.5): bridged words that are due together come one after the other; with ≥ 2 languages one polyglot item
 *  (in every session of 5 minutes or more, however full it is). → seconds used */
export function polyPlan(
  C: Course,
  L: Learner,
  steps: SessionPlanStep[],
  langs: string[],
  K: Record<string, Known>,
  day: number | undefined,
  total: number,
): number {
  const rv = steps.find(s => s.kind === 'review');
  if (rv && langs.length > 1) {
    const B = bridges(C),
      items = rv.items as WordRef[],
      placed = new Set<number>(),
      out: WordRef[] = [],
      key = (x: WordRef): string => x.lang + '|' + x.lex;
    for (let i = 0; i < items.length; i++) {
      if (placed.has(i)) continue;
      const it = items[i] as WordRef;
      placed.add(i);
      out.push(it);
      const partners = new Set((B.byWord.get(key(it)) || []).flatMap(b => [key(b.a), key(b.b)]));
      for (let j = i + 1; j < items.length; j++) {
        const jt = items[j] as WordRef;
        if (!placed.has(j) && partners.has(key(jt)) && key(jt) !== key(it)) {
          placed.add(j);
          out.push({ ...jt, pair: true } as WordRef);
        }
      }
    }
    rv.items = out;
  }
  if (langs.length < 2 || total < 300) return 0;
  const d = Number(day),
    rng = seeded(d * 7919 + 17),
    first = d % 2 ? 'parallel_align' : 'which_language';
  for (const type of [first, first === 'which_language' ? 'parallel_align' : 'which_language']) {
    const items = polyItems(C, L, type, { langs, k: K, rng, max: 1 });
    if (items.length) {
      steps.push({ kind: 'poly', type, items });
      return SECONDS.extra;
    }
  }
  return 0;
}
registerSessionStep(polyPlan);
