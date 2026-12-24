/**
 * P4 — scripts and input (engine/langcore.js §P4, lines ~1421–1909; docs/LANGUAGES.md §4.9, §5.5, §6.1, §8): letters, characters,
 * positional forms, vowel marks, tones, typed answers, tracing, parallel lanes. The section is ported here piece by piece; the core
 * already needs the script module of a language (the word's parameters read a character's reading from it) and the Chinese
 * tokenizer helpers (§13.1).
 */
import { textOf } from '../../../kernel/text.ts';
import {
  codePoints,
  hasMarks,
  isHan,
  nfc,
  pinyinNumbersToMarks,
  pinyinSplit,
  pinyinSyllableErrors,
  pinyinTone,
  shuffled,
  stripMarks,
  uniqStr,
} from './lang-basics.ts';
import { registerGenerators, type ExerciseItem } from './lang-exercises.ts';
import { answerTrack, ensureLang, itemState, known, progressHook, rank, trackKnown, trackMastered, type Grade } from './lang-learner.ts';
import { tokenize } from './lang-sentences.ts';
import { lcU, lcX } from './lang-text.ts';
import { FINALS, marksOf, TONE_MARKS } from './langlib.ts';
import type { Course, CourseLang, FormMatch, Item, Known, KnownIds, Learner, Loose, Rng } from './lang-types.ts';

/** An entry of a script module: a letter, a mark or a character, with its key, type and group. */
export interface ScriptItem extends Loose {
  key: string;
  type: 'letter' | 'mark' | 'char';
  group?: string;
  groupIndex?: number;
  ch?: string;
  name?: string;
  /** a letter's positional forms (ar: isolated, initial, medial, final; he: regular, final), ZWJ-joined */
  forms?: Record<string, string>;
  joins?: string;
  finalOf?: string;
  translit?: string;
  sound?: string;
  /** a character's readings, meaning, IDS description, radical, etymology and stroke medians */
  readings?: string[];
  wordReadings?: string[];
  meaning?: string;
  ids?: string;
  radical?: string;
  etymology?: { hint?: string; semantic?: string; phonetic?: string; [k: string]: unknown };
  medians?: number[][][];
}
export interface ScriptGroup {
  id: string;
  title: unknown;
  items: string[];
}
export type ScriptModule =
  | {
      kind: 'letters';
      lang: string;
      dir: string;
      items: Record<string, ScriptItem>;
      byChar: Record<string, string>;
      groups: ScriptGroup[];
      order: string[];
      marks: string[];
      markInfo: Record<string, Loose>;
      baseMarks: Set<string>;
      look: Record<string, string[]>;
      keyboard: unknown;
      raw: Loose;
    }
  | {
      kind: 'chars';
      lang: string;
      dir: string;
      items: Record<string, ScriptItem>;
      groups: ScriptGroup[];
      order: string[];
      words: Record<string, string[]>;
      raw: Loose;
    };

interface LetterFile extends Loose {
  letters: (Loose & { ch: string; forms?: Record<string, string> })[];
  marks?: (Loose & { ch: string })[];
  groups?: { id: string; title?: unknown; items?: string[] }[];
  lookalikes?: string[][];
  baseMarks?: string[];
  dir?: string;
  keyboard?: unknown;
}

/** The script module of a language, indexed once: ar/he letters + marks (lang/<L>/script.json), zh characters (lang/zh/chars.json). */
export function scriptModule(C: Course, code: string): ScriptModule | null {
  const X = C.lang[code];
  if (!X) return null;
  if (X._script !== undefined) return X._script as ScriptModule | null;
  const src: Partial<Course['data']['langs'][string]> = C.data.langs[code] || {},
    s = src.script as LetterFile | null | undefined,
    z = src.chars as (Loose & { chars?: unknown }) | null | undefined;
  let M: ScriptModule | null = null;
  if (s && Array.isArray(s.letters)) {
    const items: Record<string, ScriptItem> = {},
      byChar: Record<string, string> = {};
    for (const x of s.letters) {
      items[x.ch] = { ...x, key: x.ch, type: 'letter' };
      for (const f of Object.values(x.forms || {})) {
        const b = f.replace(/\u200d/g, '');
        if (!byChar[b]) byChar[b] = x.ch;
      }
    }
    for (const m of s.marks || []) items[m.ch] = { ...m, key: m.ch, type: 'mark' };
    const groups: ScriptGroup[] = (s.groups || []).map(g => ({ id: g.id, title: g.title, items: (g.items || []).filter(k => items[k]) }));
    groups.forEach((g, i) => {
      g.items.forEach(k => {
        const it = items[k] as ScriptItem;
        it.group = g.id;
        it.groupIndex = i;
      });
    });
    const look: Record<string, string[]> = {};
    for (const set of s.lookalikes || []) for (const a of set) look[a] = uniqStr([...(look[a] || []), ...set.filter(b => b !== a)]);
    M = {
      kind: 'letters',
      lang: code,
      dir: s.dir || 'rtl',
      items,
      byChar,
      groups,
      order: groups.flatMap(g => g.items),
      marks: (s.marks || []).map(m => m.ch),
      markInfo: Object.fromEntries((s.marks || []).map(m => [m.ch, m])),
      baseMarks: new Set(s.baseMarks || []),
      look,
      keyboard: s.keyboard || null,
      raw: s,
    };
  } else if (z && Array.isArray(z.chars)) {
    const items: Record<string, ScriptItem> = {};
    for (const e of z.chars as (Loose & { ch: string })[]) items[e.ch] = { ...e, key: e.ch, type: 'char' };
    // characters grouped by the first node (in the course order) whose words use them: they come with the lessons
    const first: Record<string, string> = {},
      groups: ScriptGroup[] = [];
    for (const nid of C.order)
      for (const id of X.byNode[nid] || [])
        for (const ch of nfc(X.lex[id]?.lemma))
          if (items[ch] && !first[ch]) {
            first[ch] = nid;
            let g = groups[groups.length - 1];
            if (!g || g.id !== nid) groups.push((g = { id: nid, title: C.nodes[nid]?.title, items: [] }));
            g.items.push(ch);
          }
    groups.forEach((g, i) => {
      g.items.forEach(k => {
        const it = items[k] as ScriptItem;
        it.group = g.id;
        it.groupIndex = i;
      });
    });
    const words: Record<string, string[]> = {};
    for (const lx of Object.values(X.lex))
      for (const ch of new Set(nfc(lx.lemma))) if (items[ch]) (words[ch] = words[ch] || []).push(lx.id);
    M = { kind: 'chars', lang: code, dir: 'ltr', items, groups, order: groups.flatMap(g => g.items), words, raw: z };
  }
  X._script = M;
  return M;
}

/* ---------- tokenizer helpers for Chinese (§13.1): a bank sentence keeps its own words; a span the bank always splits stays split ---------- */
/** A token of a read text (tokenize): its text, punctuation (p), the words it can be (matches), prefixes (parts), unknown. */
export interface TextToken {
  t: string;
  p?: boolean | 'open';
  matches: FormMatch[];
  parts?: { t: string; matches: FormMatch[] }[];
  unknown?: boolean;
}
type ZhLang = CourseLang & {
  _byText?: Map<string, Course['lang'][string]['sentences'][number]>;
  _splits?: Map<string, { span: string; parts: string[] }[]>;
};

