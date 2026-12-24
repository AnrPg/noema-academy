/**
 * The words of an open language course (docs/LANGUAGES.md §4.6, §6.2, §8; docs/LANGUAGE_RULES.md D14, D15, D18–D24, R1–R3):
 * what the screens of the group "words" read and do — a node's page and its tiles, a concept's flag card, the card of a
 * word (its parameters right under it, its profile, its comparison notes), the field map, ⏱️ name them all, ⚙️ the
 * course's settings, the peculiarities of a language, 🏋️ the vocabulary depth (one word, a node's words, the items the
 * daily session ends with) and a meaning in every language studied.
 *
 * Plain models in, commands out. Texts that carry runs of another script come as `Rich` (the screen draws each foreign run
 * as a word of its language); the course's notes and comparison-like texts come as Markdown blocks (`Md`, R2). A model
 * holds a `Node` only for a part another group of views still draws (marked where it does).
 */
import type { ViewAct } from './views.ts';

/** A piece of a text: plain text, or a run of another script (a word of a course language: its font, direction and card). */
export type RichPart =
  | string
  | {
      readonly run: string;
      readonly lang: string;
      /** a language of the course: drawn as its word (font, marks, card); else a span with its lang and dir */
      readonly course: boolean;
      readonly dir: 'ltr' | 'rtl';
    };
export type Rich = readonly RichPart[];

/** One inline piece of a Markdown text (R2): text with its foreign runs, bold, italic. */
export type MdInline = { readonly t: 'text'; readonly runs: Rich } | { readonly t: 'b' | 'i'; readonly c: readonly MdInline[] };
export type MdLine = readonly MdInline[];
/** A block: a paragraph (its lines), a list (its items, each with its → examples), an example (→ …). */
export type MdBlock =
  | { readonly t: 'p'; readonly lines: readonly MdLine[] }
  | {
      readonly t: 'ul' | 'ol';
      readonly start: number;
      readonly items: readonly { readonly lines: readonly MdLine[]; readonly ex: readonly MdLine[] }[];
    }
  | { readonly t: 'ex'; readonly inl: MdLine };
/** A text in the course's Markdown subset (R2), as blocks. */
export interface Md {
  readonly blocks: readonly MdBlock[];
}

/** One group of comparison notes (R1): a language (or a group of languages) and what the notes say from it. */
export interface NoteGroup {
  /** the language code, type:…, branch:…, family:… or a name */
  readonly for: string;
  readonly kind: string;
  /** a language code (its endonym is the heading) */
  readonly lang: string | null;
  /** the flag of a course language the learner studies (only in "Among the languages you are learning") */
  readonly flag: string | null;
  /** the heading: the language's own name, or the group's name */
  readonly name: string;
  /** a second name: in the interface language, or the group a native language is shown through */
  readonly sub: string | null;
  /** C1 / C2 */
  readonly level: string | null;
  readonly notes: readonly { readonly for: string; readonly rel: string | null; readonly ai: boolean; readonly text: Md }[];
  /** links to the same point in another course language: the address (null: a language the learner does not study) */
  readonly seeAlso:
    readonly { readonly href: string | null; readonly title: string; readonly note: Md | null; readonly lang: string }[] | null;
}

/** The sections of the notes of one place (R1): from your languages, among the languages you learn, from other languages. */
export interface NotesModel {
  readonly yours: readonly NoteGroup[];
  readonly learning: readonly NoteGroup[];
  readonly others: readonly NoteGroup[];
}

/** One form of a parameter: in the language's script (or Latin letters), its reading, the word it links to. */
export interface ParamForm {
  readonly text: string;
  /** written in Latin letters (pinyin, a transliteration) */
  readonly latin: boolean;
  /** its reading under it (null: none, or hidden by the learner) */
  readonly sub: string | null;
  /** the card it opens: an address of the course (null: none, or inside a running lesson) */
  readonly href: string | null;
  readonly title: string;
  /** a role of the form (pattern …): a class of its own */
  readonly role: string | null;
}
export interface ParamValue {
  readonly forms: readonly ParamForm[];
  readonly text: string | null;
  readonly tags: readonly string[];
  readonly senses: readonly { readonly n: string; readonly def: string }[];
  readonly note: string | null;
}
/** One parameter of a word (R3): its title and values, or why it has none. */
export interface ParamRow {
  readonly id: string;
  readonly title: string;
  /** why there is none (null: it has values) */
  readonly none: string | null;
  readonly short: boolean;
  readonly prominent: boolean;
  readonly values: readonly ParamValue[];
}
/** One line for a list of words: “plural: die Männer · genitive: des Mannes”. */
export interface ParamLine {
  readonly parts: readonly { readonly title: string; readonly forms: readonly { readonly text: string; readonly latin: boolean }[] }[];
}

