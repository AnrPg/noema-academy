/**
 * 🔤 Scripts and input (docs/LANGUAGES.md §5.5, §6.1, §8): what the script lane (#/script/<code>), the card of a letter or a
 * character, the introduction of a new letter, the script drills and the answer field in any script read and do. The
 * course's script module and the learner's script stage answer them (langcore: scriptModule, scriptState, scriptItems,
 * checkTyped, strokeMatch, pinyinCandidates …); every answer comes from the course files, never from the screen.
 */
import type { CourseLang, RailModel, WordPort } from './course.ts';
import type { ViewAct } from './views.ts';

/** A letter, a vowel mark or a character as a tile of the lane. */
export interface GlyphTile {
  readonly key: string;
  /** what is drawn: the letter, ◌ + a mark, the character */
  readonly shown: string;
  /** the line under it: the transliteration (letters) or the first reading (characters, pinyin) */
  readonly reading: string;
  /** the small line: its name (letters) or its first meaning (characters) */
  readonly sub: string;
  /** the learner's state of it (ready, seen, learning, known_r, known_p, mastered) and its words */
  readonly state: string;
  readonly stateLabel: string;
  readonly title: string;
}

/** A group of the lane (a group of letters, the characters of a lesson). */
export interface GlyphGroup {
  readonly id: string;
  readonly title: string;
  /** open now: the letters to learn */
  readonly open: boolean;
  /** not open and nothing learned yet: shown faint, "later" */
  readonly later: boolean;
  readonly known: number;
  readonly tiles: readonly GlyphTile[];
}

/** One drill of the lane: its type, its name and the frame's line icon. */
export interface ScriptDrillButton {
  readonly type: string;
  readonly sign: string;
  readonly label: string;
  readonly icon: string;
}

/** The 🔤 lane of a language. */
export interface ScriptLane {
  readonly lang: CourseLang;
  readonly dir: string;
  /** the rail of the languages (null: one language, or the frame's strip picks) */
  readonly rail: RailModel | null;
  /** what the lane is about: letters, characters, or spelling (a language in the Latin script) */
  readonly about: 'letters' | 'chars' | 'spelling';
  readonly drills: readonly ScriptDrillButton[];
  /** how the language is written (no script module: the Latin script, German) */
  readonly explanation: string | null;
  /** the stage meter and the groups (with a script module) */
  readonly stage: {
    readonly n: number;
    readonly of: number;
    readonly known: number;
    readonly total: number;
    readonly met: number;
    readonly complete: boolean;
    readonly pct: number;
    /** new letters ready to learn now (at most 6 at a time) */
    readonly fresh: number;
  } | null;
  readonly groups: readonly GlyphGroup[];
}

/** The card of a letter or a character. */
export interface GlyphCard {
  readonly key: string;
  readonly kind: 'letters' | 'chars';
  readonly lang: string;
  readonly dir: string;
  readonly title: string;
  readonly state: string;
  readonly stateLabel: string;
  readonly shown: string;
  /** the label of each line (translated) and its text */
  readonly facts: readonly { readonly label: string; readonly value: string }[];
  /** the four positional forms of a letter (ar) or its final form (he): [position, form] */
  readonly forms: readonly (readonly [string, string])[];
  /** the words of the course that hold it */
  readonly words: readonly { readonly lex: string; readonly lemma: string; readonly gloss: string }[];
  /** it can be traced (✍️) */
  readonly trace: boolean;
}

/** A new letter or vowel mark, shown before its first question. */
export interface GlyphIntro {
  readonly key: string;
  readonly lang: CourseLang;
  readonly dir: string;
  readonly mark: boolean;
  readonly shown: string;
  readonly name: string;
  readonly translit: string;
  readonly sound: string;
  readonly what: string;
  readonly forms: readonly (readonly [string, string])[];
  readonly note: string;
  /** letters that look like it: [letter, its name] */
  readonly lookalikes: readonly (readonly [string, string])[];
  /** the shortest word of the course with it */
  readonly example: { readonly lex: string; readonly lemma: string; readonly translit: string; readonly gloss: string } | null;
}

/**
 * A script exercise as langcore makes it (scriptItems: glyph_form, transliterate, vowelize, tone_mark, char_compose, trace,
 * spell) — data only; each type reads its own fields.
 */
export interface ScriptItem {
  readonly type: string;
  readonly kind?: string;
  readonly lang: string;
  readonly glyph?: string;
  readonly lex?: string;
  readonly track?: string;
  readonly ask?: string;
  readonly prompt: string;
  readonly promptAs?: string;
  readonly options?: readonly string[];
  readonly optionsAs?: string;
  readonly answer?: unknown;
  readonly why?: string;
  readonly letters?: readonly { readonly base: string; readonly marks: readonly string[]; readonly sep?: boolean }[] & readonly unknown[];
  readonly tiles?: readonly string[];
  readonly layout?: string;
  readonly reading?: string;
  readonly hint?: string;
  readonly palette?: readonly string[];
  readonly text?: string;
  readonly mode?: string;
  readonly chars?: readonly string[];
  readonly bases?: readonly string[];
  readonly written?: readonly number[];
  readonly also?: readonly string[];
  readonly concept?: string;
  readonly check?: string;
  readonly medians?: readonly (readonly (readonly [number, number])[])[];
  readonly [key: string]: unknown;
}