export function ownSegmentation(C: Course, code: string, text: string): TextToken[] | null {
  const X = C.lang[code] as ZhLang;
  if (!X._byText) {
    X._byText = new Map();
    for (const s of X.sentences) if (!X._byText.has(nfc(s.text))) X._byText.set(nfc(s.text), s);
  }
  const s = X._byText.get(nfc(text));
  if (!s) return null;
  return (s.tokens || []).map(k =>
    k.p
      ? { t: k.t, p: k.p, matches: [] }
      : k.name || !k.l
        ? { t: k.t, matches: [], unknown: true }
        : {
            t: k.t,
            matches: [...(X.forms.get(nfc(k.t)) || [])].concat(
              (X.forms.get(nfc(k.t)) || []).some(m => m.l === k.l) ? [] : [{ l: k.l, f: k.f || null }],
            ),
          },
  );
}
function maxMatch(X: CourseLang, chars: readonly string[], i: number): string | null {
  for (let n = Math.min(X.maxWord, chars.length - i); n >= 1; n--) {
    const w = chars.slice(i, i + n).join('');
    if (X.forms.has(w)) return w;
  }
  return null;
}
export function knownSplit(C: Course, code: string, chars: readonly string[], i: number, hitLen: number): string[] | null {
  const X = C.lang[code] as ZhLang;
  if (!X._splits) {
    const splits = new Map<string, { span: string; parts: string[] }[]>(),
      cand = new Map<string, Set<string>>(),
      whole = new Set<string>();
    X._splits = splits;
    for (const s of X.sentences) {
      const toks = s.tokens || [],
        flat = codePoints(nfc(s.text));
      if (toks.map(k => k.t).join('') !== nfc(s.text)) continue;
      const words: [number, number, string][] = [];
      let pos = 0;
      for (const k of toks) {
        const n = codePoints(k.t).length;
        if (!k.p) {
          words.push([pos, pos + n, k.t]);
          whole.add(nfc(k.t));
        }
        pos += n;
      }
      // where plain longest matching from a word of the bank would swallow more than that word: how the bank splits the span
      for (const [a] of words) {
        const mw = maxMatch(X, flat, a);
        if (!mw) continue;
        const end = a + codePoints(mw).length,
          inside = words.filter(([x, y]) => x >= a && y <= end);
        if (inside.length > 1 && inside[inside.length - 1]?.[1] === end) {
          const v = cand.get(mw) || new Set<string>();
          v.add(inside.map(w => w[2]).join('|'));
          cand.set(mw, v);
        }
      }
    }
    // a span is split in every text only when the bank always splits it the same way and never writes it as one word
    for (const [span, v] of cand)
      if (v.size === 1 && !whole.has(span)) {
        const f = String(codePoints(span)[0]);
        const l = splits.get(f) || [];
        splits.set(f, l);
        l.push({ span, parts: String([...v][0]).split('|') });
      }
    for (const l of splits.values()) l.sort((a, b) => codePoints(b.span).length - codePoints(a.span).length);
  }
  const list = X._splits.get(String(chars[i]));
  if (!list) return null;
  for (const { span, parts } of list) {
    const n = codePoints(span).length;
    if (n >= hitLen && chars.slice(i, i + n).join('') === span) return parts;
  }
  return null;
}

/* ---------- letters as written: clusters, positions, forms ---------- */
const isMark = (ch: string): boolean => /\p{M}/u.test(ch);
const isLetterCh = (ch: string): boolean => /\p{L}/u.test(ch);
/** A written letter with its marks: t (as written), base (the letter, he: with the shin / sin dot), marks (sorted), the module's
 *  key (letter), sep (not a letter); glyphPositions adds pos and lamAlif. */
export interface LetterCluster {
  t: string;
  base: string;
  marks: string[];
  sep?: true;
  letter?: string;
  pos?: string;
  lamAlif?: true;
}
/** A written word as letters with their marks: [{t, base, marks: [sorted], letter (the module's key), sep?}] — he: the shin / sin dot is part
 *  of the letter, a dagesh in ב כ פ makes another letter (b k p) but stays a mark to write. */
export function letterClusters(C: Course, code: string, text: unknown): LetterCluster[] {
  const M = scriptModule(C, code),
    out: LetterCluster[] = [];
  for (const ch of nfc(text)) {
    const c = out[out.length - 1];
    if (isMark(ch) && c && !c.sep) {
      c.t += ch;
      if (M?.kind === 'letters' && M.baseMarks.has(ch)) c.base += ch;
      else c.marks.push(ch);
      continue;
    }
    out.push(isLetterCh(ch) ? { t: ch, base: ch, marks: [] } : { t: ch, base: ch, marks: [], sep: true });
  }
  for (const c of out) {
    c.marks.sort();
    if (c.sep || !M || M.kind !== 'letters') continue;
    const dag = c.marks.includes('\u05bc') && M.items[c.base + '\u05bc'] ? c.base + '\u05bc' : null;
    c.letter = dag || (M.items[c.base] ? c.base : M.byChar[c.base] || c.base);
  }
  return out;
}
/** Arabic: which form every letter of a word takes (isolated, initial, medial, final); Hebrew: regular or final. Lām + alif = one sign. */
export function glyphPositions(C: Course, code: string, text: unknown): LetterCluster[] {
  const M = scriptModule(C, code),
    cl = letterClusters(C, code, text);
  const byChar = M?.kind === 'letters' ? M.byChar : undefined;
  const joins = (c: LetterCluster): string =>
    c.sep ? 'none' : M?.items[String(c.letter)]?.joins || M?.items[String(byChar?.[c.base])]?.joins || 'none';
  for (let i = 0; i < cl.length; i++) {
    const c = cl[i];
    if (!c || c.sep) continue;
    if (code === 'he') {
      const it = M?.items[String(c.letter)];
      c.pos = it?.finalOf ? 'final' : 'regular';
      continue;
    }
    const prev = cl[i - 1],
      next = cl[i + 1];
    const fromPrev = !!prev && !prev.sep && joins(prev) === 'dual' && joins(c) !== 'none';
    const toNext = !!next && !next.sep && joins(c) === 'dual' && joins(next) !== 'none';
    c.pos = fromPrev ? (toNext ? 'medial' : 'final') : toNext ? 'initial' : 'isolated';
    if (c.base === '\u0644' && next && /^[\u0627\u0623\u0625\u0622\u0671]/.test(next.base)) c.lamAlif = true;
  }
  return cl;
}
/** One letter in one position (ZWJ-joined, so any font shapes it): null when the letter has no such form. */
export const glyphForm = (C: Course, code: string, key: string, pos: string): string | null =>
  scriptModule(C, code)?.items[key]?.forms?.[pos] || null;

/* ---------- the learner's script stage (§5.5): letters / characters with two tracks each, stored in lang:<L>:script ---------- */
const scriptStore = (L: Learner, code: string): { items: Record<string, Item> } => {
  const S = ensureLang(L, code);
  return (S.script = S.script || { items: {} }) as { items: Record<string, Item> };
};
export function glyphTrackState(it: Item | null | undefined): string {
  if (!it || (it.seen == null && !it.r && !it.p)) return 'ready';
  if (!it.r && !it.p) return 'seen';
  if (!trackKnown(it.r)) return 'learning';
  if (!trackKnown(it.p)) return 'known_r';
  if (!trackMastered(it.p)) return 'known_p';
  return 'mastered';
}
function seenGlyph(L: Learner, code: string, key: string, day: number): [Item, boolean] {
  const st = scriptStore(L, code),
    it = (st.items[key] = st.items[key] || {}),
    fresh = it.seen == null;
  if (fresh) it.seen = day;
  return [it, fresh];
}
export function introduceGlyph(_C: Course, L: Learner, code: string, key: string, day: number): Item {
  const [it, fresh] = seenGlyph(L, code, key, day);
  if (fresh) progressHook()?.introduce(L, { lang: code, kind: 'glyph', key, day });
  return it;
}
export function reviewGlyph(C: Course, L: Learner, code: string, key: string, track: string, grade: Grade, day: number): Item {
  if (!scriptModule(C, code)?.items[key]) throw new Error(`unknown letter or character ${key} in ${code}`);
  if (track !== 'r' && track !== 'p') throw new Error('track must be r or p');
  const [it] = seenGlyph(L, code, key, day); // the answer's event says the letter was met
  it[track] = answerTrack(L, { lang: code, kind: 'glyph', key, day }, it, track, grade);
  return it;
}
export interface ScriptGroupState {
  id: string;
  title: unknown;
  items: string[];
  state: string;
  known: number;
}
export interface ScriptState {
  kind: 'letters' | 'chars';
  items: Record<string, string>;
  groups: ScriptGroupState[];
  stage: number;
  stages: number;
  open: string[];
  complete: boolean;
  known: number;
  total: number;
  introduced: number;
}
const glyphItems = (L: Learner, code: string): Record<string, Item> =>
  (L.langs[code]?.script?.items as Record<string, Item> | undefined) || {};
