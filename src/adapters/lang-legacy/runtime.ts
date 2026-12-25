/**
 * THE OLDER COURSE RUNTIME as the legacy adapter sees it (P2 of the redesign, docs/TECH_DEBT.md TD-12): the state of the
 * open course and the base helpers of engine/lang/00_base.js, 10_shell.js, 14_screens.js and 50_session.js,
 * which engine/lang/99zz_rt.js hands over as window.NoemaLangUI.rt, plus the course logic of engine/langcore.js
 * (window.NoemaLang, `N`).
 *
 * Only the adapter (src/adapters/lang-legacy) reads it; screens never do. A group of views ported to Lit moves its own
 * model-building code into an adapter module of its own (src/adapters/lang-legacy/<group>.ts) on top of these names, and
 * adds the members it needs by augmenting the interfaces below from its own file:
 *
 *   declare module './runtime.ts' {
 *     interface LegacyLangRuntime { gloss(code: string, lex: string): string }
 *     interface LangCore { principalParts(C: LegacyCourse, code: string, x: LegacyLexeme): [string, string, string][] }
 *   }
 *
 * When the last old file goes, these names move into TS here (the same interface: the group modules do not change); when
 * the languages feature's domain is ready (P1), the adapter is pointed at it and this file goes.
 *
 * A name that more than one group reads is declared once, here (below "read by more than one group"), with its most precise
 * type; a group's module declares only the names that are its own.
 */
import type { CourseLang, RailModel } from '../../ports/lang-screens/course.ts';
import type { CourseRoute } from '../../ports/lang-screens/views.ts';
import type { DeepItem } from '../../ports/lang-screens/words.ts';
import type { LegacyItem } from './exercises.ts';
import type { Plan } from './runs.ts';
import type { RawCard } from './words-card.ts';
import type { RawContrast } from './words-notes.ts';

/** A lexeme of a language of the course (langcore's shape; the members the adapter reads). */
export interface LegacyLexeme {
  readonly lemma: string;
  readonly concept?: string;
  readonly [key: string]: unknown;
}

/** One language of the course as langcore builds it (LX(code)). */
export interface LegacyLangData {
  readonly lex: Readonly<Record<string, LegacyLexeme>>;
  readonly byConcept: Readonly<Record<string, readonly string[]>>;
  readonly applies: Readonly<Record<string, boolean>>;
  readonly grammar: Readonly<Record<string, { readonly status?: string } | undefined>>;
  readonly language: { readonly nativeName?: string; readonly [key: string]: unknown };
  readonly [key: string]: unknown;
}

/** A node of the common order (a lesson, a field, a function). */
export interface LegacyNode {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  /** a lesson's place on its stage (S00…, C01…: runs.ts stepLabel) */
  readonly step?: number;
  readonly stage?: string;
  readonly [key: string]: unknown;
}

/** A field of the vocabulary: its concepts and their subgroups. */
export interface LegacyField {
  readonly field: string;
  readonly title: string;
  readonly concepts?: readonly { readonly id: string; readonly subgroup?: string }[];
  readonly subgroups?: readonly { readonly id: string; readonly title: string }[];
}

/** The open course (UI.C): built by langcore from the course data, only the languages the learner studies (D21). */
export interface LegacyCourse {
  readonly languages: readonly string[];
  readonly lang: Readonly<Record<string, LegacyLangData>>;
  readonly nodes: Readonly<Record<string, LegacyNode>>;
  readonly order: readonly string[];
  readonly concepts: Readonly<Record<string, { readonly gloss: string; readonly [key: string]: unknown }>>;
  readonly functions: Readonly<Record<string, { readonly title: string; readonly [key: string]: unknown }>>;
  readonly explainLang: string;
  readonly data: { readonly fields: readonly LegacyField[]; readonly world?: unknown; readonly [key: string]: unknown };
  readonly [key: string]: unknown;
}

/** The learner of the course (UI.L): settings and the state langcore keeps (opaque to the adapter). */
export interface LegacyLearner {
  readonly settings: Record<string, unknown>;
  readonly [key: string]: unknown;
}

/** The page's course state (UI of 00_base.js): mutable, shared with the old views while they last. */
export interface LegacyUiState {
  acc: string | null;
  id: string | null;
  C: LegacyCourse | null;
  L: LegacyLearner | null;
  /** the language the page shows */
  lang: string | null;
  /** #/lang/<code>/…: the page is about one language */
  scope: string | null;
  view: string;
  prefs: Record<string, unknown>;
  /** what is on screen in a run or a set (the tests, the frame's "Ask" and the tutor read it) */
  current?: unknown;
}

