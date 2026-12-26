/**
 * The polyglot layer and production (docs/LANGUAGES.md §6.5, §6.6, §8, §9.6): what the screens of the ⇄ compare lane
 * (#/cmp …), the polyglot drills (#/poly/<type>), the ✍️ writing lane (#/write/<code>), the 📖 reading lane (#/read/<code>)
 * and the 🎓 language tutor read, and the commands they start. Plain models; foreign text comes as tokens (Sentence) or as
 * runs of a script (Mixed) the screens draw with noema-lang-word. A port returns a Node only for a part another group still
 * draws (the words met before they were taught, a concept's picture: each says so).
 */
import type { CourseLang, RailModel } from './course.ts';
import type { ExercisePort, ExModel, ExOwn } from './exercises.ts';
import type { ViewAct } from './views.ts';

/** Text in the explanation language with runs of a course language's script in it (Arabic, Hebrew, Chinese): each run in
    its language (a word of the course links), the rest as it is. */
export type Mixed = readonly (string | { readonly code: string; readonly text: string; readonly course: boolean })[];

/** One token of a sentence of a course language. */
export interface SentTok {
  readonly text: string;
  /** plain: punctuation or a word outside the course (its reading by rule when it has one); word: a word of the course
      (its card opens); notin: a word the course does not have (an AI text) */
  readonly kind: 'plain' | 'word' | 'notin';
  readonly lex?: string;
  /** not learned yet (🆕) */
  readonly fresh?: boolean;
  readonly title?: string;
  /** its reading in Latin letters under it (D24) */
  readonly reading?: string;
  /** a space before it */
  readonly space: boolean;
}

/** A sentence of a course language, word by word. */
export interface Sentence {
  readonly lang: string;
  readonly dir: 'ltr' | 'rtl';
  readonly tokens: readonly SentTok[];
  /** where the words of the sentence come from: the bank (each token in its language) or a text checked against the course */
  readonly checked: boolean;
  /** what 🔊 says: the stored text of a bank sentence (none for a text the course did not write) */
  readonly say?: string;
}

/** Under a text of the AI: the course words it uses that are not learned yet, and the words not in the course. */
export interface WordsNote {
  readonly unlearned: readonly { readonly lex: string; readonly lemma: string; readonly gloss: string }[];
  readonly unknown: readonly string[];
}

/** A language as a switch (today's languages, the languages compared). */
export interface LangChip {
  readonly code: string;
  readonly flag: string;
  readonly label: string;
  readonly on: boolean;
}

/** A polyglot drill: its type, its name, the frame's line icon. */
export interface PolyDrillTile {
  readonly type: string;
  readonly label: string;
  readonly icon: string;
}

/** The polyglot part of the course's home: today's languages and the polyglot drills. */
export interface PolyHome {
  /** today's languages (§9.6), chosen among the studied ones for today only; null: fewer than two studied */
  readonly today: {
    readonly langs: readonly (LangChip & { readonly name: string })[];
    /** some are left out today (tomorrow all again) */
    readonly partial: boolean;
  } | null;
  /** the compare lane's way and the polyglot drills with their sign; null: one language studied */
  readonly drills: readonly (PolyDrillTile & { readonly sign: string })[] | null;
}

/** A word of a bridge. */
export interface BridgeWord {
  readonly code: string;
  readonly flag: string;
  readonly lex: string;
  readonly lemma: string;
  readonly gloss: string;
}

/** ⇄ the compare lane (#/cmp). */
export interface CmpLane {
  /** fewer than two languages studied: nothing to compare */
  readonly enough: boolean;
  readonly langs: readonly LangChip[];
  readonly drills: readonly PolyDrillTile[];
  /** grammar points written in two languages or more */
  readonly fns: readonly {
    readonly id: string;
    readonly title: string;
    readonly marks: readonly { readonly code: string; readonly flag: string; readonly mark: string; readonly title: string }[];
  }[];
  /** frames: the same meaning in several languages */
  readonly frames: readonly { readonly id: string; readonly meaning: string; readonly n: number }[];
  /** the bridges by kind (false friends first), at most 300 a kind */
  readonly bridges: readonly {
    readonly kind: string;
    readonly label: string;
    readonly n: number;
    readonly items: readonly { readonly words: readonly [BridgeWord, BridgeWord]; readonly via: readonly string[] }[];
  }[];
}