/** A badge of the card: its text and kind (reg, ctx, sense, freq, st). */
export interface Badge {
  readonly text: string;
  readonly cls: string;
}

export interface CardSense {
  readonly def: string;
  readonly current: boolean;
  readonly badges: readonly Badge[];
  /** another meaning with its own concept: its card (pending: not taught yet) */
  readonly link: { readonly href: string; readonly gloss: string; readonly pending: boolean } | null;
  readonly forms: readonly Badge[];
  /** the other words of the same meaning, and what separates this one from them */
  readonly words: readonly string[];
  readonly contrast: { readonly axis: string; readonly value: string } | null;
  readonly nuances: readonly { readonly def: string; readonly badges: readonly Badge[] }[];
}
export interface CardExample {
  readonly text: string;
  readonly tr: string;
  readonly badges: readonly Badge[];
}
/** One section of the card (its key decides how its items are drawn). */
export type CardSection = { readonly title: string; readonly n: number; readonly open: boolean } & (
  | { readonly key: 'senses'; readonly items: readonly CardSense[] }
  | {
      readonly key: 'facade';
      readonly items: readonly { readonly title: string; readonly text: string; readonly foreign: boolean; readonly none: boolean }[];
    }
  | { readonly key: 'examples'; readonly items: readonly CardExample[] }
  | { readonly key: 'collocations' | 'particleVerbs'; readonly items: readonly { readonly text: string; readonly tr: string }[] }
  | {
      readonly key: 'phrases';
      readonly items: readonly {
        readonly text: string;
        readonly badges: readonly Badge[];
        readonly tr: string;
        readonly meaning: string;
        readonly source: string;
      }[];
    }
  | {
      readonly key: 'synonyms';
      readonly items: readonly {
        readonly register: string;
        readonly list: readonly { readonly word: string; readonly region: string; readonly nuance: Md }[];
      }[];
    }
  | { readonly key: 'antonyms'; readonly items: readonly { readonly word: string; readonly note: string }[] }
  | { readonly key: 'pitfalls' | 'subtleties' | 'funFacts'; readonly items: readonly Md[] }
  | { readonly key: 'etymology'; readonly items: readonly { readonly text: string; readonly src: string }[] }
);

/** Everything about one word (§4.6): the card as the learner sees it. */
export interface WordCardModel {
  readonly code: string;
  readonly lex: string;
  readonly lemma: string;
  readonly gloss: string;
  /** the language the card's texts are in (its lang) */
  readonly explainLang: string;
  /** state, frequency, status, register, connotation, strength: in words, behind the (i) */
  readonly chips: readonly string[];
  /** the parameters (R3); null: none, then `parts` */
  readonly params: readonly ParamRow[] | null;
  /** the principal parts as one quiet line (a word without parameters): [label, value, written in the language's script] */
  readonly parts: readonly (readonly [string, string, boolean])[];
  /** 🏋️ practise this word: its address (null: no depth data, or inside a running lesson) */
  readonly deep: string | null;
  readonly feeling: Md | null;
  readonly sections: readonly CardSection[];
  readonly notes: NotesModel;
  /** P6: bridges and false friends across the learner's languages — drawn by engine/lang/80_poly.js until its port */
  readonly extras: Node | null;
  readonly synonymsNone: string;
  /** a word without a profile: its meaning */
  readonly little: string | null;
}

/** The picture of a concept: its emoji, or its image (the emoji when the file cannot be loaded). */
export interface PicModel {
  readonly emoji: string;
  readonly img: { readonly src: string; readonly alt: string; readonly title: string } | null;
}