/** The state of every letter (ar, he) or character (zh) and the stage: {kind, items: {key: state}, groups: [{id, title, items, state, known}],
 *  stage (groups fully known), stages, open (the groups to learn now), complete, known, total}. zh: a character is as known as the best
 *  word that contains it, or its own drills. */
export function scriptState(C: Course, L: Learner, code: string, k?: Known | null): ScriptState | null {
  const M = scriptModule(C, code);
  if (!M) return null;
  const store = glyphItems(L, code),
    items: Record<string, string> = {};
  let kk = k;
  for (const key of M.order) {
    let st = glyphTrackState(store[key]);
    if (M.kind === 'chars') {
      kk = kk || known(C, L, code);
      for (const id of M.words[key] || []) if (rank(kk.state[id]) > rank(st)) st = String(kk.state[id]);
      if (st === 'locked') st = 'ready';
    }
    items[key] = st;
  }
  const groups = M.groups.map(g => {
    const sts = g.items.map(x => items[x]),
      all = (s: string): boolean => sts.every(x => rank(x) >= rank(s));
    return {
      id: g.id,
      title: g.title,
      items: g.items,
      state: all('known_r') ? 'known' : all('learning') ? 'practised' : sts.some(x => rank(x) >= rank('seen')) ? 'learning' : 'new',
      known: sts.filter(x => rank(x) >= rank('known_r')).length,
    };
  });
  let stage = 0;
  while (stage < groups.length && groups[stage]?.state === 'known') stage++;
  // the groups to learn now: every group up to the first one that is not practised yet (the stage advances as letters become known)
  const open: string[] = [];
  for (const g of groups) {
    open.push(g.id);
    if (g.state !== 'known' && g.state !== 'practised') break;
  }
  const total = M.order.length,
    kn = M.order.filter(x => rank(items[x]) >= rank('known_r')).length;
  return {
    kind: M.kind,
    items,
    groups,
    stage,
    stages: groups.length,
    open,
    complete: total > 0 && kn === total,
    known: kn,
    total,
    introduced: M.order.filter(x => rank(items[x]) >= rank('seen')).length,
  };
}
/** Until the letter stage is complete, words show their transliteration (§5.5). */
export const needsTranslit = (C: Course, L: Learner, code: string): boolean => {
  const M = scriptModule(C, code);
  return !!M && M.kind === 'letters' && !scriptState(C, L, code)?.complete;
};

/* ---------- vowel marks: full · fading by word state · none (§8) ---------- */
const LIGHT_KEEP: Readonly<Record<string, ReadonlySet<string>>> = { ar: new Set(['\u0651']), he: new Set(['\u05c1', '\u05c2', '\u05bc']) }; // light: ar keeps šadda; he keeps the shin / sin dot and the dagesh
export type MarkLevel = 'full' | 'light' | 'none';
/** The marks to show on a word: 'full' | 'light' | 'none'. pref: full | fading | none; fading = full while the word is new, light once
 *  it is known for reading, none once it is known for writing. */
export function markLevel(
  C: Course,
  L: Learner,
  code: string,
  lexId: string | null | undefined,
  pref: string | null | undefined,
): MarkLevel {
  if (!C.lang[code]?.language.vowelMarks) return 'full';
  if (pref === 'none') return 'none';
  if (pref !== 'fading' || !lexId || !C.lang[code].lex[lexId]) return 'full';
  const st = itemState(C, L, code, lexId, {});
  return rank(st) >= rank('known_p') ? 'none' : rank(st) >= rank('known_r') ? 'light' : 'full';
}
export function fadeMarks(code: string, text: unknown, level: string): unknown {
  if (level === 'none') return stripMarks(code, text);
  if (level !== 'light') return text;
  const t = marksOf(code),
    keep = LIGHT_KEEP[code] || new Set<string>();
  let out = '';
  for (const ch of nfc(text)) if (!t.has(ch.codePointAt(0) ?? 0) || keep.has(ch)) out += ch;
  return out;
}
/** The mark level of a written text (a word or a phrase without its lexeme): the weakest level of the words it is read as. */
export function textMarkLevel(C: Course, L: Learner, code: string, text: string, pref: string | null | undefined): MarkLevel {
  if (!C.lang[code]?.language.vowelMarks || pref !== 'fading')
    return pref === 'none' && C.lang[code]?.language.vowelMarks ? 'none' : 'full';
  const ids: string[] = [];
  for (const tk of tokenize(C, code, text)) {
    if (tk.p) continue;
    const ms = tk.parts ? tk.parts.flatMap(p => p.matches) : tk.matches;
    const m0 = ms[0];
    if (!m0) return 'full';
    ids.push(m0.l);
  }
  if (!ids.length) return 'full';
  const lv = ids.map(id => markLevel(C, L, code, id, pref)),
    order = ['full', 'light', 'none'];
  return lv.reduce((a, b) => (order.indexOf(a) < order.indexOf(b) ? a : b));
}

/* ---------- Chinese tones: written and spoken (sandhi) ---------- */
/** Spoken tones of a word: 3 + 3 → 2 + 3 (two syllables of the third tone), 不 before a fourth tone → bú. Only these two sure rules
 *  (一 depends on its use; longer runs of third tones on the phrasing) — null when the word is not one of these cases. */
export function toneSandhi(chars: readonly string[], tones: readonly number[]): number[] | null {
  const t = tones.slice();
  let changed = false;
  const threes = tones.filter(x => x === 3).length;
  for (let i = 0; i < t.length - 1; i++) {
    if (chars[i] === '不' && t[i] === 4 && t[i + 1] === 4) {
      t[i] = 2;
      changed = true;
    }
    if (t[i] === 3 && t[i + 1] === 3 && threes === 2 && t.length <= 3) {
      t[i] = 2;
      changed = true;
    }
  }
  return changed ? t : null;
}
export const pinyinBase = (syl: string): string => {
  const r = pinyinTone(syl);
  return typeof r === 'string' ? syl : r[0];
};
export const withTone = (base: string, tone: number): string => pinyinNumbersToMarks(base + (tone === 5 ? '' : String(tone)));

/* ---------- pinyin input (§8): tone numbers → marks, the characters to choose ---------- */
let SYLS: Set<string> | null = null;
function pinyinSyllables(): Set<string> {
  if (SYLS) return SYLS;
  const S = new Set<string>();
  const ini = ['', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's', 'y', 'w'];
  for (const i of ini)
    for (const f of FINALS) {
      const s = i + f;
      if (!pinyinSyllableErrors(s).length) S.add(s);
    }
  // i18n-ignore-start (pinyin syllables)
  for (const s of [
    'yu',
    'yue',
    'yuan',
    'yun',
    'ju',
    'jue',
    'juan',
    'jun',
    'qu',
    'que',
    'quan',
    'qun',
    'xu',
    'xue',
    'xuan',
    'xun',
    'lü',
    'lüe',
    'nü',
    'nüe',
    'r',
  ])
    S.add(s);
  // i18n-ignore-end
  SYLS = S;
  return S;
}
export interface PinyinSyllable {
  base: string;
  tone: number | null;
}
/** "ni3hao3", "ni hao", "nǐhǎo", "lv4" → [{base, tone|null}] (null when the text is not pinyin). A digit gives the tone of the syllable
 *  before it; a tone mark the tone of its syllable; no tone = any tone. */