/** The comparison strip of a grammar point: its typological values in every language. */
export interface CmpStrip {
  readonly langs: readonly { readonly code: string; readonly flag: string; readonly label: string }[];
  readonly status: readonly string[];
  readonly features: readonly {
    readonly title: string;
    readonly differ: boolean;
    readonly cells: readonly { readonly text: string | null; readonly fromProfile: boolean }[];
  }[];
}

/** ⇄ one grammar point side by side (#/cmp/fn/<id>). */
export interface CmpFn {
  readonly id: string;
  readonly title: string;
  readonly langs: readonly LangChip[];
  /** the meaning every language says in the same sentence, when the bank has one */
  readonly same: string | null;
  readonly rows: readonly {
    readonly code: string;
    readonly flag: string;
    readonly label: string;
    /** periphrastic or absent, in words (null: its own form) */
    readonly status: string | null;
    readonly first: Mixed;
    readonly example: { readonly sentence: Sentence; readonly gloss: string | null } | null;
  }[];
  /** the languages compared that have not written it yet, as a list ('' : none) */
  readonly missing: string;
  readonly strip: CmpStrip | null;
  readonly seeAlso: readonly {
    readonly fromFlag: string;
    readonly flag: string;
    readonly lang: string;
    readonly fn: string | null;
    readonly fnTitle: string;
    readonly note: Mixed;
  }[];
}

/** 🧩 one frame: the same meaning in every language (#/cmp/frame/<id>). */
export interface CmpFrame {
  readonly id: string;
  readonly meaning: string;
  readonly langs: readonly LangChip[];
  readonly n: number;
  readonly groups: readonly {
    readonly gloss: string;
    readonly rows: readonly { readonly code: string; readonly flag: string; readonly sentence: Sentence }[];
  }[];
}

/** The bridges among the words of one concept (under its table). */
export interface ConceptBridges {
  readonly rows: readonly {
    readonly kind: string;
    readonly label: string;
    readonly from: BridgeWord;
    readonly to: BridgeWord;
    /** the other word's meaning when it is not this concept */
    readonly gloss: string | null;
  }[];
}

/** 🌐 across your languages, on a word's card: its bridges, and the words of the learner's languages linked to it. */
export interface WordBridges {
  /** how many, as the course writes numbers */
  readonly n: string;
  readonly bridges: readonly {
    readonly kind: string;
    readonly label: string;
    readonly word: BridgeWord;
    readonly via: readonly string[];
    readonly note: Mixed | null;
  }[];
  readonly known: readonly {
    readonly code: string;
    readonly kind: string;
    readonly badge: string;
    /** the language's name */
    readonly name: string;
    readonly word: string;
    readonly dir: 'ltr' | 'rtl';
    readonly note: Mixed;
  }[];
}

/** 🏋️ a polyglot drill (#/poly/<type>[/<function or frame>]). */
export interface PolyDrill {
  readonly type: string;
  readonly label: string;
  readonly title: string;
  readonly back: string;
  /** nothing to practise: why (a message key of the catalog) */
  readonly empty: string | null;
  readonly items: readonly PolyItem[];
}

/** An exercise item of langcore (its type decides the exercise). */
export interface PolyItem {
  readonly type: string;
  readonly lang: string;
  readonly kind?: string;
  readonly fn?: string;
  readonly [key: string]: unknown;
}

/** ✍️ the writing lane of a language. */
export interface WriteLane {
  readonly lang: CourseLang;
  /** words known: what the sets are made of */
  readonly known: number;
  readonly sets: readonly {
    readonly id: string;
    readonly icon: string;
    readonly title: string;
    readonly what: string;
    readonly n: number;
  }[];
}

/** A run of production items (a writing set, the questions on a text, a listening set of the speech lane). */
export interface ProdRunModel {
  readonly title: string;
  readonly back: string;
  readonly lang: string;
  readonly items: readonly PolyItem[];
}

/** 📖 the reading lane of a language. */
export interface ReadLane {
  readonly lang: CourseLang;
  readonly texts: readonly { readonly id: string; readonly title: string; readonly n: number; readonly unknown: number }[];
}

/** A text to read: its sentences, each with its meaning. */
export interface ReadText {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly { readonly sentence: Sentence; readonly gloss: string }[];
}

/** ✨ a text written by the AI, after the tokenizer kept the sentences made of course words. */
export interface AiReadText {
  readonly title: string;
  readonly rows: readonly { readonly sentence: Sentence; readonly gloss: string }[];
  /** sentences kept, of all */
  readonly kept: number;
  readonly n: number;
}

/* ---------- the exercises of the polyglot and production items (<noema-lang-polyex>, task x-polyprod of <noema-lang-ex>) ---------- */