/** A concept (or a word without one) as a tile: its picture, its words, its meaning, its state. */
export interface TileModel {
  readonly key: string;
  readonly state: string;
  readonly stateLabel: string;
  /** D22: not met yet — blurred until tapped (unless the learner peeks) */
  readonly unmet: boolean;
  readonly pic: PicModel | null;
  readonly code: string;
  /** null: the language has no word for it */
  readonly words: readonly { readonly lemma: string; readonly lex: string }[] | null;
  readonly gloss: string;
  readonly href: string;
  readonly tier: number | null;
}

/** A node of the map that is not a lesson (a field step, a function): its ideas in the language shown. */
export interface NodePage {
  readonly id: string;
  readonly title: string;
  readonly lang: { readonly code: string; readonly name: string };
  /** D21: the languages to pick from (null: the strip of the frame picks, or one language) */
  readonly rail: RailLangs | null;
  /** ▶ learn / review this node (null: locked here) */
  readonly learn: boolean;
  /** 🧺 the field map, ⏱️ name them all (field nodes), 🏋️ deepen */
  readonly fieldMap: string | null;
  readonly recall: string | null;
  readonly deepen: { readonly n: number; readonly href: string } | null;
  readonly unwritten: boolean;
  readonly tiles: readonly TileModel[];
  /** 🎓 the language tutor's intents for this node (quiz, chat): they wait in the frame's ⋮ */
  readonly tutor: readonly ViewAct[];
}

/** The rail of a page's languages (outside the frame: the frame's strip picks there). */
export interface RailLangs {
  readonly label: string;
  readonly langs: readonly {
    readonly code: string;
    readonly flag: string;
    readonly title: string;
    readonly on: boolean;
    readonly state: string | null;
  }[];
}

/** A concept's flag card (one language at a time). */
export interface ConceptPage {
  readonly concept: string;
  readonly gloss: string;
  readonly pic: PicModel;
  /** the node that teaches it (its title), or null: not taught yet */
  readonly node: { readonly id: string; readonly title: string } | null;
  readonly wikidata: string | null;
  readonly code: string;
  readonly rail: RailLangs | null;
  /** the language has no word for it: why, and what it uses instead */
  readonly absent: { readonly flag: string; readonly lang: string; readonly reason: string; readonly use: string | null } | null;
  /** the words of the node are not written yet in this language */
  readonly unwritten: string | null;
  readonly words: readonly string[];
  /** "In other languages" under the word */
  readonly others: boolean;
  /** on to the next word of the lesson, or back to the lesson after the last */
  readonly next:
    | { readonly kind: 'word'; readonly href: string; readonly gloss: string }
    | { readonly kind: 'last'; readonly href: string; readonly lesson: string }
    | null;
}

/** A meaning in one language of the course: its words, the parameters of the first, an example. */
export interface CompareRow {
  readonly code: string;
  readonly flag: string;
  readonly label: string;
  /** the language has no word for it: what it uses instead (null: it has words) */
  readonly absent: string | null;
  readonly words: readonly { readonly lemma: string; readonly lex: string }[];
  /** the first word's parameters as one line, or its principal parts as text */
  readonly params: ParamLine | string;
  readonly example: { readonly text: string; readonly tr: string } | null;
}

/** 🧺 the whole thematic field, every tier, grouped by subgroup. */
export interface FieldPage {
  readonly id: string;
  readonly title: string;
  readonly code: string;
  readonly rail: RailLangs | null;
  readonly tier: number;
  readonly total: number;
  readonly peek: boolean;
  readonly groups: readonly { readonly title: string; readonly emoji: string; readonly tiles: readonly TileModel[] }[];
}

