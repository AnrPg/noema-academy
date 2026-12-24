/**
 * P9 — listening and speaking (engine/langcore.js §P9, lines ~4732–5073; docs/LANGUAGES.md §3.9, §6.8, §7.5): speech synthesis,
 * dictation, shadowing, speech recognition.
 *
 * Pure: the UI owns the browser's speech services and tells this module what the device can do (setSpeechCaps). What is heard is
 * always a stored word or a stored bank sentence; what is said or typed is compared with stored forms — no AI decides anything here.
 */
import { textOf } from '../../../kernel/text.ts';
import { canon, capFirst, codePoints, isHan, nfc, pinyinSplit, pinyinTone, shuffled, stripMarks, uniqStr } from './lang-basics.ts';
import { registerGenerators, type ExerciseItem, type GenContext } from './lang-exercises.ts';
import { known, rank, review, type Grade } from './lang-learner.ts';
import { seeded } from './lang-poly.ts';
import { numberWord, typedAnswer } from './lang-prod.ts';
import { checkTyped, glossOf, letterDiff, toneSandhi, withTone, type LetterDiffPart } from './lang-script.ts';
import { lookup, selectSentences, tokenize, type Selected } from './lang-sentences.ts';
import { lcLabels, lcU, lcX } from './lang-text.ts';
import type { Course, CourseLang, Known, Learner, Rng, Sentence, Token } from './lang-types.ts';

export const SPEECH_TAGS: Readonly<Record<string, string>> = {
  ar: 'ar-SA',
  he: 'he-IL',
  zh: 'zh-CN',
  de: 'de-DE',
  el: 'el-GR',
  en: 'en-US',
  ru: 'ru-RU',
  tr: 'tr-TR',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  pt: 'pt-BR',
  nl: 'nl-NL',
  pl: 'pl-PL',
  ja: 'ja-JP',
  ko: 'ko-KR',
  hi: 'hi-IN',
  fa: 'fa-IR',
  fi: 'fi-FI',
  hu: 'hu-HU',
  sv: 'sv-SE',
  vi: 'vi-VN',
  uk: 'uk-UA',
  id: 'id-ID',
  sw: 'sw-KE',
};
export const SPEECH_RATE = { normal: 1, slow: 0.7 };
export const SPEECH_TYPES = ['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak'];
/** The BCP-47 tag a course language is spoken with: language.json speechLang, else the default of the code. */
export function speechTag(C: Course | null | undefined, code: string): string {
  const sl = C?.lang[code]?.language.speechLang;
  return (typeof sl === 'string' && sl) || SPEECH_TAGS[code] || code;
}
const spTagNorm = (t: unknown): string =>
  textOf(t || '')
    .replace(/_/g, '-')
    .toLowerCase()
    .replace(/^iw(?=-|$)/, 'he')
    .replace(/^in(?=-|$)/, 'id');
const SP_NOT_SAME: Readonly<Record<string, RegExp>> = { zh: /^(zh-(hk|mo)|yue)|-(hk|mo)$|yue/ }; // Cantonese voices are not Mandarin ones
/** A voice of the device (SpeechSynthesisVoice's fields this module reads). */
export interface SpeechVoice {
  name: string;
  lang: string;
  localService?: boolean;
  [k: string]: unknown;
}
/** The voices of the device that speak a tag: the same tag first, then the same language (local voices first). */
export function voicesFor<V extends SpeechVoice>(voices: readonly V[] | null | undefined, tag: string): V[] {
  const T = spTagNorm(tag),
    base = T.split('-')[0] ?? '',
    ns = SP_NOT_SAME[base],
    bad = ns && !ns.test(T) ? ns : null;
  const all = (voices || []).filter(v => {
    const l = spTagNorm(v.lang);
    return (l === T || l.split('-')[0] === base) && !(bad && bad.test(l));
  });
  const score = (v: V): number => (spTagNorm(v.lang) === T ? 0 : 2) + (v.localService === false ? 1 : 0);
  return all
    .map((v, i) => [v, i] as const)
    .sort((a, b) => score(a[0]) - score(b[0]) || a[1] - b[1])
    .map(x => x[0]);
}
/** The voice for a tag: the learner's choice (by name) when the device has it, else the best match; null when none speaks it. */
export function pickVoice<V extends SpeechVoice>(voices: readonly V[] | null | undefined, tag: string, name?: string | null): V | null {
  const vs = voicesFor(voices, tag);
  return (name && vs.find(v => v.name === name)) || vs[0] || null;
}