export function parsePinyin(raw: unknown): PinyinSyllable[] | null {
  const S = pinyinSyllables(),
    out: PinyinSyllable[] = [];
  const txt = nfc(raw || '')
    .toLowerCase()
    .replace(/u:/g, 'ü')
    .replace(/v/g, 'ü');
  for (const chunk of txt.split(/[\s']+/).filter(Boolean)) {
    for (const run of chunk.match(/[^\d]+|\d/g) || []) {
      if (/^\d$/.test(run)) {
        const last = out[out.length - 1];
        if (!last || +run > 5) return null;
        last.tone = +run === 0 ? 5 : +run;
        continue;
      }
      let letters = '';
      const toneAt: number[] = [];
      for (const ch of run) {
        const tm = Object.prototype.hasOwnProperty.call(TONE_MARKS, ch) ? TONE_MARKS[ch] : undefined;
        if (tm) {
          toneAt[letters.length] = tm[1];
          letters += tm[0];
        } else if (/[a-zü]/.test(ch)) letters += ch;
        else return null;
      }
      let best: [number, number][] = [];
      const go = (i: number, acc: [number, number][]): boolean => {
        if (i === letters.length) {
          best = acc;
          return true;
        }
        for (let n = Math.min(6, letters.length - i); n >= 1; n--)
          if (S.has(letters.slice(i, i + n)) && go(i + n, [...acc, [i, n]])) return true;
        return false;
      };
      if (!go(0, [])) return null;
      for (const [i, n] of best) {
        let tone: number | null = null;
        for (let j = i; j < i + n; j++) if (toneAt[j]) tone = toneAt[j] ?? null;
        out.push({ base: letters.slice(i, i + n), tone });
      }
    }
  }
  return out.length ? out : null;
}
/** The gloss of a word: its first concept's gloss, else its role. */
export const glossOf = (C: Course, code: string, id: string): string => {
  const x = C.lang[code]?.lex[id],
    c = (x?.senses || [])[0];
  return c ? C.concepts[c]?.gloss || c : x?.role || '';
};
export interface PinyinCandidate {
  text: string;
  pinyin: string | undefined;
  lex?: string;
  gloss: string;
  known: boolean;
  char?: true;
}
/** What the learner typed in pinyin → {marks: 'nǐ hǎo', candidates: [{text, pinyin, lex?, gloss}]} — the course's words and characters
 *  whose reading fits (a tone that is not typed fits any tone). */
export function pinyinCandidates(
  C: Course,
  code: string,
  raw: unknown,
  opts: { known?: ReadonlySet<string>; max?: number } = {},
): { marks: string; candidates: PinyinCandidate[] } {
  const X = C.lang[code] as CourseLang,
    syl = parsePinyin(raw);
  if (!syl) return { marks: '', candidates: [] };
  const marks = syl.map(s => (s.tone ? withTone(s.base, s.tone) : s.base)).join(' ');
  const fits = (py: string): boolean => {
    const ps = pinyinSplit(py);
    if (ps.length !== syl.length) return false;
    return ps.every((p, i) => {
      const r = pinyinTone(p),
        sy = syl[i];
      return !!sy && typeof r !== 'string' && r[0] === sy.base && (sy.tone == null || r[1] === sy.tone || (sy.tone === 5 && r[1] === 5));
    });
  };
  const K = opts.known || new Set<string>(),
    out: PinyinCandidate[] = [],
    seen = new Set<string>();
  for (const lx of Object.values(X.lex))
    if (lx.pinyin && fits(lx.pinyin) && !seen.has(lx.lemma)) {
      seen.add(lx.lemma);
      const s0 = (lx.senses || [])[0];
      out.push({
        text: lx.lemma,
        pinyin: lx.pinyin,
        lex: lx.id,
        gloss: s0 ? C.concepts[s0]?.gloss || '' : lx.role || '',
        known: K.has(lx.id),
      });
    }
  const M = scriptModule(C, code);
  if (M?.kind === 'chars' && syl.length === 1)
    for (const e of Object.values(M.items)) {
      const ch = String(e.ch);
      if (!seen.has(ch) && [...(e.readings || []), ...(e.wordReadings || [])].some(fits)) {
        seen.add(ch);
        out.push({ text: ch, pinyin: (e.readings || e.wordReadings)?.[0], gloss: e.meaning || '', known: false, char: true });
      }
    }
  const words = M?.kind === 'chars' ? M.words : undefined;
  out.sort(
    (a, b) =>
      +b.known - +a.known ||
      +!!a.char - +!!b.char ||
      (words?.[b.text]?.length || 0) - (words?.[a.text]?.length || 0) ||
      a.text.localeCompare(b.text),
  );
  return { marks, candidates: out.slice(0, opts.max || 12) };
}

/* ---------- typed answers: letter-level comparison (spell, produce, recall) ---------- */
function graphemes(s: string): string[] {
  try {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment);
  } catch {
    return codePoints(s); // no Intl.Segmenter: code points
  }
}
export interface LetterDiffPart {
  t: string;
  op: 'same' | 'wrong' | 'missing' | 'extra';
  want?: string;
}
/** Letter-level difference: [{t, op: same|wrong|missing|extra, want?}] (wanted vs typed, grapheme by grapheme). */
export function letterDiff(want: unknown, got: unknown): LetterDiffPart[] {
  const a = graphemes(nfc(want)),
    b = graphemes(nfc(got)),
    W = b.length + 1,
    D = new Array<number>((a.length + 1) * W).fill(0);
  const at = (i: number, j: number): number => D[i * W + j] ?? 0;
  const ga = (i: number): string => a[i] ?? '',
    gb = (j: number): string => b[j] ?? '';
  for (let i = 0; i <= a.length; i++) D[i * W] = i;
  for (let j = 0; j <= b.length; j++) D[j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      D[i * W + j] = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + (ga(i - 1) === gb(j - 1) ? 0 : 1));
  const out: LetterDiffPart[] = [];
  let i = a.length,
    j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && at(i, j) === at(i - 1, j - 1) + (ga(i - 1) === gb(j - 1) ? 0 : 1)) {
      out.push(ga(i - 1) === gb(j - 1) ? { t: gb(j - 1), op: 'same' } : { t: gb(j - 1), op: 'wrong', want: ga(i - 1) });
      i--;
      j--;
    } else if (i > 0 && at(i, j) === at(i - 1, j) + 1) {
      out.push({ t: ga(i - 1), op: 'missing' });
      i--;
    } else {
      out.push({ t: gb(j - 1), op: 'extra' });
      j--;
    }
  }
  return out.reverse();
}
/** The spelling rule behind a wrong letter (a note under a typed answer): [wanted, typed, key]. */
const NOTE_PAIRS: readonly (readonly [RegExp, RegExp, string])[] = [
  [/^[aouAOU]$/, /^[äöüÄÖÜ]$/, 'lc.expl.typed.umlaut'],
  [/^s$/, /^ß$/, 'lc.expl.typed.eszett'],
  [/^[\u0627\u0623\u0625\u0622\u0621\u0624\u0626]/, /^[\u0627\u0623\u0625\u0622\u0621\u0624\u0626]/, 'lc.expl.typed.hamza'],
  [/^[\u0647\u0629]/, /^[\u0647\u0629]/, 'lc.expl.typed.taMarbuta'],
  [/^[\u064a\u0649]/, /^[\u064a\u0649]/, 'lc.expl.typed.alifMaqsura'],
  [/^[\u05db\u05da]/, /^[\u05db\u05da]/, 'lc.expl.typed.finalForm'],
  [/^[\u05de\u05dd]/, /^[\u05de\u05dd]/, 'lc.expl.typed.finalForm'],
  [/^[\u05e0\u05df]/, /^[\u05e0\u05df]/, 'lc.expl.typed.finalForm'],
  [/^[\u05e4\u05e3]/, /^[\u05e4\u05e3]/, 'lc.expl.typed.finalForm'],
  [/^[\u05e6\u05e5]/, /^[\u05e6\u05e5]/, 'lc.expl.typed.finalForm'],
];
export interface TypedCheck {
  ok: boolean;
  expected: string;
  diff: LetterDiffPart[];
  notes: string[];
  marksTyped: boolean;
}
/** Is a typed answer the word? → {ok, expected, diff, notes, marksOk}. ar/he: without vowel marks the letters must match (with marks,
 *  the marks too); de: capitals, umlauts and ß count; zh: the characters (simplified or traditional). */