/** ⏱️ name them all: free recall of a whole field in one language. */
export interface RecallModel {
  readonly field: { readonly id: string; readonly title: string };
  readonly code: string;
  readonly lang: { readonly flag: string; readonly label: string; readonly name: string };
  readonly total: number;
  /** the answer field with its keyboards (engine/lang/90_script.js scriptInput until its port) */
  input(): { readonly el: Node; readonly input: HTMLInputElement };
  /** the word the learner typed, if it is one of the field's not named yet */
  find(
    typed: string,
    found: ReadonlySet<string>,
  ): { readonly kind: 'hit'; readonly id: string; readonly lemma: string; readonly gloss: string } | { readonly kind: 'already' | 'none' };
  /** the end: naming a learned word counts as a correct production review */
  finish(found: readonly string[]): {
    readonly got: number;
    readonly taught: number;
    readonly named: number;
    readonly bonus: number;
    readonly missed: readonly TileModel[];
  };
}

/** ⚙️ the course's settings. */
export interface SettingsModel {
  readonly study: readonly {
    readonly code: string;
    readonly flag: string;
    readonly label: string;
    readonly name: string;
    readonly on: boolean;
    /** how deep (1–3): only for the languages studied */
    readonly depth: number | null;
  }[];
  /** some languages of the course are left out */
  readonly kept: boolean;
  readonly native: NativeModel;
  /** D19: the language of the explanations (null: one only) */
  readonly speaker: { readonly value: string; readonly options: readonly { readonly code: string; readonly name: string }[] } | null;
  readonly knows: KnowsModel;
  readonly batch: number;
  readonly minutes: { readonly value: number; readonly def: number };
  readonly toggles: { readonly marks: boolean; readonly translit: boolean; readonly pinyin: boolean };
  /** the vowel marks per language (noema-lang-mark-levels: src/adapters/lang-legacy/script.ts markLevelsEl) */
  readonly marks: Node | null;
  readonly explainName: string;
}

/** D19: the learner's native language: a profiled language, or another one described by its type and family. */
export interface NativeModel {
  readonly langs: readonly { readonly code: string; readonly label: string }[];
  /** the current one: a code, '=' (another language, named), '' (none) */
  readonly value: string;
  readonly other: string | null;
  readonly types: readonly { readonly id: string; readonly name: string }[];
  readonly families: readonly string[];
}

/** D18, R1: the learner's languages with their level. */
export interface KnowsModel {
  readonly rows: readonly {
    readonly key: string;
    readonly name: string;
    /** a language without a profile: what it is inferred from */
    readonly inferred: string | null;
    readonly level: string;
  }[];
  readonly langs: readonly { readonly code: string; readonly label: string }[];
  readonly families: readonly string[];
  readonly aiNotes: boolean;
}

/** The peculiarities of a language (D18): a free library. */
export interface PeculiarPage {
  readonly lang: { readonly code: string; readonly flag: string; readonly label: string; readonly name: string };
  readonly rail: RailLangs | null;
  /** the course has a catalogue of phenomena */
  readonly catalogue: boolean;
  readonly nNew: number;
  readonly nFam: number;
  readonly from: string;
  readonly filter: 'all' | 'new' | 'familiar';
  readonly areas: readonly {
    readonly area: string;
    readonly label: string;
    readonly items: readonly {
      readonly id: string;
      readonly title: string;
      readonly lacks: boolean;
      readonly isNew: boolean;
      readonly familiarFrom: string;
      readonly what: Rich;
      readonly examples: readonly { readonly text: Rich; readonly translit: string; readonly note: string }[];
      readonly notes: NotesModel;
      readonly when: string;
    }[];
  }[];
}

/** A depth item (langcore deepItems, §6.2 "Deepening"): its kind, its widget type and what it asks. Opaque beyond these. */
export interface DeepItem {
  readonly kind: string;
  readonly type: 'vpick' | 'vsort' | 'vorder' | 'vsteps';
  readonly lang: string;
  readonly lex: string;
  readonly [key: string]: unknown;
}

/** A sentence of a depth item, token by token: the trained word marked or a gap, course words with their card. */
export interface DeepToken {
  readonly t: string;
  /** punctuation (true) or an opening mark ('open'): no space before / after */
  readonly p?: boolean | 'open';
  readonly gap?: boolean;
  readonly pre?: string;
  readonly post?: string;
  readonly target?: boolean;
  /** a word of the course (its card) */
  readonly l?: string;
  readonly new?: boolean;
  /** a word outside the course */
  readonly out?: boolean;
}