/* ---------- reading help for text without a stored romanization (D24): rules for pointed Hebrew and vowelled Arabic ---------- */
const HE_C: Readonly<Record<string, string>> = {
  '\u05d0': '',
  '\u05d1': 'v',
  '\u05d2': 'g',
  '\u05d3': 'd',
  '\u05d4': 'h',
  '\u05d5': 'v',
  '\u05d6': 'z',
  '\u05d7': 'ch',
  '\u05d8': 't',
  '\u05d9': 'y',
  '\u05db': 'ch',
  '\u05da': 'ch',
  '\u05dc': 'l',
  '\u05de': 'm',
  '\u05dd': 'm',
  '\u05e0': 'n',
  '\u05df': 'n',
  '\u05e1': 's',
  '\u05e2': '',
  '\u05e4': 'f',
  '\u05e3': 'f',
  '\u05e6': 'ts',
  '\u05e5': 'ts',
  '\u05e7': 'k',
  '\u05e8': 'r',
  '\u05e9': 'sh',
  '\u05ea': 't',
};
const HE_HARD: Readonly<Record<string, string>> = { '\u05d1': 'b', '\u05db': 'k', '\u05da': 'k', '\u05e4': 'p', '\u05e3': 'p' };
const HE_V: Readonly<Record<string, string>> = {
  '\u05b0': '',
  '\u05b1': 'e',
  '\u05b2': 'a',
  '\u05b3': 'o',
  '\u05b4': 'i',
  '\u05b5': 'e',
  '\u05b6': 'e',
  '\u05b7': 'a',
  '\u05b8': 'a',
  '\u05b9': 'o',
  '\u05ba': 'o',
  '\u05bb': 'u',
};
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
interface HeLetter {
  ch: string;
  marks: string[];
}
function romanizeHe(text: unknown): string {
  const cs = codePoints(nfc(text));
  let i = 0;
  const isL = (ch: string): boolean => /[\u05d0-\u05ea]/.test(ch),
    isM = (ch: string): boolean => /[\u0591-\u05c7]/.test(ch);
  const words: ({ w: HeLetter[] } | { raw: string })[] = [];
  let cur: HeLetter[] = [];
  while (i < cs.length) {
    const ch = cs[i] ?? '';
    if (isL(ch)) {
      const marks: string[] = [];
      let j = i + 1;
      while (j < cs.length && isM(cs[j] ?? '')) marks.push(cs[j++] ?? '');
      cur.push({ ch, marks });
      i = j;
    } else {
      if (cur.length) {
        words.push({ w: cur });
        cur = [];
      }
      words.push({ raw: ch });
      i++;
    }
  }
  if (cur.length) words.push({ w: cur });
  return words
    .map(wd => {
      if (!('w' in wd)) return wd.raw === '\u05be' ? '-' : wd.raw;
      const L = wd.w;
      let s = '';
      L.forEach((l, k) => {
        const m = new Set(l.marks),
          last = k === L.length - 1,
          prev = L[k - 1],
          vow = [...m].filter(x => own(HE_V, x) && x !== '\u05b0');
        const dag = m.has('\u05bc'),
          shva = m.has('\u05b0');
        if (l.ch === '\u05d5' && !vow.length && !shva) {
          if (dag && k > 0) {
            s += 'u';
            return;
          }
          if (m.has('\u05b9') || (prev && new Set(prev.marks).has('\u05b9'))) return;
        }
        if (l.ch === '\u05d5' && m.has('\u05b9')) {
          s += 'o';
          return;
        }
        if (l.ch === '\u05d9' && !vow.length && prev) {
          const pm = new Set(prev.marks);
          if (pm.has('\u05b4')) return;
          if (pm.has('\u05b5') || pm.has('\u05b6')) {
            s += 'i';
            return;
          }
          if (pm.has('\u05b7') || pm.has('\u05b8')) {
            s += 'i';
            return;
          }
        }
        if (l.ch === '\u05d4' && last && !vow.length && k > 0) return;
        if (l.ch === '\u05d0' || l.ch === '\u05e2') {
          if (!vow.length) return;
          if (k > 0) s += "'";
        } else if (l.ch === '\u05e9') s += m.has('\u05c2') ? 's' : 'sh';
        else if (l.ch === '\u05ea' || l.ch === '\u05d8') s += 't';
        else {
          const hard = dag ? HE_HARD[l.ch] : undefined;
          s += hard ? hard : l.ch === '\u05d5' ? 'v' : String(HE_C[l.ch]);
        }
        // patah furtive (ח last with patah): the vowel is said before the letter
        const v0 = vow[0];
        if (v0 !== undefined) {
          if (l.ch === '\u05d7' && last && v0 === '\u05b7') s = s.slice(0, -2) + 'a' + 'ch';
          else s += String(HE_V[v0]);
        }
      });
      return s;
    })
    .join('');
}
const AR_C: Readonly<Record<string, string>> = {
  '\u0621': 'ʾ',
  '\u0623': 'ʾ',
  '\u0625': 'ʾ',
  '\u0624': 'ʾ',
  '\u0626': 'ʾ',
  '\u0622': 'ʾā',
  '\u0628': 'b',
  '\u062a': 't',
  '\u062b': 'ṯ',
  '\u062c': 'j',
  '\u062d': 'ḥ',
  '\u062e': 'ḫ',
  '\u062f': 'd',
  '\u0630': 'ḏ',
  '\u0631': 'r',
  '\u0632': 'z',
  '\u0633': 's',
  '\u0634': 'š',
  '\u0635': 'ṣ',
  '\u0636': 'ḍ',
  '\u0637': 'ṭ',
  '\u0638': 'ẓ',
  '\u0639': 'ʿ',
  '\u063a': 'ġ',
  '\u0641': 'f',
  '\u0642': 'q',
  '\u0643': 'k',
  '\u0644': 'l',
  '\u0645': 'm',
  '\u0646': 'n',
  '\u0647': 'h',
  '\u0629': 'a',
  '\u0649': 'ā',
  '\u0640': '',
};
interface ArLetter {
  ch?: string;
  m?: Set<string>;
  raw?: string;
  art?: true;
  skip?: true;
  nodouble?: true;
  sun?: string;
}
function romanizeAr(text: unknown): string {
  const cs = codePoints(nfc(text).replace(/\u0640/g, ''));
  const isM = (ch: string): boolean => /[\u064b-\u065f\u0670]/.test(ch),
    isL = (ch: string): boolean => /[\u0621-\u064a\u0671]/.test(ch);
  const Ls: ArLetter[] = [];
  let i = 0;
  while (i < cs.length) {
    const c0 = cs[i] ?? '';
    if (isL(c0)) {
      const marks = new Set<string>();
      let j = i + 1;
      while (j < cs.length && isM(cs[j] ?? '')) marks.add(cs[j++] ?? '');
      Ls.push({ ch: c0, m: marks });
      i = j;
    } else {
      Ls.push({ raw: c0 });
      i++;
    }
  }
  let s = '';
  Ls.forEach((l, k) => {
    // the article: ال- is «al-», with the sun letters «aṭ-ṭ…» (the lām is assimilated and the next letter carries a šadda)
    const n1 = Ls[k + 1],
      n2 = Ls[k + 2],
      p0 = Ls[k - 1],
      st = !p0 || p0.raw != null;
    if (
      st &&
      (l.ch === '\u0627' || l.ch === '\u0671') &&
      !l.m?.size &&
      n1 &&
      n1.ch === '\u0644' &&
      [...(n1.m || [])].every(x => x === '\u0652') &&
      n2 &&
      n2.ch
    ) {
      l.art = true;
      n1.skip = true;
      const sun = AR_C[n2.ch];
      if (n2.m?.has('\u0651') && sun != null) {
        n2.nodouble = true;
        l.sun = sun;
      }
    }
  });
  Ls.forEach((l, k) => {
    if (l.raw != null) {
      s += l.raw;
      return;
    }
    if (l.skip) return;
    if (l.art) {
      s += 'a' + (l.sun ? l.sun + '-' : 'l-');
      return;
    }
    const ch = String(l.ch),
      m = l.m || new Set<string>(),
      prev = Ls[k - 1],
      next = Ls[k + 1],
      wordEnd = !next || next.raw != null;
    const has = (x: string): boolean => m.has(x),
      pm = prev?.m;
    let c: string;
    if (ch === '\u0627' || ch === '\u0671') {
      if (pm && pm.has('\u064e')) s = s.replace(/a$/, 'ā');
      return;
    }
    if (ch === '\u0648' || ch === '\u064a') {
      const longV = pm && !m.size && ((ch === '\u0648' && pm.has('\u064f')) || (ch === '\u064a' && pm.has('\u0650')));
      if (longV) {
        s = s.replace(/[ui]$/, ch === '\u0648' ? 'ū' : 'ī');
        return;
      }
      if (pm && !m.size && ((ch === '\u0648' && pm.has('\u064e')) || (ch === '\u064a' && pm.has('\u064e')))) {
        s += ch === '\u0648' ? 'w' : 'y';
        return;
      }
      c = ch === '\u0648' ? 'w' : 'y';
    } else c = AR_C[ch] ?? '';
    if (ch === '\u0629') c = wordEnd && !m.size ? '' : 't';
    if (ch === '\u0649') {
      s = s.replace(/a$/, '');
      s += 'ā';
      return;
    }
    if (has('\u0651') && !l.nodouble) {
      if (ch === '\u064a' && wordEnd) {
        s = s.replace(/i$/, '') + 'ī';
        return;
      }
      c += c;
    }
    s += c;
    if (has('\u064e')) s += 'a';
    else if (has('\u064f')) s += 'u';
    else if (has('\u0650')) s += 'i';
    if (has('\u064b')) s += 'an';
    if (has('\u064c')) s += 'un';
    if (has('\u064d')) s += 'in';
    if (has('\u0670')) s += 'ā';
  });
  return s;
}
/** The romanization of a word of text in a course language without a stored one: ar, he (by rules; the stored romanization of a lexeme always wins), else null. */
export const romanize = (code: string, text: unknown): string | null =>
  code === 'he' ? romanizeHe(text) : code === 'ar' ? romanizeAr(text) : null;
