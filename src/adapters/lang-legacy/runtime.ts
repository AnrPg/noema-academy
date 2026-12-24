/**
 * THE OLDER COURSE RUNTIME as the legacy adapter sees it (P2 of the redesign, docs/TECH_DEBT.md TD-12): the state of the
 * open course and the base helpers of engine/lang/00_base.js, 10_shell.js, 13_aspects.js, 14_screens.js and 50_session.js,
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
 */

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
}

/** The frame state (FR of 00_base.js). */
export interface LegacyFrame {
  on: boolean;
  base: string;
  /** what the view hands the frame's ⋮ (render() reads it after the view) */
  viewActs: { label: string; icon?: string; run(): void }[];
}

/** A language as the old code names it (info(code)). */
export interface LegacyLangInfo {
  readonly flag: string;
  readonly label: string;
  readonly name: string;
}

/** What the adapter uses of engine/langcore.js (window.NoemaLang); groups augment it. */
export interface LangCore {
  known(C: LegacyCourse, L: LegacyLearner, code: string): { readonly state: Readonly<Record<string, string>> };
  review(C: LegacyCourse, L: LegacyLearner, code: string, lex: string, mode: string, grade: string, day: number): void;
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