/** A piece of such an exercise: text, a word of a course language (its font, direction, reading with `sub`), a bank sentence
    word by word, a text with runs of a course script, a span of the course sheet (a badge, a language, digits, a word of a
    language outside the course), an analogue clock, a word to open (🆕), a concept's picture (a Node the course draws). */
export type PxPiece =
  | string
  | { readonly word: string; readonly lang: string; readonly lex?: string; readonly sub?: boolean }
  | { readonly sent: Sentence }
  | { readonly mixed: Mixed }
  | {
      readonly span: string;
      readonly text: PxText;
      readonly lang?: string;
      readonly dir?: 'ltr' | 'rtl';
      readonly title?: string;
      /** data-lang of the span */
      readonly code?: string;
    }
  | { readonly clock: { readonly h: number; readonly m: number }; readonly digits?: string }
  | { readonly open: string; readonly lang: string; readonly lex: string }
  | { readonly pic: Node };
export type PxText = readonly PxPiece[];

/** A line of such an exercise: its class, its text, a small line under it. */
export interface PxLine {
  readonly cls: string;
  readonly text: PxText;
  readonly note?: PxText;
  /** the colour of the languages is hidden until the answer (🔤 which language) */
  readonly hide?: boolean;
}

/** The learner's AI (their own key on this device): can it answer now, and where the key goes. */
export interface PxAi {
  ready(): boolean;
  saveKey(key: string): void;
}

/** An AI text checked against the course, and the words it uses. */
export interface PxChecked {
  readonly sentence: Sentence;
  readonly note: WordsNote;
}

/** The AI could not answer: its message, and whether the key is the matter. */
export interface PxFail {
  readonly error: string;
  readonly key: boolean;
}

/** The AI's verdict on an open answer (labelled "AI-judged"; the course's answer stays the reference). */
export interface PxVerdict {
  readonly verdict: 'correct' | 'acceptable' | 'wrong';
  readonly feedback: Mixed | null;
  readonly mistakes: readonly { readonly wrong: string; readonly right: string; readonly why: string }[];
  readonly corrected: PxChecked | null;
}

/** The AI's rubric of a composition. */
export interface PxRubric {
  readonly aspects: readonly { readonly id: string; readonly score: number | null; readonly comment: string }[];
  /** the learner's text with the corrections inline (null: none) */
  readonly marked: readonly (string | { readonly from: string; readonly to: string; readonly why: string })[] | null;
  readonly corrections: readonly { readonly from: string; readonly to: string; readonly why: string }[];
  readonly corrected: PxChecked | null;
  readonly feedback: Mixed | null;
  /** the aspects average 3 of 5 or more */
  readonly pass: boolean;
}

interface PxBase extends ExOwn {
  readonly task: 'x-polyprod';
}

/** Choose one: 🔤 which language, 🌉 bridges, numbers, the clock, dates, register, dialogue, questions on a text. */
export interface PxChoice extends PxBase {
  readonly w: 'choice';
  /** the question (lx-q) */
  readonly ask: PxText | null;
  readonly prompt: PxLine | null;
  /** a dialogue: the turn said, its meaning; the learner's turn is the answer */
  readonly dialog: { readonly turn: PxText; readonly gloss: string | null } | null;
  /** questions on a text: the text above them, folded on a phone */
  readonly reader: { readonly lang: string; readonly dir: 'ltr' | 'rtl'; readonly rows: readonly Sentence[] } | null;
  readonly options: readonly { readonly label: PxText; readonly ok: boolean; readonly value: string }[];
  readonly fb: { readonly text: PxText; readonly note: PxText | null; readonly list: readonly PxText[] | null };
}

/** 🔀 the same sentence in another language, built from tiles. */
export interface PxParallel extends PxBase {
  readonly w: 'parallel';
  readonly q: string;
  readonly source: Sentence;
  readonly gloss: string;
  readonly fresh: WordsNote['unlearned'];
  readonly tiles: readonly string[];
  readonly size: number;
  readonly dir: 'ltr' | 'rtl';
  /** the sentence built, shown after the answer */
  readonly target: Sentence;
  check(built: readonly string[]): boolean;
  /** the tiles placed so far as the language joins them (full: with the end punctuation) */
  text(built: readonly string[], full: boolean): string;
}