/** One depth item as the widget draws it. */
export interface DeepView {
  readonly item: DeepItem;
  readonly code: string;
  /** the flag of its language */
  readonly flag: string;
  /** its kind in words, with its sign */
  readonly label: string;
  /** the question */
  readonly ask: Rich;
  readonly prompt:
    | { readonly kind: 'word'; readonly word: string; readonly lex: string }
    | { readonly kind: 'sentence'; readonly sentence: DeepSentence }
    | { readonly kind: 'text'; readonly text: Rich };
  readonly tr: string;
  readonly trAfter: string;
  readonly hint: string;
  readonly lit: string;
  /** 🆕 words of the item, each opening its card */
  readonly unknown: readonly { readonly lex: string; readonly lemma: string; readonly gloss: string }[];
  /** vpick: the options; vsteps: its steps */
  readonly options: readonly DeepOption[];
  readonly answer: string;
  readonly steps: readonly { readonly ask: Rich; readonly options: readonly DeepOption[]; readonly answer: string }[];
  readonly cards: readonly DeepCard[];
  readonly buckets: readonly { readonly id: string; readonly label: string; readonly lang: string | null }[];
  /** the answer filled into the gap of the sentence after the pick (cloze, collocation) */
  readonly fill: string | null;
  readonly why: Rich;
}
export interface DeepSentence {
  readonly lang: string;
  readonly dir: 'ltr' | 'rtl';
  readonly tokens: readonly DeepWord[];
}
/** A token as drawn: the text shown (vowel marks as the learner reads them) and what it is. */
export interface DeepWord {
  readonly shown: string;
  readonly kind: 'punct' | 'gap' | 'target' | 'word' | 'out' | 'plain';
  readonly pre?: string;
  readonly post?: string;
  readonly lex?: string;
  readonly gloss?: string;
  readonly fresh?: boolean;
  /** a space before it */
  readonly space: boolean;
}
export interface DeepOption {
  readonly value: string;
  /** an option in a language (its word), else text with its runs */
  readonly lang: string | null;
  readonly text: Rich;
}
export interface DeepCard {
  readonly id: string;
  readonly lex: string;
  readonly bucket: string;
  readonly i: number;
  readonly sentence: DeepSentence | null;
  readonly tr: string;
  readonly hint: string;
  readonly word: { readonly lang: string; readonly text: string } | null;
  readonly note: string;
}

/** 🏋️ a page of depth items: one word (#/deep/<lang>/<lex>) or the words of a node met (#/deepen/<node>/<lang>). */
export interface DeepPage {
  readonly kind: 'word' | 'node';
  /** the word's lexeme, or the node's id */
  readonly target: string;
  readonly code: string;
  readonly lang: { readonly flag: string; readonly label: string; readonly name: string };
  readonly title:
    { readonly word: string; readonly lex: string; readonly gloss: string } | { readonly node: string; readonly href: string };
  readonly rail: RailLangs | null;
  /** the word profiles are still loading */
  readonly loading: boolean;
  /** the types its data allows (a word) */
  readonly types: readonly { readonly type: string; readonly label: string }[];
  /** why there is nothing to practise (null: there is) */
  readonly empty: string | null;
}
/** One run of a set of depth items. */
export interface DeepSet {
  readonly items: readonly DeepItem[];
  /** a node's set: how many words are mixed and which kinds (null: one word) */
  readonly mixed: { readonly n: number; readonly kinds: readonly string[] } | null;
  readonly empty: string | null;
}

