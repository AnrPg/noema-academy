/**
 * Reading help for the foreign scripts (docs/LANGUAGE_RULES.md D23, D24; docs/LANGUAGES.md §5.5): the line in Latin letters
 * under a word (transliteration, pinyin), the vowel marks shown fully, fading as words become known, or not at all, and the
 * learner's switches for both. Moved from engine/lang/00_base.js (romanTok, wantRoman, hasTranslit, setTranslit, wordView's
 * help line) and 90_script.js (markPref, shownMarks, needTranslit). Pure: no port is needed (nothing leaves the course and
 * the learner); the switches return the change of the course's settings (the runtime's UI.prefs), which the caller stores.
 *
 *  • on(prefs) · toggle(on) → the settings' change · has(C, langs) — the lesson's Aa· switch (D23)
 *  • needs(C, L, code) — always shown until the letters are known (§5.5) · wants(C, L, prefs, code)
 *  • roman(C, code, text, lexId) — the stored romanization of the lexeme first, pinyin for Chinese, else by rules (D24)
 *  • help(C, L, prefs, code, text, lexId) — the line under a word, or null
 *  • markPref(prefs, code) · setMarks(prefs, code, level) · shown(C, L, prefs, code, text, lexId?, force?) · plain(…)
 */
import { textOf } from '../../../kernel/text.ts';
import type * as LangApi from '../domain/lang-api.ts';
import type { Course, Learner } from '../domain/lang-types.ts';

/** What this uses of the language runtime (window.NoemaLang). */
export type TranslitCore = Pick<
  typeof LangApi,
  'needsTranslit' | 'romanize' | 'nfc' | 'stripMarks' | 'markLevel' | 'textMarkLevel' | 'fadeMarks'
>;

/** The reading-help settings of the course (the runtime's UI.prefs). */
export interface TranslitPrefs {
  readonly translit?: boolean;
  readonly pinyin?: boolean;
  /** false: no vowel marks anywhere */
  readonly marks?: boolean;
  readonly markLevel?: Readonly<Record<string, string>>;
}

export type MarkPref = 'full' | 'fading' | 'none';

/** The line under a word: its text and the language tag it is written in. */
export interface ReadingHelp {
  readonly text: string;
  readonly lang: string;
}

export interface TranslitService {
  on(prefs: TranslitPrefs | null | undefined): boolean;
  toggle(on: boolean): Pick<TranslitPrefs, 'translit' | 'pinyin'>;
  has(C: Course, langs: readonly string[]): boolean;
  needs(C: Course, L: Learner, code: string): boolean;
  wants(C: Course, L: Learner, prefs: TranslitPrefs | null | undefined, code: string): boolean;
  roman(C: Course, code: string, text: unknown, lexId?: string | null): string | null;
  help(
    C: Course,
    L: Learner,
    prefs: TranslitPrefs | null | undefined,
    code: string,
    text: unknown,
    lexId: string | null | undefined,
  ): ReadingHelp | null;
  markPref(prefs: TranslitPrefs | null | undefined, code: string): MarkPref;
  setMarks(prefs: TranslitPrefs | null | undefined, code: string, level: MarkPref): Pick<TranslitPrefs, 'markLevel'>;
  shown(
    C: Course,
    L: Learner,
    prefs: TranslitPrefs | null | undefined,
    code: string,
    text: string,
    lexId?: string | null,
    force?: string | null,
  ): string;
  /** a text without its marks when the learner turned them off (the drills' tiles and slots) */
  plain(C: Course, prefs: TranslitPrefs | null | undefined, code: string, text: string): string;
}

const MARKS = new Set<string>(['full', 'fading', 'none']);

export function translitService(d: { readonly core: () => TranslitCore }): TranslitService {
  const needs = (C: Course, L: Learner, code: string): boolean => {
    const N = d.core(); // the runtime not loaded is a fault of the caller: it is not hidden here
    try {
      return N.needsTranslit(C, L, code);
    } catch (e) {
      // a language the course does not have (the runtime's TypeError "unknown language …"): its letters are not a stage
      if (e instanceof TypeError && e.message.startsWith('unknown language')) return false;
      throw e;
    }
  };
  const on = (prefs: TranslitPrefs | null | undefined): boolean => prefs?.translit !== false;
  const wants = (C: Course, L: Learner, prefs: TranslitPrefs | null | undefined, code: string): boolean => on(prefs) || needs(C, L, code);

  function roman(C: Course, code: string, text: unknown, lexId?: string | null): string | null {
    const N = d.core(),
      X = C.lang[code],
      lj = X?.language;
    if (!X || !lj || lj.script === 'Latn' || !lj.romanization) return null;
    const lx = lexId ? X.lex[lexId] : undefined,
      nt = N.nfc(text == null ? '' : textOf(text));
    if (lx && code === 'zh') return typeof lx.pinyin === 'string' && lx.pinyin ? lx.pinyin.replace(/\s+/g, '') : null;
    const tr = typeof lx?.translit === 'string' && lx.translit ? lx.translit : null;
    if (lx && tr && (N.nfc(lx.lemma || '') === nt || (!/\p{M}/u.test(nt) && N.stripMarks(code, lx.lemma || '') === nt))) return tr; // the lemma, or its plain spelling
    return N.romanize(code, nt) || tr || null;
  }

  function markPref(prefs: TranslitPrefs | null | undefined, code: string): MarkPref {
    if (prefs?.marks === false) return 'none';
    const v = prefs?.markLevel?.[code] ?? 'full';
    return MARKS.has(v) ? (v as MarkPref) : 'full';
  }

  return {
    on,
    toggle: v => ({ translit: v, pinyin: v }),
    has: (C, langs) => langs.some(c => C.lang[c]?.language.script !== 'Latn' && !!C.lang[c]?.language.romanization),
    needs,
    wants,
    roman,
    help(C, L, prefs, code, text, lexId) {
      const X = C.lang[code],
        lx = lexId ? X?.lex[lexId] : undefined;
      if (!X || !lx) return null;
      const t = text == null ? '' : textOf(text);
      if (code === 'zh')
        return prefs?.pinyin !== false && typeof lx.pinyin === 'string' && lx.pinyin && t === lx.lemma
          ? { text: lx.pinyin.replace(/\s+/g, ''), lang: 'zh-Latn-pinyin' }
          : null;
      if (!wants(C, L, prefs, code)) return null; // always until the letters are known (§5.5)
      const r = roman(C, code, t, lx.id);
      return r ? { text: r, lang: 'und-Latn' } : null;
    },
    markPref,
    setMarks: (prefs, code, level) => ({ markLevel: { ...(prefs?.markLevel ?? {}), [code]: level } }),
    shown(C, L, prefs, code, text, lexId, force) {
      const N = d.core(),
        X = C.lang[code];
      if (!X?.language.vowelMarks || force === 'full') return text;
      const pref = markPref(prefs, code);
      if (pref === 'full') return text;
      if (pref === 'none') return N.stripMarks(code, text);
      const lv = lexId ? N.markLevel(C, L, code, lexId, pref) : N.textMarkLevel(C, L, code, text, pref);
      return textOf(N.fadeMarks(code, text, lv));
    },
    plain: (C, prefs, code, text) => (C.lang[code]?.language.vowelMarks && prefs?.marks === false ? d.core().stripMarks(code, text) : text),
  };
}