/** The frame state (FR of 00_base.js). */
export interface LegacyFrame {
  on: boolean;
  base: string;
  /** the element the course is drawn into inside the frame (null: the whole page) */
  host?: HTMLElement | null;
  /** what the view hands the frame's ⋮ (render() reads it after the view) */
  viewActs: { label: string; icon?: string; run(): void }[];
}

/** A language as the old code names it (info(code)). */
export interface LegacyLangInfo {
  readonly flag: string;
  readonly label: string;
  readonly name: string;
}

/** A language the learner knows (D18, knowsL), or their native language (nativeL). */
export interface KnownLang {
  readonly code?: string;
  readonly name?: string;
  /** a native language the course writes its notes for */
  readonly supported?: boolean;
}

/** A phenomenon of a language for this learner: new to them, or familiar from languages they know (langcore forLearner). */
export interface LearnerItem {
  readonly p: { readonly id: string; readonly kind?: string; readonly title: string; readonly what?: string };
}

/** A bank sentence (langcore's shape). */
export interface LegacySentence {
  readonly id: string;
  readonly text: string;
  readonly gloss: string;
  readonly req: readonly string[];
  readonly functions?: readonly string[];
  readonly tokens?: readonly {
    readonly t: string;
    readonly p?: boolean;
    readonly l?: string;
    readonly parts?: readonly { readonly l?: string }[];
  }[];
}

/** Can a function be trained now in a language (langcore feasibility, §7.3). */
export interface LegacyFeasibility {
  readonly state: 'ready' | 'thin' | 'locked' | 'absent';
  readonly reason?: string;
  readonly sentences: number;
  readonly needs?: Readonly<Record<string, readonly [number, number]>>;
  readonly unlockBy: readonly string[];
  readonly usesBank?: boolean;
}

/** A word's card as langcore makes it (wordCard). */
export type LegacyWordCard = RawCard & { readonly examples: readonly { readonly text: string; readonly tr?: string }[] };

/** A view function of the older runtime (VIEWS[name], 10_shell.js). */
export type LegacyView = (v: HTMLElement, r: CourseRoute) => void;

/** What the adapter uses of engine/langcore.js (window.NoemaLang); groups augment it. */
export interface LangCore {
  known(C: LegacyCourse, L: LegacyLearner, code: string): { readonly state: Readonly<Record<string, string>> };
  review(C: LegacyCourse, L: LegacyLearner, code: string, lex: string, mode: string, grade: string, day: number): void;

  /* ---- read by more than one group ---- */
  nfc(s: string): string;
  stripMarks(code: string, s: string): string;
  /** today's plan (§7.5) */
  planSession(C: LegacyCourse, L: LegacyLearner, o: { day: number; minutes?: number; languages?: readonly string[] }): Plan;
  practiceFunction(C: LegacyCourse, L: LegacyLearner, code: string, fn: string, right: number, n: number, day: number): void;
  /** a depth item answered (P5v); perLex: the words of a set item, each right or wrong */
  deepRecord(
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    item: LegacyItem | DeepItem,
    ok: boolean,
    day: number,
    perLex?: Readonly<Record<string, boolean>>,
  ): void;
  feasibility(C: LegacyCourse, L: LegacyLearner, code: string, fn: string): LegacyFeasibility;
  /** D16: what is new and what is familiar in a language for this learner (null: the course has no catalogue) */
  forLearner(
    C: LegacyCourse,
    code: string,
    knows: readonly KnownLang[],
  ): {
    readonly unknownLangs: readonly string[];
    readonly knownProfiles: readonly string[];
    readonly new: readonly (LearnerItem & {
      readonly notes: readonly { readonly title: string; readonly value: string; readonly note?: string }[];
    })[];
    readonly familiar: readonly (LearnerItem & { readonly from: readonly string[] })[];
  } | null;
  selectSentences(
    C: LegacyCourse,
    code: string,
    o: Record<string, unknown>,
  ): readonly (LegacySentence & { readonly unknown: readonly string[] })[];
  wordCard(C: LegacyCourse, L: LegacyLearner | null, code: string, lex: string, opts?: { concept?: string | null }): LegacyWordCard;
  /** R1/R2: the comparison notes of a place for the learner on screen */
  contrastFor(notes: readonly unknown[], native: unknown, opts?: Record<string, unknown>): RawContrast;
}