/** What the voice is given: Hebrew without niqqud and cantillation (the browsers' Hebrew voices then read only the punctuation); the rest as stored. */
export const speechText = (_C: Course | null | undefined, code: string, text: unknown): string => {
  let t = nfc(text).replace(/\s+/g, ' ').trim();
  if (code === 'he') t = t.replace(/[\u0591-\u05C7]/g, '');
  return t;
};
/** The fallback for a voice that fails on vowel marks: Arabic without harakat too. */
export const speechPlain = (C: Course | null | undefined, code: string, text: unknown): string =>
  speechText(C, code, text).replace(code === 'ar' ? /[\u064B-\u065F\u0670\u0640]/g : /$^/, '');

/* ---------- what the device can do (the UI sets it; in Node everything is assumed possible) ---------- */
/** listen / recognize: true, or {code: true} per language; noListen / noSpeak: the device has no voice / no microphone. */
export interface SpeechCaps {
  listen?: boolean | Readonly<Record<string, boolean>>;
  recognize?: boolean | Readonly<Record<string, boolean>>;
  noListen?: boolean;
  noSpeak?: boolean;
  [k: string]: unknown;
}
let SPEECH_CAPS: SpeechCaps | null = null;
export function setSpeechCaps(caps?: SpeechCaps | null): SpeechCaps | null {
  SPEECH_CAPS = caps || null;
  return SPEECH_CAPS;
}
export const getSpeechCaps = (): SpeechCaps | null => SPEECH_CAPS;
const spCap = (v: unknown, code: string): boolean =>
  v === undefined || v === true || (!!v && typeof v === 'object' && !!(v as Record<string, unknown>)[code]);
const spCanListen = (caps: SpeechCaps | null | undefined, code: string): boolean => !caps || (!caps.noListen && spCap(caps.listen, code));
const spCanSpeak = (caps: SpeechCaps | null | undefined): boolean => !caps || !caps.noSpeak;
const spCanRecognize = (caps: SpeechCaps | null | undefined, code: string): boolean => !caps || spCap(caps.recognize, code);

