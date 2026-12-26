/**
 * THE EXERCISES OF A LANGUAGE COURSE (docs/LANGUAGES.md §6.2, §6.7, §7.5): what <noema-lang-ex> draws and how it checks an
 * answer. A plain model per exercise — the words met (intro), recognising and producing a word, the picture of a word, and
 * the items langcore makes (choose, build, the grammar widgets: slots, table, proofread, contrast, morph, combine) — built
 * by the port from what the runtime knows; the element reports the learner's answer as a `lang-ex-done` event
 * ({ ok, given }) and never records anything itself: the run that shows it records (session, lesson, practice, drills).
 *
 *   const m = ports.exercises.exercise({ kind: 'rec', lang: 'de', lex: 'de.haus' });
 *   html`<noema-lang-ex .port=${ports.exercises} .model=${m} @lang-ex-done=${(e) => record(e.detail.ok)}></noema-lang-ex>`
 *
 * Text in a model is ExText: plain strings and foreign words in order (the element draws a word in its language's font and
 * direction, with its reading). A DOM Node appears only where another group's older code still draws a part (a sentence
 * with its 🆕 words, a concept's picture, a word's parameters, a widget not ported yet: ExLegacy); it goes when that part
 * is a Lit element of its own.
 */
import type { WordPort } from './course.ts';

/** A foreign word or run: drawn by <noema-lang-word> (its font, direction, vowel marks; with `sub` its reading under it). */
export interface ExWord {
  readonly w: string;
  readonly lang: string;
  /** the word of the course it is (its reading under it with `sub`) */
  readonly lex?: string;
  /** the reading under the word (default false) */
  readonly sub?: boolean;
  /** a run inside prose (no 🔊 of its own) */
  readonly inline?: boolean;
}
/** A run in a language that is not one of the course's (a note's Persian word): only its lang and dir. */
export interface ExSpan {
  readonly span: string;
  readonly lang: string;
  readonly dir: 'ltr' | 'rtl';
}
/** A word of a sentence in a widget: 🆕 when the learner has not learned it, its meaning as its title, its card on tap. */
export interface ExTok {
  readonly tok: string;
  readonly lang: string;
  readonly dir: 'ltr' | 'rtl';
  readonly lex: string;
  readonly fresh: boolean;
  readonly title: string;
}
/** A button that opens the card of a word (the 🆕 words listed under a prompt). */
export interface ExOpen {
  readonly open: string;
  readonly lang: string;
  readonly lex: string;
}
/** A word or a sentence in bold. */
export interface ExBold {
  readonly b: string;
}
export type ExPiece = string | ExWord | ExSpan | ExTok | ExOpen | ExBold | Node;
export type ExText = readonly ExPiece[];

/** A line of an exercise above its task: its class (lx-q, lx-prompt, tiny lx-tr …) and its text. */
export interface ExLine {
  readonly cls: string;
  readonly text: ExText;
  /** a foreign line: its language and direction */
  readonly lang?: string;
  readonly dir?: 'ltr' | 'rtl';
  /** the line is in the explanation language: its lang (explainAttrs) */
  readonly explain?: boolean;
  /** a small line under the text, inside the line (a translation) */
  readonly note?: string;
  /** the line is a numbered list (<ol>) of these */
  readonly items?: readonly ExLine[];
  /** the text without a box of its own (a part the course draws whole) */
  readonly bare?: boolean;
}
/** Terms and their values (<dl class="lx-parts">). */
export interface ExDl {
  readonly dl: readonly (readonly [string, ExText])[];
}

/** One option to choose (keys 1–9 choose it). */
export interface ExOption {
  readonly label: ExText;
  readonly ok: boolean;
  /** what is reported as given */
  readonly value: string;
}

/** A question asked after the main answer (the German article, the Chinese measure word): its options. */
export interface ExFollow {
  readonly ask: string;
  /** the question when the main answer was wrong */
  readonly askAfterWrong: string;
  readonly options: readonly ExOption[];
}

interface ExBase {
  /** what the box is for the runs, the tests and the style: data-kind */
  readonly kind: string;
  readonly lang: string;
  readonly lex?: string;
  /** the box's class after lx-ex (lx-exrec, lx-exbuild …) */
  readonly cls: string;
  /** the lines above the task */
  readonly lines: readonly ExLine[];
}

/** The first meeting with a word: everything to recognise it, then "Got it" (always ok). */
export interface ExIntro extends ExBase {
  readonly task: 'intro';
  /** the box's lines after the head (the meaning, the parameters, an example, a pitfall) */
  readonly body: readonly (ExLine | ExDl)[];
}

/** Choose one option; the feedback names the answer (null: none shown). */
export interface ExChoice extends ExBase {
  readonly task: 'choice';
  readonly options: readonly ExOption[];
  readonly fb: ExText | null;
  /** asked after the main answer, the answer is right when both are */
  readonly follow: ExFollow | null;
}

