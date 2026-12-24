/**
 * The polyglot layer and production (docs/LANGUAGES.md §6.5, §6.6, §8, §9.6): what the screens of the ⇄ compare lane
 * (#/cmp …), the polyglot drills (#/poly/<type>), the ✍️ writing lane (#/write/<code>), the 📖 reading lane (#/read/<code>)
 * and the 🎓 language tutor read, and the commands they start. Plain models; foreign text comes as tokens (Sentence) or as
 * runs of a script (Mixed) the screens draw with noema-lang-word. A port returns a Node only for a part another group still
 * draws (the words met before they were taught, a concept's picture, an exercise of the older runtime: each says so).
 */
import type { CourseLang, RailModel } from './course.ts';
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
  /** the languages compared: two at least */
  toggleCmpLang(code: string): void;
  /** the polyglot exercise types */
  polyTypes(): readonly string[];
  polyDrill(type: string, arg: string | null): PolyDrill;
  /** an answered polyglot item: the practice of its grammar point */
  polyRecord(it: PolyItem, ok: boolean): void;
  /** the flags of the languages an item is about */
  itemFlags(it: PolyItem): string;
  /** an exercise of an item, drawn by the older runtime (engine/lang/45_grammar.js exItem, until the exercises' port) */
  exercise(it: PolyItem, done: (ok: boolean) => void): Node;
  /** what is on screen (the tutor's hint, the tests): an item, or nothing */
  current(it: PolyItem | null, wrap: boolean): void;
  /** the words met before they were taught are listed from here on */
  clearNew(): void;
  /** those words, as the course lists them (engine/lang/00_base.js newWordsList; null: none) */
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
  /** 🔊 reads the text on the page aloud, sentence by sentence; again: stops (the button says which) (98_speech.js) */
  readAloud(code: string, btn: HTMLElement): void;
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