/** What the screens of the group "words" read and do. */
export interface WordsPort {
  /** a node that is not a lesson (null: no such node, or a lesson: its own page) */
  node(id: string): NodePage | null;
  /** ▶ learn / review the node in the language shown */
  learnNode(id: string): void;
  /** a concept's flag card (null: no such concept) */
  concept(id: string): ConceptPage | null;
  /** the card of a word (null: no such word); concept: the meaning it is shown for */
  card(code: string, lex: string, concept?: string | null): WordCardModel | null;
  /** a meaning in every language studied */
  compare(concept: string): readonly CompareRow[];
  /** one line of a word's first parameters (null: none) */
  paramLine(code: string, lex: string): ParamLine | null;
  /** the parameters of a word given as langcore's rows (compact: the first prominent ones, max of them) */
  paramRows(code: string, params: readonly unknown[]): readonly ParamRow[];
  /** a concept or a word as a tile */
  tile(code: string, at: { readonly cid?: string | null; readonly lex?: string | null }): TileModel | null;
  field(id: string, tier: number): FieldPage | null;
  setPeek(on: boolean): void;
  recall(field: string): RecallModel | null;
  settings(): SettingsModel | null;
  /** D21: a language studied or not (false: refused, the last one) */
  setStudy(code: string, on: boolean): boolean;
  setDepth(code: string, depth: number): void;
  setNumber(key: 'batch' | 'minutes', value: number): void;
  setToggle(key: 'marks' | 'translit' | 'pinyin', on: boolean): void;
  setSpeaker(locale: string): void;
  /** D19: the native language (null: none); then the page is drawn again */
  setNative(v: { readonly code: string } | { readonly name: string; readonly type: string; readonly family?: string } | null): void;
  addKnown(v: { readonly code: string } | { readonly name: string; readonly type: string; readonly family?: string }): void;
  setKnownLevel(key: string, level: string): void;
  removeKnown(key: string): void;
  setAiNotes(on: boolean): void;
  /** “Which languages do you want to study?” at any time (a sheet) */
  studyAll(): void;
  /** D19: the home asks for the native language (not known yet, not put off, the course has its world data) */
  askNative(): boolean;
  /** D19: “Later” — the home does not ask again */
  nativeLater(): void;
  peculiar(code: string): PeculiarPage | null;
  setPeculiarFilter(f: 'all' | 'new' | 'familiar'): void;
  /** the comparison notes of a place (R1); seeAlso: links to the same point in other course languages, fid: their function */
  notes(notes: readonly unknown[] | undefined, code: string | null, seeAlso?: readonly unknown[], fid?: string | null): NotesModel;
  /** comparison notes already sorted for the learner (langcore contrastFor: the notes Claude just wrote), as the sections */
  contrast(sorted: unknown, fid?: string | null): NotesModel;
  /** a mixed text: every run of another script in its language (forLang: the language the text speaks about) */
  runs(text: string, forLang?: string | null): Rich;
  /** a text in the Markdown subset (R2), its foreign runs found */
  md(text: string, forLang?: string | null): Md;
  /** the runs of a mixed text: Arabic, Hebrew, Chinese runs as words of their language */
  rich(code: string, text: string): Rich;
  /** 🏋️ one word's depth page (null: no such word) */
  deepWord(code: string, lex: string): DeepPage | null;
  /** 🏋️ a node's depth page (null: no such node) */
  deepNode(node: string, code: string | null): DeepPage | null;
  /** a new set of items for the page */
  deepSet(page: DeepPage): DeepSet;
  /** one item as its widget draws it */
  deepView(item: DeepItem): DeepView;
  /** the answer to an item: a review of its word (a sorting item: every word on it) */
  deepRecord(item: DeepItem, ok: boolean, perLex?: Readonly<Record<string, boolean>>): void;
  /** the item on screen (the frame's "Ask" reads it); null when the set ends */
  deepCurrent(item: DeepItem | null): void;
  /** a set starts: the 🆕 words met are counted again */
  deepStart(): void;
  /** the end of a set: the words met before they were learned (engine/lang/00_base.js newWordsList until its port) */
  deepEnd(): Node | null;
  /** the 🆕 words of an item are counted for the end of the set */
  noteNew(code: string, lex: readonly string[]): void;
  /** stores the learner at once */
  saveNow(): void;
  /** a kind of depth item with its sign and name, “🌳 Word family” (null: not a kind) */
  deepLabel(kind: string): string | null;
  /** 🏋️ deepen on a node or lesson page: how many of its words met in this language have depth data */
  deepenCount(node: string, code: string): number;
  /** the word profiles have loaded (they arrive after the course opens) */
  profilesReady(code: string): boolean;
  /** a course address as the address bar holds it (links inside the course) */
  href(inner: string): string;
  /** history back, else this address */
  backOr(hash: string): void;
}