/** Build a word or a sentence from tiles (letters, pieces of a word, words). */
export interface ExTiles extends ExBase {
  readonly task: 'tiles';
  readonly tiles: readonly string[];
  /** how many tiles make the answer: it is checked when that many are placed */
  readonly size: number;
  /** the language and direction of the slot and the tiles */
  readonly dir: 'ltr' | 'rtl';
  /** lines between the prompt and the slot (sources to join, the 🆕 words) */
  readonly extra: readonly ExLine[];
  /** the feedback after a check / after "Show me" (null: the feedback waits for the follow-up question) */
  readonly fb: ExText | null;
  /** a small line under the feedback after a check (the sentence's meaning) */
  readonly fbNote: string | null;
  readonly fbShown: ExText | null;
  readonly follow: ExFollow | null;
  /** typing instead of tiles (the answer field with the course's keyboard), or null */
  readonly typing: ((report: (ok: boolean, typed: string) => void) => Node) | null;
}

/** A choice per word of a sentence (a line) or per dimension (rows); checked together. */
export interface ExSlotUnit {
  /** punctuation glued to the previous word */
  readonly p?: boolean;
  readonly word: ExText;
  /** the word before the change (agree: s → word) */
  readonly from?: ExText | null;
  readonly pre?: boolean;
  readonly label: string;
  readonly slot: ExSelect | null;
  /** under a word without a choice: its gloss */
  readonly gloss?: string | null;
}
export interface ExSelect {
  readonly options: readonly { readonly value: string; readonly label: string }[];
  /** the value it starts with (null: an empty first option) */
  readonly value: string | null;
  /** the options are foreign words (their font and direction) */
  readonly foreign: boolean;
}
export interface ExSlots extends ExBase {
  readonly task: 'slots';
  readonly layout: 'rows' | 'line';
  readonly dir: 'ltr' | 'rtl';
  readonly units: readonly ExSlotUnit[];
  /** the tags of a gloss line spelled out ('' : none) */
  readonly legend: string;
  /** the values "Show me" puts in, slot by slot */
  readonly reveal: readonly string[];
  readonly fb: ExText;
}

/** A paradigm table with hidden cells. */
export interface ExTable extends ExBase {
  readonly task: 'table';
  readonly dir: 'ltr' | 'rtl';
  readonly rows: readonly { readonly label: string; readonly form: ExText | null; readonly select: ExSelect | null }[];
  readonly reveal: readonly string[];
  readonly fb: ExText;
}

/** Tap the wrong word of a sentence, then choose its right form. */
export interface ExProofread extends ExBase {
  readonly task: 'proofread';
  readonly dir: 'ltr' | 'rtl';
  /** words are joined by spaces */
  readonly spaced: boolean;
  readonly units: readonly { readonly t: string; readonly p: boolean; readonly fresh: boolean; readonly title: string }[];
  readonly wrongAt: number;
  readonly fix: readonly ExOption[];
  readonly fb: ExText;
}

/** An item another group draws with the widget of its type (the script and speech exercises, the depth items): its box. */
export interface ExLegacy extends ExBase {
  readonly task: 'legacy';
  make(done: (ok: boolean) => void): Node;
}

/** A task a group adds with an element of its own (defineExTask in src/ui/screens/languages/lang-ex.ts). */
export interface ExOwn extends ExBase {
  readonly task: `x-${string}`;
}

export type ExModel = ExIntro | ExChoice | ExTiles | ExSlots | ExTable | ExProofread | ExLegacy | ExOwn;

/** What to show: a word (the four kinds of the vocabulary lane) or an item langcore made (opaque: its own shape). */
export type ExSpec =
  | { readonly kind: 'intro' | 'rec' | 'pic' | 'prod'; readonly lang: string; readonly lex: string }
  | { readonly kind: 'item'; readonly it: object };

/** An answer the learner composed. */
export type ExAnswer =
  { readonly tiles: readonly string[] } | { readonly values: readonly string[] } | { readonly at: number; readonly fix: string };

export interface ExVerdict {
  readonly ok: boolean;
  /** the slots / cells that are wrong (by their order) */
  readonly wrong: readonly number[];
}

/** What <noema-lang-ex> reports when the learner has answered (event `lang-ex-done`, bubbles). */
export interface ExDone {
  readonly ok: boolean;
  readonly given?: unknown;
}

export interface ExercisePort extends WordPort {
  /** the model of an exercise (options shuffled; the 🆕 words of an item noted for the list at the end of a run) */
  exercise(spec: ExSpec): ExModel;
  /** checks a composed answer (tiles, slots, a table, a proofread fix) */
  check(model: ExModel, answer: ExAnswer): ExVerdict;
  /** the text the tiles placed so far make, as the language joins them (full: with its end punctuation) */
  tilesText(model: ExTiles, built: readonly string[], full: boolean): string;
  /** the exercise is on screen (a new word may be read aloud: the learner's setting) */
  shown(model: ExModel, box: HTMLElement): void;
}