/** 🧷 the same sentence in several languages: tap the words that say the same. */
export interface PxAlign extends PxBase {
  readonly w: 'align';
  readonly q: string;
  /** the language whose words lead */
  readonly pivot: string;
  /** a line per language (lx-aline) */
  readonly langLines: readonly {
    readonly code: string;
    readonly flag: string;
    readonly label: string;
    readonly dir: 'ltr' | 'rtl';
    /** its tokens (p: punctuation); space: a space before it, as the language joins its words */
    readonly toks: readonly { readonly i: number; readonly t: string; readonly p: boolean; readonly space: boolean }[];
  }[];
  readonly rows: readonly {
    readonly pivot: number;
    readonly hits: Readonly<Record<string, readonly number[]>>;
    /** what the status line says while the row is asked, and after a wrong tap */
    readonly ask: string;
    readonly wrong: string;
    readonly gloss: string;
    /** the words of the row in every language (the list at the end) */
    readonly shown: readonly { readonly flag: string; readonly word: PxPiece }[];
  }[];
  readonly gloss: string;
}

/** ⚖️ which of the languages a statement holds for. */
export interface PxCompare extends PxBase {
  readonly w: 'compare';
  readonly q: string;
  readonly multi: boolean;
  readonly langs: readonly { readonly code: string; readonly flag: string; readonly label: string }[];
  readonly statements: readonly { readonly text: Mixed; readonly holds: readonly string[] }[];
  readonly title: string;
  readonly why: Mixed;
}

/** A typed answer: the stored data decide first, the AI only what they do not. */
export interface PxTypeBox {
  readonly lang: string;
  /** the language's name (the input's label) */
  readonly name: string;
  readonly dir: 'ltr' | 'rtl';
  /** the answer: decided by the stored sentence (ok, how, the sentence to show; its words get a production review), or null */
  answer(typed: string): { readonly how: string; readonly shown: string } | null;
  /** the course's answer shown when the stored data do not decide (null: there is none) */
  readonly ref: string | null;
  /** the learner's words checked against the course (an open answer), or null */
  readonly vocab: ((typed: string) => PxChecked) | null;
  judge(typed: string): Promise<PxVerdict | PxFail>;
  readonly ai: PxAi;
}

/** ✍️ translate (typed) or rewrite / expand a sentence. */
export interface PxTyped extends PxBase {
  readonly w: 'typed';
  /** translate: data-mode typed */
  readonly mode: 'translate' | 'rewrite';
  readonly head: readonly PxLine[];
  readonly box: PxTypeBox;
}

/** ✍️ translate with tiles (a beginner's), or type instead. */
export interface PxTiles extends PxBase {
  readonly w: 'tiles';
  /** the tiles: a build exercise of <noema-lang-ex> */
  readonly build: ExModel;
  typed(): PxTyped;
}

/** 📝 guided writing: the words to use, the course's check, the AI's rubric. */
export interface PxCompose extends PxBase {
  readonly w: 'compose';
  readonly prompt: string;
  readonly pic: Node | null;
  readonly required: WordsNote['unlearned'];
  readonly dir: 'ltr' | 'rtl';
  /** the language's name (the text box's label) */
  readonly name: string;
  check(text: string): PxChecked & { readonly used: readonly string[]; readonly missing: readonly string[]; readonly sentences: number };
  grade(text: string): Promise<PxRubric | PxFail>;
  readonly ai: PxAi;
}

export type PolyExModel = PxChoice | PxParallel | PxAlign | PxCompare | PxTyped | PxTiles | PxCompose;

/** What the language tutor is about. */
export interface TutorCtx {
  readonly lang?: string | null;
  readonly fn?: string | null;
  readonly node?: string | null;
  readonly intent?: string;
  /** false: open without sending the intent's first message */
  readonly auto?: boolean;
}

/** One message of a conversation with the tutor. */
export interface TutorMsg {
  readonly role: 'user' | 'assistant' | 'error';
  readonly text: string;
  /** the course language's sentences in the reply (drawn in the language) */
  readonly target: readonly string[];
  /** those sentences checked against the course, and the words they use */
  readonly checks: readonly Sentence[];
  readonly note: WordsNote | null;
}

/** 🎓 the tutor's drawer: where it is, what it can do, the conversation so far. */
export interface TutorModel {
  readonly lang: string;
  readonly intent: string;
  /** the language and the page it is about (🇩🇪 German · The plural) */
  readonly label: string;
  /** the intents of this page (explain, compare, quiz, chat) */
  readonly intents: readonly string[];
  /** words known in the language: the tutor uses only these */
  readonly known: number;
  readonly langName: string;
  /** the languages the tutor may answer in, and the one chosen */
  readonly chatLangs: readonly { readonly code: string; readonly label: string }[];
  readonly chatLang: string;
  readonly msgs: readonly TutorMsg[];
  readonly busy: boolean;
}