export function checkTyped(C: Course, code: string, lexId: string, typed: unknown, opts: { forms?: readonly string[] } = {}): TypedCheck {
  const X = C.lang[code] as CourseLang,
    lx = X.lex[lexId],
    t = nfc(
      textOf(typed || '')
        .trim()
        .replace(/\s+/g, ' '),
    );
  if (!lx) throw new TypeError(`unknown word ${lexId} in ${code}`);
  const wants = uniqStr([lx.lemma, ...(opts.forms || []), ...(lx.alts || []), ...(code === 'zh' && lx.trad ? [lx.trad] : [])].map(nfc));
  const vm = !!X.language.vowelMarks,
    typedMarks = vm && hasMarks(code, t);
  const plain = (w: string): string => stripMarks(code, w);
  let ok = wants.includes(t);
  const swiss = code === 'de' && !ok && wants.some(w => w.includes('ß') && w.replace(/ß/g, 'ss') === t);
  if (swiss) ok = true; // the Swiss spelling: ss for ß (accepted, with a note)
  if (!ok && vm && !typedMarks) ok = wants.some(w => plain(w) === t) || Object.values(lx.plene || {}).some(p => nfc(p) === t);
  const expected = String(wants[0]),
    cmp = vm && !typedMarks ? plain(expected) : expected;
  const diff = letterDiff(cmp, t),
    notes = swiss ? [lcX('lc.expl.typed.swiss')] : [];
  if (!ok) {
    if (vm && typedMarks && wants.some(w => plain(w) === plain(t))) notes.push(lcX('lc.expl.typed.vowelMark'));
    if (code === 'de' && t.toLowerCase() === expected.toLowerCase())
      notes.push(lcX(lx.pos === 'NOUN' ? 'lc.expl.typed.nounCapital' : 'lc.expl.typed.capital'));
    if (code === 'zh' && /^[a-zA-Züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ0-9\s']+$/.test(t)) notes.push(lcU('lc.ui.typed.pinyinThenChars'));
    for (const d of diff)
      if (d.op === 'wrong')
        for (const [x, y, key] of NOTE_PAIRS)
          if ((x.test(String(d.want)) && y.test(d.t)) || (y.test(String(d.want)) && x.test(d.t))) {
            const n = lcX(key);
            if (!notes.includes(n)) notes.push(n);
          }
  }
  return { ok, expected, diff, notes, marksTyped: typedMarks };
}

/* ---------- exercise generators of the script lane (§6.1): every answer comes from the course files and the script module ---------- */
/** What a script generator gets: the course, the learner, the language, what is known, the random source, the size. */
export interface ScriptGenContext {
  C: Course;
  L: Learner;
  code: string;
  k: Known;
  K?: KnownIds;
  rng: Rng;
  max?: number;
}
export type ScriptGenerator = (ctx: ScriptGenContext) => ExerciseItem[];
/** Words to read and write in script drills: the learner's words (fewest first-time), else the words of the lessons being learned. */
function scriptWords(C: Course, _L: Learner, code: string, k: Known, n = 40): string[] {
  const X = C.lang[code] as CourseLang,
    met = Object.keys(X.lex).filter(id => rank(k.state[id]) >= rank('seen'));
  let pool = met;
  if (pool.length < 6)
    for (const nid of C.order) {
      if (pool.length >= 12) break;
      if (['open', 'learning', 'passed'].includes(String(k.nodes[nid]))) pool = uniqStr([...pool, ...(X.byNode[nid] || [])]);
    }
  if (pool.length < 6)
    for (const nid of C.order) {
      if (pool.length >= 12) break;
      if (X.prepared[nid]) pool = uniqStr([...pool, ...(X.byNode[nid] || [])]);
    }
  return pool.filter(id => (X.lex[id] && (X.lex[id].senses || []).length) || X.lex[id]?.role).slice(0, n * 4);
}
/** Letters to drill: those met, else the open groups (ar, he). */
function scriptLetters(C: Course, code: string, ss: ScriptState): string[] {
  const M = scriptModule(C, code);
  if (!M || M.kind !== 'letters') return [];
  const met = M.order.filter(x => rank(ss.items[x]) >= rank('seen'));
  return met.length >= 3 ? met : uniqStr([...met, ...ss.groups.filter(g => ss.open.includes(g.id)).flatMap(g => g.items)]);
}
function chooseItem(
  type: string,
  kind: string,
  code: string,
  fields: { answer: string; wrong: readonly (string | undefined)[]; [k: string]: unknown },
  rng: Rng,
): ExerciseItem | null {
  const opts = uniqStr([fields.answer, ...fields.wrong.filter((w): w is string => !!w && w !== fields.answer)]).slice(0, 4);
  if (opts.length < 2) return null;
  const rest: Record<string, unknown> = { ...fields };
  delete rest.wrong;
  return { type, kind, lang: code, options: shuffled(opts, rng), ...rest };
}
/** The parts of an IDS description (⿰女子 → [女, 子]); unknown parts (？) are left out. */
export const idsParts = (ids: unknown): string[] => codePoints(textOf(ids || '')).filter(ch => !/[\u2ff0-\u2fff\uff1f]/.test(ch));
const lettersOf = (M: ScriptModule): Extract<ScriptModule, { kind: 'letters' }> | null => (M.kind === 'letters' ? M : null);
const charsOf = (M: ScriptModule | null): Extract<ScriptModule, { kind: 'chars' }> | null => (M?.kind === 'chars' ? M : null);
const lexOf = (C: Course, code: string, id: string): CourseLang['lex'][string] =>
  (C.lang[code] as CourseLang).lex[id] as CourseLang['lex'][string];

export const GEN_SCRIPT: Readonly<Record<string, ScriptGenerator>> = {
  glyph_form(ctx) {
    const { C, code, rng } = ctx,
      M0 = scriptModule(C, code),
      M = M0 && lettersOf(M0);
    if (!M) return [];
    const ss = scriptState(C, ctx.L, code, ctx.k) as ScriptState,
      out: ExerciseItem[] = [];
    for (const key of scriptLetters(C, code, ss)) {
      const it = M.items[key];
      if (!it || it.type !== 'letter') continue;
      const forms = it.forms || {},
        poss = Object.keys(forms).filter(p => p !== 'isolated' && p !== 'regular');
      for (const pos of poss) {
        const form = String(forms[pos]);
        const wrong = uniqStr([
          ...Object.entries(forms)
            .filter(([p]) => p !== pos)
            .map(([, f]) => f),
          ...(M.look[key] || []).map(b => M.items[b]?.forms?.[pos]).filter((f): f is string => !!f),
        ]);
        const x = chooseItem(
          'glyph_form',
          'position',
          code,
          {
            glyph: key,
            track: 'p',
            pos,
            prompt: forms.isolated || forms.regular || key,
            promptAs: 'glyph',
            ask: lcU('lc.ui.ask.glyphForm', { name: it.name, pos }),
            answer: form,
            wrong,
            optionsAs: 'glyph',
            why: lcX('lc.expl.glyphForm', { name: it.name, pos, form: form.replace(/\u200d/g, '') }),
          },
          rng,
        );
        if (x) out.push(x);
      }
    }
    // building a word from its letters: the learner picks them in order (Arabic joins them as they come; Hebrew needs the final form)
    for (const id of scriptWords(C, ctx.L, code, ctx.k)) {
      const lx = lexOf(C, code, id),
        plain = stripMarks(code, lx.lemma);
      if (/\s/.test(plain)) continue;
      const cl = letterClusters(C, code, plain);
      if (cl.length < 2 || cl.length > 9 || cl.some(c => c.sep || (!M.items[String(c.letter)] && !M.byChar[c.base]))) continue;
      const letters = cl.map(c => c.base);
      // the other form of a letter with a final form (he) always comes along; then look-alikes
      const other =
        code === 'he'
          ? uniqStr(
              letters.flatMap(b =>
                Object.values(M.items)
                  .filter(x => x.finalOf === b || x.ch === M.items[b]?.finalOf)
                  .map(x => String(x.ch)),
              ),
            ).filter(b => !letters.includes(b))
          : [];
      const look = uniqStr(letters.flatMap(b => M.look[b] || [])).filter(b => b.length === 1 && !letters.includes(b) && !other.includes(b));
      out.push({
        type: 'glyph_form',
        kind: 'join',
        lang: code,
        lex: id,
        prompt: glossOf(C, code, id),
        answer: plain,
        letters,
        tiles: shuffled([...letters, ...other.slice(0, 2), ...shuffled(look, rng).slice(0, Math.max(1, 3 - other.length))], rng),
        why: `${lx.lemma} = ${letters.join(' + ')}`,
      });
    }
    return out;
  },
  transliterate(ctx) {
    const { C, code, rng } = ctx,
      X = C.lang[code] as CourseLang,
      M = scriptModule(C, code),
      out: ExerciseItem[] = [];
    if (M?.kind === 'letters') {
      const ss = scriptState(C, ctx.L, code, ctx.k) as ScriptState,
        keys = scriptLetters(C, code, ss),
        tl = (b: string): string | undefined => M.items[b]?.translit,
        all = M.order.filter(x => M.items[x]?.type === 'letter' && tl(x));
      for (const key of keys) {
        const it = M.items[key];
        if (!it || it.type !== 'letter' || !it.translit) continue;
        const others = shuffled(
            all.filter(b => b !== key && tl(b) !== it.translit),
            rng,
          ),
          look = (M.look[key] || []).filter(b => tl(b) && tl(b) !== it.translit);
        const a = chooseItem(
          'transliterate',
          'letter',
          code,
          {
            glyph: key,
            track: 'r',
            prompt: key,
            promptAs: 'glyph',
            ask: lcU('lc.ui.ask.latinLetters'),
            answer: it.translit,
            wrong: [...look.map(tl), ...others.map(tl)],
            optionsAs: 'latin',
            why: `${key} ${String(it.name)}: ${it.translit} [${String(it.sound)}]`,
          },
          rng,
        );
        const b = chooseItem(
          'transliterate',
          'letter_rev',
          code,
          {
            glyph: key,
            track: 'p',
            prompt: `${it.translit}  [${String(it.sound)}]`,
            promptAs: 'latin',
            ask: lcU('lc.ui.ask.whichLetter'),
            answer: key,
            wrong: [...look, ...others].filter(x => tl(x) !== it.translit),
            optionsAs: 'glyph',
            why: `${it.translit} = ${key} (${String(it.name)})`,
          },
          rng,
        );
        if (a) out.push(a);
        if (b) out.push(b);
      }
    }
    const words = scriptWords(C, ctx.L, code, ctx.k),
      rom = (id: string): string | undefined => (code === 'zh' ? X.lex[id]?.pinyin : X.lex[id]?.translit);
    const pool = Object.keys(X.lex).filter(id => rom(id));
    for (const id of words) {
      const lx = lexOf(C, code, id),
        r = rom(id);
      if (!r) continue;
      const same = pool.filter(o => o !== id && rom(o) !== r && X.lex[o]?.lemma !== lx.lemma);
      const near = shuffled(same, rng)
        .sort((a, b) => Math.abs(String(rom(a)).length - r.length) - Math.abs(String(rom(b)).length - r.length))
        .slice(0, 6);
      let wrong: (string | undefined)[] = near.map(rom);
      if (code === 'zh') {
        // the same syllables with other tones are the closest wrong answers
        const syl = pinyinSplit(r),
          toneVar: string[] = [];
        for (let i = 0; i < syl.length && toneVar.length < 4; i++)
          for (const t of [1, 2, 3, 4]) {
            const s = String(syl[i]),
              b = pinyinBase(s),
              cur = pinyinTone(s);
            if (typeof cur === 'string' || cur[1] === t) continue;
            const v = syl.slice();
            v[i] = withTone(b, t);
            toneVar.push(v.join(' '));
          }
        const realOthers = new Set(pool.filter(o => X.lex[o]?.lemma === lx.lemma).map(rom));
        wrong = [
          ...shuffled(
            toneVar.filter(v => !realOthers.has(v)),
            rng,
          ).slice(0, 2),
          ...wrong,
        ];
      }
      const a = chooseItem(
        'transliterate',
        'word',
        code,
        {
          lex: id,
          track: 'r',
          prompt: lx.lemma,
          promptAs: 'word',
          ask: lcU(code === 'zh' ? 'lc.ui.ask.pinyin' : 'lc.ui.ask.howRead'),
          answer: r,
          wrong,
          optionsAs: 'latin',
          why: `${lx.lemma} = ${r} — ${glossOf(C, code, id)}`,
        },
        rng,
      );
      const b = chooseItem(
        'transliterate',
        'word_rev',
        code,
        {
          lex: id,
          prompt: r,
          promptAs: 'latin',
          ask: lcU('lc.ui.ask.whichIsIt'),
          answer: lx.lemma,
          wrong: near.map(o => X.lex[o]?.lemma).filter(w => w !== lx.lemma),
          optionsAs: 'word',
          why: `${r} = ${lx.lemma} — ${glossOf(C, code, id)}`,
        },
        rng,
      );
      if (a) out.push(a);
      if (b) out.push(b);
    }
    const MC = charsOf(M);
    if (MC)
      for (const id of words)
        for (const ch of new Set(lexOf(C, code, id).lemma)) {
          // a character → its readings
          const e = MC.items[ch];
          if (!e) continue;
          const rd = [...(e.readings || []), ...(e.wordReadings || [])];
          if (!rd.length) continue;
          const lx = lexOf(C, code, id),
            syl = pinyinSplit(lx.pinyin),
            i = codePoints(lx.lemma).indexOf(ch),
            si = syl[i],
            ans = String(si && rd.includes(si) ? si : rd[0]);
          const wrong = [1, 2, 3, 4].map(t => withTone(pinyinBase(ans), t)).filter(v => !rd.includes(v));
          const x = chooseItem(
            'transliterate',
            'char',
            code,
            {
              glyph: ch,
              track: 'r',
              prompt: ch,
              promptAs: 'word',
              ask: lcU('lc.ui.ask.charReading', { word: lx.lemma, gloss: glossOf(C, code, id) }),
              answer: ans,
              wrong,
              optionsAs: 'latin',
              why: `${ch}: ${rd.join(', ')} — ${e.meaning || ''}`,
            },
            rng,
          );
          if (x) out.push(x);
        }
    return out;
  },
  vowelize(ctx) {
    const { C, code } = ctx,
      M0 = scriptModule(C, code),
      M = M0 && lettersOf(M0);
    if (!M || !C.lang[code]?.language.vowelMarks) return [];
    const out: ExerciseItem[] = [],
      palette = M.marks;
    for (const id of scriptWords(C, ctx.L, code, ctx.k)) {
      const lx = lexOf(C, code, id),
        cl = letterClusters(C, code, lx.lemma);
      if (cl.filter(c => !c.sep).length < 2 || cl.some(c => c.marks.some(m => !palette.includes(m)))) continue;
      out.push({
        type: 'vowelize',
        kind: 'vowelize',
        lang: code,
        lex: id,
        prompt: glossOf(C, code, id),
        text: nfc(lx.lemma),
        letters: cl.map(c => ({ base: c.base, marks: c.marks, sep: !!c.sep })),
        palette,
        why: `${lx.lemma} — ${lx.translit || ''}`,
      });
    }
    return out;
  },
  tone_mark(ctx) {
    const { C, code } = ctx,
      X = C.lang[code] as CourseLang;
    if (code !== 'zh' && X.language.romanization !== 'pinyin') return [];
    const out: ExerciseItem[] = [];
    for (const id of scriptWords(C, ctx.L, code, ctx.k)) {
      const lx = lexOf(C, code, id),
        chars = codePoints(lx.lemma),
        syl = pinyinSplit(lx.pinyin || '');
      if (!syl.length || syl.length !== chars.filter(isHan).length || chars.some(ch => !isHan(ch))) continue;
      const parsed = syl.map(pinyinTone);
      const ok = parsed.filter((p): p is [string, number] => typeof p !== 'string');
      if (ok.length !== parsed.length) continue;
      const tones = ok.map(p => p[1]),
        bases = ok.map(p => p[0]);
      out.push({
        type: 'tone_mark',
        kind: 'tone_mark',
        mode: 'written',
        lang: code,
        lex: id,
        prompt: glossOf(C, code, id),
        chars,
        bases,
        answer: tones,
        why: `${lx.lemma} ${String(lx.pinyin)}`,
      });
      const sp = toneSandhi(chars, tones);
      if (sp)
        out.push({
          type: 'tone_mark',
          kind: 'tone_mark',
          mode: 'spoken',
          lang: code,
          lex: id,
          prompt: glossOf(C, code, id),
          chars,
          bases,
          written: tones,
          answer: sp,
          why: lcX('lc.expl.toneSandhi', {
            written: lx.pinyin,
            said: bases.map((b, i) => withTone(b, sp[i] ?? 0)).join(' '),
            rule: chars.includes('不') && tones.some((t, i) => chars[i] === '不' && t !== sp[i]) ? 'bu' : 'threes',
          }),
        });
    }
    return out;
  },
  char_compose(ctx) {
    const { C, code, rng } = ctx,
      M = charsOf(scriptModule(C, code));
    if (!M) return [];
    const out: ExerciseItem[] = [],
      chars = uniqStr(scriptWords(C, ctx.L, code, ctx.k).flatMap(id => codePoints(lexOf(C, code, id).lemma))).filter(ch => M.items[ch]);
    const allParts = uniqStr(Object.values(M.items).flatMap(e => idsParts(e.ids)));
    const radicals = uniqStr(
      Object.values(M.items)
        .map(e => e.radical)
        .filter((r): r is string => !!r),
    );
    for (const ch of chars) {
      const e = M.items[ch] as ScriptItem,
        parts = idsParts(e.ids),
        ids = e.ids || '';
      if (
        parts.length >= 2 &&
        parts.length <= 3 &&
        /^[\u2ff0\u2ff1\u2ff2\u2ff3\u2ff4\u2ff5\u2ff6\u2ff7\u2ff8\u2ff9\u2ffa]/.test(ids) &&
        parts.every(p => p !== ch)
      ) {
        // overlapping parts (⿻) are not built
        const wrong = shuffled(
          allParts.filter(p => !parts.includes(p)),
          rng,
        ).slice(0, 4);
        out.push({
          type: 'char_compose',
          kind: 'compose',
          lang: code,
          glyph: ch,
          track: 'p',
          prompt: e.meaning || '',
          reading: (e.readings || e.wordReadings || [])[0] || '',
          ids: e.ids,
          layout: ids[0],
          answer: parts,
          tiles: shuffled([...parts, ...wrong], rng),
          hint: e.etymology?.hint || '',
          why: lcX('lc.expl.charParts', {
            ch,
            ids: e.ids,
            hasMeaning: e.etymology?.semantic ? 'yes' : 'no',
            meaning: e.etymology?.semantic || '',
            hasSound: e.etymology?.phonetic ? 'yes' : 'no',
            sound: e.etymology?.phonetic || '',
          }),
        });
      }
      if (e.radical && e.radical !== ch) {
        const radical = e.radical;
        const x = chooseItem(
          'char_compose',
          'radical',
          code,
          {
            glyph: ch,
            track: 'r',
            prompt: ch,
            promptAs: 'word',
            ask: lcU('lc.ui.ask.radical'),
            answer: radical,
            wrong: shuffled(
              radicals.filter(r => r !== radical && !idsParts(e.ids).includes(r)),
              rng,
            ),
            optionsAs: 'word',
            why: lcX('lc.expl.radical', { ch, radical, hasMeaning: e.meaning ? 'yes' : 'no', meaning: e.meaning || '' }),
          },
          rng,
        );
        if (x) out.push(x);
      }
    }
    return out;
  },
  trace(ctx) {
    const { C, code } = ctx,
      M = scriptModule(C, code);
    if (!M) return [];
    if (M.kind === 'chars')
      return uniqStr(scriptWords(C, ctx.L, code, ctx.k).flatMap(id => codePoints(lexOf(C, code, id).lemma)))
        .filter(ch => M.items[ch]?.medians)
        .map(ch => {
          const e = M.items[ch] as ScriptItem,
            medians = e.medians || [];
          return {
            type: 'trace',
            kind: 'trace',
            lang: code,
            glyph: ch,
            track: 'p',
            check: 'medians',
            medians,
            prompt: e.meaning || '',
            reading: (e.readings || [])[0] || '',
            why: lcX('lc.expl.strokes', { ch, n: medians.length }),
          };
        });
    const ss = scriptState(C, ctx.L, code, ctx.k) as ScriptState;
    return scriptLetters(C, code, ss)
      .filter(k => M.items[k]?.type === 'letter')
      .map(k => {
        const it = M.items[k] as ScriptItem;
        return {
          type: 'trace',
          kind: 'trace',
          lang: code,
          glyph: k,
          track: 'p',
          check: 'self',
          prompt: it.name,
          reading: it.translit,
          why: `${k} — ${String(it.name)}`,
        };
      });
  },
  spell(ctx) {
    const { C, code } = ctx,
      X = C.lang[code] as CourseLang;
    return scriptWords(C, ctx.L, code, ctx.k)
      .filter(id => {
        const lx = lexOf(C, code, id);
        return (lx.senses || []).length && codePoints(stripMarks(code, lx.lemma)).length <= 24;
      })
      .map(id => {
        const lx = lexOf(C, code, id),
          c0 = (lx.senses || [])[0];
        return {
          type: 'spell',
          kind: 'spell',
          lang: code,
          lex: id,
          track: 'p',
          prompt: glossOf(C, code, id),
          concept: c0,
          answer: lx.lemma,
          also: uniqStr((X.byConcept[String(c0)] || []).filter(o => o !== id).map(o => X.lex[o]?.lemma)), // another word for the same idea is right too
          why: `${lx.lemma}${lx.translit ? ' — ' + lx.translit : lx.pinyin ? ' — ' + lx.pinyin : ''}`,
        };
      });
  },
};
// as grammar generators: answers count for the function too
registerGenerators(
  Object.fromEntries(
    Object.entries(GEN_SCRIPT).map(([t, gen]) => [
      t,
      (ctx: Parameters<typeof gen>[0] & { fid: string; max: number }) =>
        gen(ctx)
          .map(x => ({ ...x, fn: ctx.fid }))
          .slice(0, Math.max(ctx.max || 12, 1) * 3),
    ]),
  ),
);
const SCRIPT_TYPES: Readonly<Record<string, readonly string[]>> = {
  ar: ['glyph_form', 'transliterate', 'vowelize', 'trace', 'spell'],
  he: ['glyph_form', 'transliterate', 'vowelize', 'trace', 'spell'],
  zh: ['transliterate', 'tone_mark', 'char_compose', 'trace', 'spell'],
};
/** Exercise types of the script lane for a language (§6.1): ar/he letters, zh characters; spell for every language. */
export const scriptTypes = (C: Course, code: string): readonly string[] =>
  SCRIPT_TYPES[code] ||
  (C.lang[code]?.language.romanization === 'pinyin'
    ? SCRIPT_TYPES.zh
    : C.lang[code]?.language.vowelMarks
      ? SCRIPT_TYPES.ar
      : ['spell']) || ['spell'];
export interface ScriptItemsOptions {
  type?: string;
  k?: Known;
  rng?: Rng;
  max?: number;
}
/** Script items for a language: one type or a mix. opts: {type, k, rng, max = 10} */
export function scriptItems(C: Course, L: Learner, code: string, opts: ScriptItemsOptions = {}): ExerciseItem[] {
  const rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    max = opts.max ?? 10;
  const types = opts.type ? [opts.type] : scriptTypes(C, code);
  const pools = types
    .map(t => {
      const gen = GEN_SCRIPT[t];
      return shuffled(gen ? gen({ C, L, code, k, K: k.R, rng, max }) : [], rng);
    })
    .filter(p => p.length);
  const out: ExerciseItem[] = [];
  let i = 0;
  while (out.length < max && pools.some(p => p.length)) {
    const p = pools[i++ % pools.length],
      x = p?.shift();
    if (x) out.push(x);
  }
  return out;
}
/** A step of the script part of the session: a letter to introduce, or an item. */
export type ScriptSessionStep = { intro: string } | { item: ExerciseItem };
/** The script part of the daily session (§5.5): in the first weeks (ar, he: until the letter stage is complete; zh: six weeks from the
 *  first word) a few items — letters due again, then the next new letters with a first question each, then a drill. → [{intro?, item}] */
export function scriptSession(
  C: Course,
  L: Learner,
  code: string,
  day: number,
  opts: { n?: number; rng?: Rng; k?: Known } = {},
): ScriptSessionStep[] {
  const M = scriptModule(C, code);
  if (!M) return [];
  const n = opts.n ?? 4,
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    ss = scriptState(C, L, code, k) as ScriptState,
    store = glyphItems(L, code);
  const seenDays = Object.values(L.langs[code]?.items || {})
    .map(it => it.seen)
    .filter((x): x is number => x != null);
  const first = seenDays.length ? Math.min(...seenDays) : null;
  if (M.kind === 'chars' ? first == null || day - first > 42 : ss.complete) return [];
  const out: ScriptSessionStep[] = [];
  const due = Object.entries(store)
    .filter(([, it]) =>
      (['r', 'p'] as const).some(t => {
        const tr = it[t];
        return tr && tr.due <= day;
      }),
    )
    .map(([key]) => key);
  if (M.kind === 'letters') {
    for (const key of due) {
      if (out.length >= n) break;
      const its = scriptItems(C, L, code, { k, rng, max: 30, type: 'transliterate' }).filter(x => x.glyph === key);
      if (its[0]) out.push({ item: its[0] });
    }
    const fresh = ss.groups
      .filter(g => ss.open.includes(g.id))
      .flatMap(g => g.items)
      .filter(x => ss.items[x] === 'ready');
    for (const key of fresh) {
      if (out.length >= n) break;
      out.push({ intro: key });
    }
    if (out.length < n)
      for (const it of scriptItems(C, L, code, { k, rng, max: n - out.length, type: rng() < 0.5 ? 'glyph_form' : 'transliterate' }))
        out.push({ item: it });
  } else {
    for (const it of scriptItems(C, L, code, { k, rng, max: n })) out.push({ item: it });
  }
  return out.slice(0, n);
}

/* ---------- tracing: a drawn stroke against a stroke median (Make Me a Hanzi, 1024 box, y up) ---------- */
export type Point = readonly [number, number];
export function resample(pts: readonly Point[], n = 16): Point[] {
  if (pts.length < 2) return Array<Point>(n).fill(pts[0] || [0, 0]);
  const P = (i: number): Point => pts[i] ?? [0, 0];
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push((d[i - 1] ?? 0) + Math.hypot(P(i)[0] - P(i - 1)[0], P(i)[1] - P(i - 1)[1]));
  const at = (i: number): number => d[i] ?? 0;
  const L0 = at(d.length - 1) || 1,
    out: Point[] = [];
  for (let k = 0; k < n; k++) {
    const t = (L0 * k) / (n - 1);
    let i = 1;
    while (i < d.length - 1 && at(i) < t) i++;
    const f = (t - at(i - 1)) / (at(i) - at(i - 1) || 1);
    out.push([P(i - 1)[0] + f * (P(i)[0] - P(i - 1)[0]), P(i - 1)[1] + f * (P(i)[1] - P(i - 1)[1])]);
  }
  return out;
}
/** Is a drawn stroke (points in the same box, y up) this median? Shape, place and direction: the mean distance of the resampled
 *  points under a quarter of the box, and the stroke goes the same way. → {ok, dist, reversed} */
export function strokeMatch(
  drawn: readonly Point[],
  median: readonly Point[],
  tol = 150,
): { ok: boolean; dist: number; reversed: boolean } {
  const a = resample(drawn),
    b = resample(median),
    B = (i: number): Point => b[i] ?? [0, 0];
  const dist = a.reduce((s, p, i) => s + Math.hypot(p[0] - B(i)[0], p[1] - B(i)[1]), 0) / a.length;
  const rev = a.reduce((s, p, i) => s + Math.hypot(p[0] - B(b.length - 1 - i)[0], p[1] - B(b.length - 1 - i)[1]), 0) / a.length;
  const len = (pts: readonly Point[]): number =>
    pts.reduce((s, p, i) => {
      const q = pts[i - 1];
      return i && q ? s + Math.hypot(p[0] - q[0], p[1] - q[1]) : s;
    }, 0);
  const lenOk = len(b) < 60 || (len(a) > len(b) * 0.35 && len(a) < len(b) * 2.8);
  return { ok: dist <= tol && dist <= rev + 10 && lenOk, dist: Math.round(dist), reversed: rev + 10 < dist };
}

/* ---------- parallel lanes (D13, §4.4.3, §9): the paths of several languages side by side ----------
   One column per language; a node sits in ONE row for every language it applies to, so the same subject is level across
   the lanes. A node's row is one below the lowest row its languages have used so far (the common order makes this
   consistent); a step of one language alone fills the gap beside the others, whose lanes just run on (a longer edge). */
export interface LaneRow {
  cells: Record<string, string>;
  section: string;
  common?: boolean;
}
export function parallelLanes(
  C: Course,
  langs0?: readonly string[] | null,
  opts: { order?: readonly string[] } = {},
): { langs: string[]; rows: LaneRow[] } {
  const langs = (langs0 || C.languages).filter(c => C.lang[c]);
  const last: Record<string, number> = Object.fromEntries(langs.map(c => [c, -1])),
    rows: LaneRow[] = [];
  const sectionOf = (n: Course['nodes'][string]): string =>
    n.kind === 'lesson'
      ? n.stage === 'core'
        ? 'core'
        : n.stage === 'advanced'
          ? 'advanced'
          : 'foundations'
      : n.field
        ? 'field:' + textOf(n.field)
        : n.kind || 'other';
  let floor = -1,
    sec: string | null = null;
  for (const nid of opts.order || C.order) {
    const n = C.nodes[nid];
    if (!n) continue;
    const on = langs.filter(c => C.lang[c]?.applies[nid]);
    if (!on.length) continue;
    const s = sectionOf(n);
    if (s !== sec) {
      sec = s;
      floor = Math.max(-1, ...langs.map(c => last[c] ?? -1));
    } // a new part starts below everything before it
    const r = Math.max(floor, ...on.map(c => last[c] ?? -1)) + 1;
    while (rows.length <= r) rows.push({ cells: {}, section: s });
    for (const c of on) {
      (rows[r] as LaneRow).cells[c] = nid;
      last[c] = r;
    }
  }
  for (const row of rows) {
    const ids = new Set(Object.values(row.cells));
    row.common = ids.size === 1 && Object.keys(row.cells).length > 1;
  }
  return { langs, rows };
}