/* ---------- sounds alike? (never a homophone as a wrong option) ---------- */
const spDeSound = (w: unknown): string =>
  nfc(w)
    .toLowerCase()
    .replace(/ß/g, 's')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/dt/g, 't')
    .replace(/ck/g, 'k')
    .replace(/tz/g, 'z')
    .replace(/v/g, 'f')
    .replace(/äu/g, 'eu')
    .replace(/ai/g, 'ei')
    .replace(/ä/g, 'e')
    .replace(/ie/g, 'i')
    .replace(/([aeiouöü])h/g, '$1')
    .replace(/([aeiouöü])\1/g, '$1')
    .replace(/([b-df-hj-np-tv-zß])\1/g, '$1')
    .replace(/d\b/g, 't')
    .replace(/b\b/g, 'p')
    .replace(/g\b/g, 'k')
    .replace(/[^\p{L}]+/gu, '');
/** per language index: lexeme → its sound key (computed once), and sound key → lexemes */
const SP_SOUND = new WeakMap<CourseLang, { keys: Map<string, string>; by?: Map<string, string[]> }>();
/** A key equal for words that sound the same: zh the pinyin with its tones, ar / he the transliteration, German a sound key, else the plain word. */
export function soundKey(C: Course, code: string, lexId: string): string {
  const X = C.lang[code] as CourseLang;
  let m = SP_SOUND.get(X);
  if (!m) {
    m = { keys: new Map() };
    SP_SOUND.set(X, m);
  }
  let key = m.keys.get(lexId);
  if (key === undefined) {
    key = spSoundKey(C, code, lexId);
    m.keys.set(lexId, key);
  }
  return key;
}
function spSoundKey(C: Course, code: string, lexId: string): string {
  const X = C.lang[code] as CourseLang,
    lx = X.lex[lexId];
  if (!lx) return '';
  if (lx.pinyin)
    return nfc(lx.pinyin)
      .toLowerCase()
      .replace(/[\s'·-]+/g, '');
  if (lx.translit)
    return nfc(lx.translit)
      .toLowerCase()
      .replace(/[\s'’ʼ·-]+/g, '');
  if (code === 'de' || X.language.capitalizeFirst) return spDeSound(lx.lemma);
  return stripMarks(code, nfc(lx.lemma)).toLowerCase();
}
/** Other words of the course that sound like this one. */
export function homophones(C: Course, code: string, lexId: string): string[] {
  const X = C.lang[code] as CourseLang,
    k = soundKey(C, code, lexId),
    m = SP_SOUND.get(X) as { keys: Map<string, string>; by?: Map<string, string[]> };
  let by = m.by;
  if (!by) {
    by = new Map();
    for (const id of Object.keys(X.lex)) {
      const key = soundKey(C, code, id);
      by.set(key, [...(by.get(key) || []), id]);
    }
    m.by = by;
  }
  return (by.get(k) || []).filter(id => id !== lexId);
}

/* ---------- Chinese: the tone of each syllable as it is said ---------- */
export interface SpokenTones {
  chars: string[];
  bases: string[];
  written: number[];
  spoken: number[];
  sure: boolean[];
}
/** A word's tones: {chars, bases, written, spoken, sure: [bool per syllable]} — or null (not all Han, several readings, no pinyin). */
export function spokenTones(C: Course, code: string, lexId: string): SpokenTones | null {
  const lx = C.lang[code]?.lex[lexId];
  if (!lx || !lx.pinyin) return null;
  const chars = codePoints(nfc(lx.lemma)),
    syl = pinyinSplit(lx.pinyin);
  if (!chars.length || chars.some(ch => !isHan(ch)) || syl.length !== chars.length) return null;
  const rd = lx.readings ?? lx.features?.readings;
  if (Array.isArray(rd) && rd.length > 1) return null; // 多音字: the voice may read another reading
  const parsed = syl.map(pinyinTone);
  const ok = parsed.filter((p): p is [string, number] => typeof p !== 'string');
  if (ok.length !== parsed.length) return null;
  const bases = ok.map(p => p[0]),
    written = ok.map(p => p[1]);
  let base = written.slice(),
    stored = false;
  const ts = lx.toneSandhi ?? lx.features?.toneSandhi;
  if (typeof ts === 'string') {
    const sp = pinyinSplit(ts).map(pinyinTone);
    const spOk = sp.filter((p): p is [string, number] => typeof p !== 'string');
    if (sp.length === chars.length && spOk.length === sp.length && spOk.every((p, i) => p[0] === bases[i])) {
      base = spOk.map(p => p[1]);
      stored = true;
    }
  }
  const sand = toneSandhi(chars, base),
    spoken = sand || base;
  const threes = base.filter(t => t === 3).length,
    rule33 = threes === 2 && chars.length <= 3; // the only 3 + 3 case toneSandhi decides
  const sure = chars.map((ch, i) => {
    if (chars.length > 1 && ch === '一' && !stored) return false; // 一 changes by its use: only with the stored spoken form (不 has a sure rule)
    if (base[i] === 3 && (base[i + 1] === 3 || base[i - 1] === 3) && !rule33) return false; // longer runs of third tones: depends on the phrasing
    if (threes >= 3 && base[i] === 3) return false;
    return true;
  });
  return { chars, bases, written, spoken, sure };
}
const SP_TONE_NAME = lcLabels({ 1: 'lc.expl.tone.1', 2: 'lc.expl.tone.2', 3: 'lc.expl.tone.3', 4: 'lc.expl.tone.4', 5: 'lc.expl.tone.5' });
const toneName = (t: number | undefined): string | undefined => SP_TONE_NAME[String(t)];

/* ---------- the items (§6.8) ---------- */
export interface SpeechOptions {
  k?: Known;
  rng?: Rng;
  max?: number;
  /** the words to hear (default: every word known for reading) */
  words?: readonly string[] | undefined;
  /** the sentences to hear (default: D20's selection) */
  sentences?: readonly Selected[] | undefined;
  pos?: string | undefined;
  /** what the device can do (default: setSpeechCaps) */
  caps?: SpeechCaps | null | undefined;
  /** the grammar function the items count for */
  fn?: string | undefined;
  wordsOnly?: boolean;
  variants?: boolean;
  minWords?: number;
  maxWords?: number;
  /** only words known for writing */
  P?: boolean;
}
/** Words to hear: met words (≥ learning) with a meaning, the least known first, then shuffled within. */
function spWords(C: Course, code: string, k: Known, opts: SpeechOptions, rng: Rng): string[] {
  const X = C.lang[code] as CourseLang;
  const pool = (opts.words || [...k.R]).filter(id => {
    const lx = X.lex[id];
    return lx && (lx.senses || []).length && (!opts.pos || lx.pos === opts.pos) && (!opts.P || k.P.has(id));
  });
  return shuffled(pool, rng);
}
/** Sentences to hear: D20 (≤ ⌈30 %⌉ unknown words), short enough, fewest unknown first. */
function spSentences(C: Course, code: string, k: Known, opts: SpeechOptions): readonly Selected[] {
  const ss =
    opts.sentences ||
    selectSentences(C, code, { known: k.R, maxUnknown: 'auto', ...(opts.variants !== undefined ? { variants: opts.variants } : {}) });
  return ss.filter(s => (s.nwords || 0) >= (opts.minWords || 2) && (s.nwords || 0) <= (opts.maxWords || 8) && s.text);
}
const spUnknownOf = (s: Selected): string[] => s.unknown; // every sentence here comes from selectSentences or the bank (its unknown words set)
/** Items of one type for one language → [item]. opts: {k, rng, max, words, sentences, pos, caps (default: setSpeechCaps), fn}. */
export function speechItems(C: Course, L: Learner, code: string, type: string, opts: SpeechOptions = {}): ExerciseItem[] {
  const X = C.lang[code];
  if (!X) return [];
  const caps = opts.caps !== undefined ? opts.caps : SPEECH_CAPS,
    rng = opts.rng || Math.random,
    k = opts.k || known(C, L, code),
    max = opts.max ?? 8,
    out: ExerciseItem[] = [];
  const fn = opts.fn ? { fn: opts.fn } : {};
  const listen = spCanListen(caps, code);
  if (['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing'].includes(type) && !listen) return [];
  if ((type === 'shadowing' || type === 'speak') && !spCanSpeak(caps)) return [];
  const lexOf = (id: string): CourseLang['lex'][string] => X.lex[id] as CourseLang['lex'][string];
  const met = Object.keys(X.lex).filter(id => rank(k.state[id]) >= rank('seen') && (lexOf(id).senses || []).length);
  if (type === 'listen_pick') {
    const words = spWords(C, code, k, opts, rng);
    words.forEach((id, i) => {
      if (out.length >= max) return;
      const lx = lexOf(id),
        key = soundKey(C, code, id),
        mine = new Set(lx.senses || []),
        g = glossOf(C, code, id);
      const others = met.filter(
        o =>
          o !== id &&
          soundKey(C, code, o) !== key &&
          !(lexOf(o).senses || []).some(s => mine.has(s)) &&
          nfc(lexOf(o).lemma) !== nfc(lx.lemma),
      );
      if (i % 2 === 0) {
        // hear_word: choose the written word — the same part of speech and a similar sound first
        const near = (o: string): number => (lexOf(o).pos === lx.pos ? 0 : 2) + (soundKey(C, code, o)[0] === key[0] ? 0 : 1) + rng();
        const wrong = uniqStr(others.sort((a, b) => near(a) - near(b)).map(o => nfc(lexOf(o).lemma))).slice(0, 3);
        if (wrong.length >= 2)
          out.push({
            type: 'listen_pick',
            kind: 'hear_word',
            lang: code,
            lex: id,
            say: lx.lemma,
            ask: lcU('lc.ui.ask.listenWord'),
            options: shuffled([nfc(lx.lemma), ...wrong], rng),
            answer: nfc(lx.lemma),
            why: `${lx.lemma} — ${g}`,
            track: 'r',
            ...fn,
          });
      } else {
        // hear_meaning: choose what it means (no meaning of a word that sounds the same)
        const same = new Set(homophones(C, code, id).map(o => glossOf(C, code, o)));
        const wrong = uniqStr(shuffled(others, rng).map(o => glossOf(C, code, o)))
          .filter(x => x && x !== g && !same.has(x))
          .slice(0, 3);
        if (wrong.length >= 2)
          out.push({
            type: 'listen_pick',
            kind: 'hear_meaning',
            lang: code,
            lex: id,
            say: lx.lemma,
            ask: lcU('lc.ui.ask.listenMeaning'),
            options: shuffled([g, ...wrong], rng),
            answer: g,
            why: `${lx.lemma} — ${g}`,
            track: 'r',
            ...fn,
          });
      }
    });
  } else if (type === 'listen_tone') {
    if (code !== 'zh' && X.language.romanization !== 'pinyin') return [];
    for (const id of spWords(C, code, k, opts, rng)) {
      if (out.length >= max) break;
      const t = spokenTones(C, code, id);
      if (!t) continue;
      const ats = t.chars.map((_, i) => i).filter(i => t.sure[i]);
      if (!ats.length) continue;
      const changed = ats.filter(i => t.spoken[i] !== t.written[i]),
        at = (changed.length ? changed[0] : ats[Math.floor(rng() * ats.length)]) ?? 0;
      const lx = lexOf(id),
        said = t.bases.map((b, i) => withTone(b, t.spoken[i] ?? 0)).join(' ');
      const sp = t.spoken[at],
        wr = t.written[at];
      out.push({
        type: 'listen_tone',
        kind: 'tone',
        lang: code,
        lex: id,
        say: lx.lemma,
        chars: t.chars,
        at,
        gloss: glossOf(C, code, id),
        ask: lcU('lc.ui.ask.listenTone', { ch: t.chars[at], at: at + 1, n: t.chars.length }),
        options: ['1', '2', '3', '4', '5'],
        answer: String(sp),
        written: String(wr),
        why:
          sp !== wr
            ? lcX('lc.expl.toneChanged', { word: lx.lemma, said, pinyin: lx.pinyin, ch: t.chars[at], from: toneName(wr), to: toneName(sp) })
            : lcX('lc.expl.toneSaid', { word: lx.lemma, said, ch: t.chars[at], tone: toneName(sp) }),
        track: 'r',
        ...fn,
      });
    }
  } else if (type === 'dictation') {
    const words = spWords(C, code, k, opts, rng).sort((a, b) => (k.P.has(b) ? 1 : 0) - (k.P.has(a) ? 1 : 0)),
      ss = opts.wordsOnly ? [] : shuffled(spSentences(C, code, k, opts), rng);
    const hintAll = code === 'zh' || X.language.tokenJoin === 'none';
    for (let i = 0; out.length < max && (i < words.length || i < ss.length); i++) {
      const id = words[i],
        s = ss[i];
      if (id !== undefined && (i % 2 === 0 || !ss.length || opts.wordsOnly)) {
        const lx = lexOf(id);
        out.push({
          type: 'dictation',
          kind: 'word',
          lang: code,
          lex: id,
          say: lx.lemma,
          hint: glossOf(C, code, id),
          answer: nfc(lx.lemma),
          track: 'p',
          ...fn,
        });
      } else if (s && !opts.wordsOnly) {
        out.push({
          type: 'dictation',
          kind: 'sentence',
          lang: code,
          sentence: s.id,
          say: s.text,
          hint: hintAll ? s.gloss : null,
          gloss: s.gloss,
          answer: s.text,
          unknown: spUnknownOf(s),
          ...fn,
        });
      }
    }
  } else if (type === 'listen_meaning') {
    const all = selectSentences(C, code, { known: k.R, maxUnknown: 'auto' });
    const ck = new Map<string, string>(),
      conceptKey = (o: Sentence): string => {
        let v = ck.get(o.id);
        if (v === undefined) {
          v = o.req
            .map(l => (X.lex[l]?.senses || [])[0] || l)
            .sort()
            .join('|');
          ck.set(o.id, v);
        }
        return v;
      };
    for (const s of shuffled(spSentences(C, code, k, { ...opts, maxWords: opts.maxWords || 10 }), rng)) {
      if (out.length >= max) break;
      const key = conceptKey(s),
        others = shuffled(
          all.filter(o => o.id !== s.id && o.gloss !== s.gloss && conceptKey(o) !== key),
          rng,
        );
      const near = others.filter(o => o.req.some(l => s.req.includes(l))),
        wrong = uniqStr([...near, ...others].map(o => o.gloss))
          .filter(x => x !== s.gloss)
          .slice(0, 3);
      if (wrong.length < 2) continue;
      out.push({
        type: 'listen_meaning',
        kind: 'hear_sentence',
        lang: code,
        sentence: s.id,
        say: s.text,
        ask: lcU('lc.ui.ask.listenMeaning'),
        options: shuffled([s.gloss, ...wrong], rng),
        answer: s.gloss,
        why: s.gloss,
        unknown: spUnknownOf(s),
        ...fn,
      });
    }
  } else if (type === 'shadowing' || type === 'speak') {
    const recog = type === 'speak' && spCanRecognize(caps, code),
      as = type === 'speak' && !recog ? 'shadowing' : type;
    if (as === 'shadowing' && !listen) return [];
    const from = as !== type ? { from: type } : {};
    const words = spWords(C, code, k, opts, rng),
      ss = shuffled(spSentences(C, code, k, { ...opts, maxWords: opts.maxWords || 10 }), rng);
    for (let i = 0; out.length < max && (i < words.length || i < ss.length); i++) {
      const id = words[i],
        s = ss[i];
      const useWord = id !== undefined && (i % 2 === 0 || !ss.length || opts.wordsOnly);
      if (useWord) {
        const lx = lexOf(id),
          mode = type === 'speak' && k.P.has(id) && i % 4 === 2 ? 'produce' : 'read';
        out.push({
          type: as,
          kind: 'word',
          lang: code,
          lex: id,
          say: lx.lemma,
          gloss: glossOf(C, code, id),
          mode,
          track: 'p',
          ...from,
          ...fn,
        });
      } else if (s && !opts.wordsOnly) {
        out.push({
          type: as,
          kind: 'sentence',
          lang: code,
          sentence: s.id,
          say: s.text,
          gloss: s.gloss,
          mode: 'read',
          unknown: spUnknownOf(s),
          ...from,
          ...fn,
        });
      }
    }
  }
  return out;
}

/* ---------- checking what was typed or said ---------- */
/** An item of this section as the checks read it. */
export interface SpeechItem {
  type?: string;
  kind?: string;
  lang?: string;
  lex?: string;
  sentence?: string;
  [k: string]: unknown;
}
export interface DictationCheck {
  ok: boolean;
  how: 'exact' | 'variant' | null;
  diff?: LetterDiffPart[];
  notes?: string[];
  [k: string]: unknown;
}
/** A dictation answer → {ok, how, diff?, notes?}: a word by checkTyped (P4), a sentence by typedAnswer (P7) against that sentence only. */
export function checkDictation(C: Course, code: string, item: SpeechItem, text: unknown): DictationCheck {
  if (item.kind === 'word') {
    const r = checkTyped(C, code, String(item.lex), text);
    return { ...r, how: r.ok ? 'exact' : null };
  }
  const s = C.lang[code]?.sentenceById[String(item.sentence)];
  if (!s) return { ok: false, how: null };
  const r = typedAnswer(C, code, { ...s, alts: [] }, text, []);
  return { ...r, diff: r.ok ? [] : letterDiff(s.text, nfc(textOf(text || '').trim())) };
}
/** Spoken text, folded: no punctuation, no vowel marks, no case; Arabic hamza seats / ى / ة / tatweel and Hebrew maqaf folded. */
export function spokenFold(code: string, t: unknown): string {
  let x = nfc(t)
    .replace(/[\u0640]/g, '')
    .replace(/[\u05be]/g, ' ')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  x = stripMarks(code, x).toLowerCase();
  if (code === 'ar')
    x = x
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064a')
      .replace(/\u0629/g, '\u0647')
      .replace(/[\u0624\u0626]/g, '\u0621');
  return x;
}
/** Digits in a transcript → the course's number words (recognizers often write 3 for drei / 三). */
function spNumbers(C: Course, code: string, t: string): string[] {
  if (!/\d/.test(t)) return [t];
  const outs: string[] = [];
  for (const g of ['MASC', 'FEM']) {
    const missed: string[] = [];
    const r = t.replace(/\d+/g, m => {
      const w = numberWord(C, code, +m, { gender: g });
      if (!w) {
        missed.push(m);
        return m;
      }
      return w.text;
    });
    if (!missed.length) outs.push(r);
  }
  return uniqStr([t, ...outs]);
}
interface StoredWord {
  t: string;
  l: string | null;
  f: string | null;
}
/** Does one heard word stand for a stored word (lexeme l, cell f)? Spelled like it, or read as it by the form index. */
function spHeardIs(C: Course, code: string, w: string, k: StoredWord): boolean {
  if (spokenFold(code, w) === spokenFold(code, k.t)) return true;
  if (!k.l) return false;
  const X = C.lang[code] as CourseLang,
    tries = uniqStr([w, ...(X.language.capitalizeFirst ? [capFirst(w), w.toLowerCase()] : [])]);
  for (const x of tries) {
    const r = lookup(C, code, x),
      ms = r.parts ? r.parts[r.parts.length - 1]?.matches : r.matches;
    if ((ms || []).some(m => m.l === k.l && (!k.f || !m.f || canon(m.f) === canon(k.f)))) return true;
  }
  return false;
}
const spLexSound = (C: Course, code: string, l: string | null | undefined): string | null =>
  l && C.lang[code]?.lex[l] ? soundKey(C, code, l) : null;
export interface SpokenCheck {
  ok: boolean;
  heard: string;
  matched: boolean[];
  how: 'exact' | 'sound' | 'words' | null;
}
/** What the browser heard (its alternatives) against the stored word or sentence → {ok, heard, matched: [bool per stored word], how}. */
export function checkSpoken(C: Course, code: string, item: SpeechItem, alternatives: unknown): SpokenCheck {
  const X = C.lang[code] as CourseLang,
    alts = uniqStr(
      (Array.isArray(alternatives) ? (alternatives as unknown[]) : [alternatives])
        .filter(a => a && textOf(a).trim())
        .flatMap(a => spNumbers(C, code, textOf(a))),
    );
  const s = item.kind === 'sentence' ? X.sentenceById[String(item.sentence)] : null,
    lx = item.lex ? X.lex[item.lex] : null;
  const lastPart = (k: Token): Partial<Token> => (k.parts || []).filter(p => p.l).slice(-1)[0] || {};
  const stored: StoredWord[] = s
    ? (s.tokens || [])
        .filter(k => !k.p)
        .map(k => ({ t: k.t, l: k.l || lastPart(k).l || null, f: k.l ? k.f || null : lastPart(k).f || null }))
    : lx
      ? [{ t: lx.lemma, l: lx.id, f: null }]
      : [];
  if (!stored.length || !alts.length) return { ok: false, heard: alts[0] || '', matched: stored.map(() => false), how: null };
  const forms = lx
    ? uniqStr([lx.lemma, ...Object.values(lx.forms || {}), ...(lx.alts || []), ...(lx.trad ? [lx.trad] : [])].map(f => spokenFold(code, f)))
    : [];
  let best: SpokenCheck & { score: number } = { ok: false, heard: String(alts[0]), matched: stored.map(() => false), how: null, score: -1 };
  for (const a of alts) {
    let r: Omit<SpokenCheck, 'heard'>;
    if (X.language.tokenJoin === 'none') {
      // Chinese: the same characters, or the same syllables with the same tones
      const whole = spokenFold(code, a).replace(/\s+/g, ''),
        want = s ? spokenFold(code, s.text).replace(/\s+/g, '') : null;
      if (s ? whole === want : forms.includes(whole)) r = { ok: true, matched: stored.map(() => true), how: 'exact' };
      else {
        const toks = tokenize(C, code, a).filter(k => !k.p),
          heardKey = toks.map(k => (k.unknown ? '?' : spLexSound(C, code, k.matches[0]?.l) || '?')).join('');
        const wantKey = stored.map(k => spLexSound(C, code, k.l) || spokenFold(code, k.t)).join('');
        const ok = !heardKey.includes('?') && heardKey === wantKey;
        r = { ok, matched: stored.map(k => ok || whole.includes(spokenFold(code, k.t))), how: ok ? 'sound' : null };
      }
    } else {
      const heard = spokenFold(code, a).split(' ').filter(Boolean),
        raw = nfc(a)
          .replace(/[\p{P}\p{S}]+/gu, ' ')
          .split(/\s+/)
          .filter(Boolean);
      if (lx) {
        // one word (a German noun may come with its article)
        const s0 = stored[0] as StoredWord;
        const hit =
          raw.some(w => forms.includes(spokenFold(code, w)) || spHeardIs(C, code, w, { ...s0, f: null })) ||
          forms.includes(heard.join(' '));
        const ok = hit && heard.length <= lx.lemma.split(' ').length + 1;
        r = { ok, matched: [ok], how: ok ? 'exact' : null };
      } else {
        // a stored token may be several words ("nach Hause", "Nächste Woche", "E-Mail"): it takes as many heard words as it has
        let at = 0;
        const matched = stored.map(k => {
          const n = Math.max(1, spokenFold(code, k.t).split(' ').filter(Boolean).length),
            w = raw.slice(at, at + n);
          at += n;
          return w.length === n && spHeardIs(C, code, w.join(' '), k);
        });
        const ok = at === raw.length && matched.every(Boolean);
        r = { ok, matched, how: ok ? (spokenFold(code, a) === spokenFold(code, s?.text) ? 'exact' : 'words') : null };
      }
    }
    const score = r.matched.filter(Boolean).length + (r.ok ? 1000 : 0);
    if (score > best.score) best = { ...r, heard: a, score };
    if (r.ok) break;
  }
  const result: Partial<typeof best> = best;
  delete result.score;
  return result as SpokenCheck;
}

/* ---------- recording an answer, the session ---------- */
/** An answer → reviews (§6.8): listen_pick / listen_tone → R; a word dictated or said right → P; a sentence typed / said right → P of its known words. */
export function speechRecord(C: Course, L: Learner, item: SpeechItem, ok: boolean, day: number): [string, string, Grade][] {
  const code = String(item.lang),
    X = C.lang[code];
  if (!X) return [];
  const done: [string, string, Grade][] = [],
    k = known(C, L, code),
    met = (id: string): boolean => rank(k.state[id]) >= rank('seen');
  const rev = (id: string | undefined, tr: string, g: Grade): void => {
    if (id !== undefined && X.lex[id] && met(id)) {
      review(C, L, code, id, tr, g, day);
      done.push([id, tr, g]);
    }
  };
  if (item.type === 'listen_pick' || item.type === 'listen_tone') rev(item.lex, 'r', ok ? 'good' : 'again');
  else if (item.type === 'dictation' && item.kind === 'word') rev(item.lex, 'p', ok ? 'good' : 'again');
  else if (item.type === 'speak' && item.kind === 'word' && ok) rev(item.lex, 'p', 'good');
  else if ((item.type === 'dictation' || item.type === 'speak') && item.kind === 'sentence' && ok) {
    const s = X.sentenceById[String(item.sentence)];
    for (const l of s?.req || []) if (k.R.has(l)) rev(l, 'p', 'good');
  }
  return done;
}
/** The session's listening and speaking step (§7.5 step 6): one listening item and one speaking item, in today's languages that can be heard. */
export function speechPlan(
  C: Course,
  L: Learner,
  o: { day?: number; languages?: readonly string[] | null; n?: number; caps?: SpeechCaps | null; rng?: Rng | null } = {},
): ExerciseItem[] {
  const day = o.day ?? 0,
    n = o.n ?? 2,
    caps = o.caps !== undefined ? o.caps : SPEECH_CAPS,
    rng = o.rng || seeded(day * 7919 + 13);
  const langs = (o.languages || L.settings.languages || C.languages).filter(c => C.lang[c] && spCanListen(caps, c));
  if (!langs.length || n < 1) return [];
  const out: ExerciseItem[] = [],
    LISTEN = ['listen_pick', 'listen_meaning', 'dictation'];
  for (let j = 0; j < langs.length && out.length < 1; j++) {
    const c = String(langs[(day + j) % langs.length]),
      k = known(C, L, c);
    for (let t = 0; t < LISTEN.length && out.length < 1; t++) {
      const type = String(LISTEN[(day + t) % LISTEN.length]);
      const it = speechItems(C, L, c, type, { k, rng, max: 1, caps, wordsOnly: type === 'dictation' })[0];
      if (it) out.push(it);
    }
  }
  if (n >= 2 && spCanSpeak(caps))
    for (let j = 0; j < langs.length && out.length < 2; j++) {
      const c = String(langs[(day + 1 + j) % langs.length]),
        it = speechItems(C, L, c, 'speak', { k: known(C, L, c), rng, max: 1, caps })[0];
      if (it) out.push(it);
    }
  return out.slice(0, n);
}
const BANK_SPEECH = ['dictation', 'listen_meaning', 'shadowing', 'speak'];
registerGenerators(
  Object.fromEntries(
    SPEECH_TYPES.map(type => [
      type,
      (ctx: GenContext) =>
        speechItems(ctx.C, ctx.L, ctx.code, type, {
          k: ctx.k,
          rng: ctx.rng,
          max: ctx.max,
          fn: ctx.fid,
          words: ctx.gen.lemmas || (BANK_SPEECH.includes(type) ? [] : undefined),
          pos: ctx.gen.pos,
          sentences: BANK_SPEECH.includes(type) && !ctx.gen.lemmas ? ctx.bank() : undefined,
          wordsOnly: !!ctx.gen.lemmas,
        }),
    ]),
  ),
);