/** One step of a script run: a new letter's introduction, or a question. */
export type ScriptStep = { readonly intro: string; readonly item?: undefined } | { readonly item: ScriptItem; readonly intro?: undefined };

/** A drill behind the frame's Practice ▾: an action with a class of its own (the drill's type). */
export interface PracticeItem extends ViewAct {
  readonly cls?: string;
}

/** A typed answer compared letter by letter (langcore checkTyped / checkDictation). */
export interface TypedCheck {
  readonly ok: boolean;
  /** letter by letter (a sentence checked whole has none) */
  readonly diff?: readonly { readonly t: string; readonly op: string; readonly want?: string }[];
  readonly notes?: readonly string[];
  readonly how?: string;
}

/** The on-screen help of an answer field in language c. */
export type KeyboardModel =
  | { readonly kind: 'special'; readonly keys: readonly string[] }
  | {
      readonly kind: 'letters';
      /** shown (remembered per language) */
      readonly open: boolean;
      readonly rows: readonly (readonly { readonly key: string; readonly title: string }[])[];
      readonly marks: readonly { readonly key: string; readonly title: string }[];
      readonly punct: readonly string[];
    }
  | { readonly kind: 'pinyin' }
  | { readonly kind: 'none' };

/** What the answer field in any script reads (keyboards, pinyin input, umlauts). */
export interface TypingPort {
  /** the language's script as an input needs it */
  inputLang(code: string): { readonly name: string; readonly dir: string };
  keyboard(code: string): KeyboardModel;
  setKeyboardOpen(code: string, open: boolean): void;
  /** pinyin typed (tone numbers or marks) → its marks and the words and characters that fit, the known ones first */
  pinyin(
    code: string,
    raw: string,
  ): { readonly marks: string; readonly candidates: readonly { readonly text: string; readonly pinyin: string; readonly gloss: string }[] };
}

export interface ScriptPort extends WordPort, TypingPort {
  lane(code: string): ScriptLane | null;
  /** what a language's 🔤 lane is about (the button on the course's home names it) */
  about(code: string): ScriptLane['about'];
  language(code: string): CourseLang;
  card(code: string, key: string): GlyphCard | null;
  intro(code: string, key: string): GlyphIntro | null;
  /** the letter is met (the introduction's Got it) */
  introduce(code: string, key: string): void;
  /** the queue of a drill: up to 10 items of one type (null: mixed), or 'learn' the next letters; only: one letter */
  drill(code: string, type: string | null, only?: string | null): ScriptStep[];
  /** what the screen shows now (the tutor reads it) */
  current(c: { readonly kind: 'script'; readonly lang: string; readonly it?: ScriptItem; readonly intro?: string } | null): void;
  /** a script exercise answered: the letter / character and the word reviewed */
  record(item: ScriptItem, ok: boolean): void;
  /** stores the learner (now: at once) */
  save(now?: boolean): void;
  /** the run ends: back to the lane */
  stop(code: string): void;
  go(hash: string): void;
  /** the drills hidden behind the frame's Practice ▾ */
  practice(items: readonly PracticeItem[], label: string): Node;
  /** prose of language c with its foreign words (wordsIn) */
  inline(code: string, text: string): Node;
  /** the picture of a concept */
  picture(concept: string, cls: string): Node;
  /** the name of a letter or character of the module */
  glyphName(code: string, key: string): string;
  /** a vowel mark: its name and kind (vowel, or another sign that stacks) */
  markInfo(code: string, mark: string): { readonly name: string; readonly kind: string };
  checkTyped(code: string, lex: string, typed: string, forms?: readonly string[]): TypedCheck;
  nfc(s: string): string;
  /** pinyin with a tone number (ma3) → with its mark (mǎ) */
  toneMarks(syllable: string): string;
  /** a drawn stroke (box coordinates, y up) against a stroke median */
  strokeMatch(
    drawn: readonly (readonly [number, number])[],
    median: readonly (readonly [number, number])[],
  ): { readonly ok: boolean; readonly reversed: boolean };
  /** ⚙️ the vowel marks per language: full · fading · none */
  markLevels(): readonly {
    readonly code: string;
    readonly flag: string;
    readonly label: string;
    readonly name: string;
    readonly level: string;
  }[];
  setMarkLevel(code: string, level: string): void;
}
/** What ⚙️ the vowel marks (noema-lang-mark-levels) needs: the settings page draws it without the rest of the script port. */
export type MarkLevelsPort = Pick<ScriptPort, 'markLevels' | 'setMarkLevel'>;
