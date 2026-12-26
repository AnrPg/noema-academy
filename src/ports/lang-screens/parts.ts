/**
 * The parts of the course's screens that the adapter's models carry (a tile of a lesson, the notes of a place, a word of the
 * course, an exercise of a script or of speech …). The screens make them (src/ui/screens/languages/lang-parts.ts), with the
 * ports of the open course; the composition root hands the maker to the legacy adapter (src/composition/lang-activities-root.ts
 * → src/adapters/lang-legacy/index.ts), so the adapter never names a screen's element or its properties. Every part is an
 * element of the page: the views that hold it put it where it goes.
 */
import type { MarkLevelsPort, ScriptItem } from './script.ts';
import type { SpeechItem } from './speech.ts';
import type { DeepItem, NotesModel } from './words.ts';

/** Heard once when an exercise part is answered (its ok), before the answer bubbles on to the run. */
export type PartDone = (ok: boolean) => void;
/** A depth item's answer: a sorting item also gives each word's own result. */
export type DeepPartDone = (ok: boolean, perLex?: Readonly<Record<string, boolean>>) => void;

/** A foreign word or run as the learner should see it (the text shown already has the marks the learner reads). */
export interface WordPart {
  readonly code: string;
  /** the stored text (the card and the 🔊 read it) */
  readonly text: string;
  /** the text shown until the element draws */
  readonly shown: string;
  readonly lex: string;
  readonly cls: string;
  /** its reading (transliteration, pinyin) under it */
  readonly sub: boolean;
  readonly marks: string;
  /** no links to the words' cards */
  readonly plain: boolean;
}

/** An answer field in the script of a language, with its keyboard. */
export interface TypeInPart {
  readonly placeholder?: string;
  readonly onEnter?: ((value: string) => void) | null;
  readonly cls?: string;
  readonly autofocus?: boolean;
}

/** What the screens make for the adapter's models, with the ports of the open course. */
export interface CourseParts {
  /** a concept or a word as a tile */
  tile(code: string, o: { readonly cid?: string; readonly lex?: string }): HTMLElement;
  /** the parameters of a word (compact: the first meeting with it) */
  params(code: string, params: readonly unknown[], o: { readonly compact: boolean; readonly max: number }): HTMLElement;
  /** the parameters of a word on one line (a list of words) */
  paramLine(code: string, lex: string): HTMLElement;
  /** a text in the Markdown subset (R2); inline: one plain paragraph comes back as a span */
  md(text: string, o: { readonly forLang: string; readonly inline: boolean; readonly cls: string }): HTMLElement;
  /** a mixed text: every run of another script in its language */
  runs(text: string, forLang: string): HTMLElement;
  /** the sections of a place's notes; tail: an element at the end of “yours” (the ✨ button) */
  notes(model: NotesModel, o: { readonly compact: boolean; readonly cls: string; readonly tail: Node | null }): HTMLElement;
  /** the word card's 🌐 across the learner's languages */
  polyWords(code: string, lex: string): HTMLElement;
  /** a function's comparison strip, folded */
  fnStrip(fid: string): HTMLElement;
  /** an answer field in the script of a language: the field exists at once */
  typeIn(code: string, o: TypeInPart): { readonly el: HTMLElement; readonly input: HTMLInputElement };
  /** a depth item of the daily session (vpick, vsort, vorder, vsteps) */
  deepItem(item: DeepItem, done: DeepPartDone): HTMLElement;
  /** a foreign word of the course: its reading, its words opening their cards */
  word(w: WordPart): HTMLElement;
  /** ⚙️ the vowel marks per language */
  markLevels(port: MarkLevelsPort): HTMLElement;
  /** a new letter's introduction (“Got it” meets it) */
  glyphIntro(code: string, glyph: string, done: PartDone): HTMLElement;
  /** a script exercise (§6.1) */
  scriptEx(item: ScriptItem | null, done?: PartDone): HTMLElement;
  /** a speech exercise (§6.8) */
  speechEx(item: SpeechItem, done?: PartDone): HTMLElement;
}