/** The AI the learner brings (their own key on this device): Gemini or Claude through engine/llm.js today. */
export interface PolyAiPort {
  /** a key is there */
  aiReady(): boolean;
  /** stores the Gemini key on this device */
  saveKey(key: string): void;
  /** ✨ a new text in the language, checked against the course */
  aiReadText(code: string): Promise<AiReadText>;
}

export interface TutorPort {
  /** opens the tutor's drawer (or moves it to another page); sends the intent's first message when it has a key */
  openTutor(ctx: TutorCtx): void;
  closeTutor(): void;
  /** the drawer's model (null: closed) */
  tutor(): TutorModel | null;
  /** another intent of the same page */
  tutorIntent(intent: string): void;
  setChatLang(code: string): void;
  /** the learner's message: the tutor answers (the drawer is told when) */
  sendTutor(text: string): Promise<void>;
  /** the tutor is the learner's character: its name ('' : none) and face (the frame's mascot, a Node of the older art) */
  tutorName(): string;
  tutorFace(): Node | null;
  /** the drawer is told when the conversation changes */
  onTutor(fn: () => void): () => void;
}

export interface PolyProdPort extends PolyAiPort, TutorPort {
  /** a language as a line names it: its flag and name (🇩🇪 German) */
  langLabel(code: string): string;
  /** the language the course explains in (D19) */
  explainLang(): string;
  /** a text of the explanation language with its runs of a course script */
  mixed(code: string, text: string): Mixed;
  cmpLane(): CmpLane;
  /** null: no such grammar point */
  cmpFn(fid: string): CmpFn | null;
  cmpFrame(fid: string): CmpFrame | null;
  /** null: no such concept */
  cmpConcept(cid: string): { readonly gloss: string; readonly pic: Node } | null;
  conceptBridges(cid: string): ConceptBridges;
  /** the polyglot part of the course's home */
  polyHome(): PolyHome;
  /** today's languages: one more, or one fewer (never none); the course's page is drawn again */
  toggleToday(code: string): void;
  /** the languages compared: two at least */
  toggleCmpLang(code: string): void;
  comparedLangs(): readonly string[];
  /** under a grammar point's page: its strip over every language of the course (null: fewer than two have it) */
  fnStrip(fid: string): { readonly strip: CmpStrip | null; readonly n: number } | null;
  /** null: no bridge and no linked word */
  wordBridges(code: string, lex: string): WordBridges | null;
  /** the polyglot exercise types */
  polyTypes(): readonly string[];
  polyDrill(type: string, arg: string | null): PolyDrill;
  /** an answered polyglot item: the practice of its grammar point */
  polyRecord(it: PolyItem, ok: boolean): void;
  /** the flags of the languages an item is about */
  itemFlags(it: PolyItem): string;
  /** the exercises of the items (<noema-lang-ex>, lang-ex.ts): it records nothing, the run records (polyRecord, prodRecord) */
  readonly exercises: ExercisePort;
  /** what is on screen (the tutor's hint, the tests): an item, or nothing */
  current(it: PolyItem | null, wrap: boolean): void;
  /** the words met before they were taught are listed from here on */
  clearNew(): void;
  /** those words, as the course lists them (the course runtime's newWordsList, src/adapters/lang-legacy/base-words.ts; null: none) */
  newWords(title?: string): Node | null;
  save(now?: boolean): void;
  writeLane(code: string): WriteLane;
  /** a writing set of a language (null: no such set) */
  writeSet(code: string, set: string): ProdRunModel | null;
  /** an answered production item: its grammar point, the number or month word asked */
  prodRecord(it: PolyItem, ok: boolean): void;
  readLane(code: string): ReadLane;
  /** null: no such text */
  readText(code: string, id: string): ReadText | null;
  /** ❓ the questions on a text */
  readQuestions(code: string, id: string): ProdRunModel | null;
  /** the language a lane shows (the strip picks it in the frame) */
  pickLang(code: string, then: string): void;
  /** the rail of a lane's language (null: the frame's strip picks, or one language) */
  laneRail(code: string, then: string): RailModel | null;
  /** a button of the frame with ▾ that opens these actions (the frame's menu button, a Node of the frame's own toolkit) */
  dropdown(items: readonly ViewAct[], label: string): Node;
  /** the language of an address that may name none */
  laneLang(code: string | null): string;
}