/** The older runtime's state and base helpers (engine/lang/99zz_rt.js); groups augment it. */
export interface LegacyLangRuntime {
  readonly UI: LegacyUiState;
  readonly FR: LegacyFrame;
  readonly N: LangCore;
  /** the course's open course port (14_screens.js COURSE_PORT) */
  readonly COURSE_PORT: unknown;
  /** one language of the open course */
  LX(code: string): LegacyLangData;
  info(code: string): LegacyLangInfo;
  /** the learner's day number (langcore's days) */
  today(): number;
  /** stores the learner (now: at once; else soon) */
  save(now?: boolean): void;
  /** draws the course's page again */
  render(): void;
  /** a Lit view's actions for the frame's ⋮ (replaces the view's own; the frame is told again) */
  frameMenu(acts: readonly { label: string; icon?: string; run(): void }[]): void;
  /** opens a course address (#/c/<id> …) */
  go(hash: string): void;
  /** a course address as the address bar holds it (inside the frame: #/lang/<course>/…) */
  toHash(inner: string): string;
  /** the languages the learner studies, in the course's order */
  activeLangs(): readonly string[];
  /** the gloss of a word in the explanation language */
  gloss(code: string, lex: string): string;
  shuffle<T>(a: readonly T[]): T[];
  /** a message of the course's catalog (lang.*) */
  LT(key: string, params?: Record<string, unknown>): string;

  /* ---- read by more than one group (00_base.js, 10_shell.js, 14_screens.js unless marked) ---- */
  /** a message of the course's catalog in the explanation language (lang.expl.*, lc.expl.*) */
  LE(key: string, params?: Record<string, unknown>): string;
  /** a list of names in the UI locale ("a, b and c") */
  LLIST(items: readonly string[]): string;
  /** a number in the UI locale's digits */
  LNUM(n: number): string;
  capFirst(s: string): string;
  uniq<T>(a: readonly T[]): T[];
  /** a word's state with its sign and name */
  readonly STATE_LABEL: Readonly<Record<string, string | undefined>>;
  /** the picture or emoji of a concept */
  conceptPic(cid: string, cls?: string): Node;
  /** a bank sentence with its words linked; unknown: the words new to the learner */
  sentenceView(code: string, s: unknown, unknown?: readonly string[]): Node;
  /** the words met before they were learned (D20), listed at the end of a run or a set */
  readonly metNew: Map<string, unknown>;
  noteNew(code: string, ids: readonly string[] | undefined): void;
  newWordsList(title?: string): Node | null;
  /** the languages that decide what is familiar (D18, R1) */
  knowsL(without?: string | null): KnownLang[];
  /** the learner's native language (D19): null until it is known */
  nativeL(): KnownLang | null;
  /** a learner's language (or a group of languages: type:…, family:…) by name */
  langName(code: string): string;
  courseTitle(): string;
  courseLang(code: string): CourseLang;
  /** the flags of a page's languages: the one shown, each a pick */
  railModel(concept: string | null, current: string, onPick: (code: string) => void): RailModel | null;
  /** the old views by name; a Lit view is served before them */
  readonly VIEWS: Record<string, LegacyView | undefined>;
  /** a depth kind with its sign and name (75_vocab2.js, kept for the runs) */
  readonly DEEP_LABEL: Readonly<Record<string, string | undefined>>;
  /** today's languages (80_poly.js, until its port) */
  todayLangs(): readonly string[];
  /** the language tutor's intents for a page, as a row of buttons (85_prod.js, until its port) */
  tutorRow(ctx: { lang: string; fn?: string; node?: string }, intents: readonly string[]): HTMLElement;
  /** prose of language c with its foreign words linked (45_grammar.js, until its port) */
  wordsIn(code: string, text: string): (string | Node)[];
  /** an exercise drawn by the older runtime's widgets (45_grammar.js WIDGETS, until their ports) */
  exItem(it: object, done: (ok: boolean) => void): HTMLElement;
}

interface RuntimeWindow {
  readonly NoemaLangUI?: { readonly rt?: LegacyLangRuntime };
}

/** The older runtime of the page (it is loaded before a course opens: src/composition/shell/languages.ts loadLangUI). */
export function legacyRuntime(win: Window): LegacyLangRuntime {
  const rt = (win as Window & RuntimeWindow).NoemaLangUI?.rt;
  if (!rt) throw new Error('the language course runtime is not loaded (engine/langui.js)');
  return rt;
}
