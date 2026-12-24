/**
 * THE GRAMMAR OF A LANGUAGE COURSE (docs/LANGUAGES.md §6.3, §6.7, §7.3, D10, D16, D18, R1): the page of a function in one
 * language with the same point in the others (#/fn/<id>/<code>), the 📐 grammar lane of a language (#/grammar/<code>) and
 * on the course's home, the cards a lesson shows (its points, the four types of languages, a language at a glance), and the
 * feasibility light with ▶ practise. Texts with foreign runs are ExText; the parts other groups' older code still draws
 * (the comparison notes, a note's markdown, the side-by-side strip, the example sentences word by word) come as nodes.
 */
import type { RailModel, WordPort } from './course.ts';
import type { ExText } from './exercises.ts';
import type { ViewAct } from './views.ts';

/** The feasibility light of a function in one language (§7.3) and ▶ practise. */
export interface FeasBar {
  readonly fn: string;
  readonly lang: string;
  /** ready, thin, locked, absent */
  readonly state: string;
  readonly light: string;
  /** the learner's state of the function in words (○ new …) */
  readonly fnState: string;
  /** it can be practised now (not inside a running lesson) */
  readonly can: boolean;
  /** "Exercises: …" (the kinds it makes; '' : none) */
  readonly kinds: string;
}

/** A content block of a grammar page (tools/CONTENT_SPEC.md). */
export type GramBlock = (
  | { readonly t: 'p'; readonly text: ExText }
  | { readonly t: 'list'; readonly ordered: boolean; readonly items: readonly ExText[] }
  | {
      readonly t: 'table';
      readonly head: readonly ExText[] | null;
      readonly rows: readonly (readonly ExText[])[];
      readonly caption: string | null;
    }
  | { readonly t: 'callout'; readonly kind: string; readonly title: string | null; readonly text: ExText }
  | { readonly t: 'compare'; readonly items: readonly { readonly title: ExText; readonly points: readonly Node[] }[] }
  | { readonly t: 'flow'; readonly items: readonly ExText[] }
  | { readonly t: 'ask'; readonly title: string; readonly questions: readonly ExText[] }
  | { readonly t: 'terms'; readonly items: readonly { readonly term: string; readonly def: ExText }[] }
  | { readonly t: 'reveal'; readonly label: string; readonly text: ExText }
) & {
  /** comparison notes of the block (R1), as the course draws them */
  readonly notes: readonly Node[];
  /** D18: the learner knows it from these languages (folded into one line) — '' : not familiar */
  readonly familiarFrom: string;
};

/** The same point in every course language: its status and first sentence, each a link to that language's page. */
export interface AcrossRow {
  readonly code: string;
  readonly flag: string;
  readonly label: string;
  readonly on: boolean;
  /** null: not written yet in that language */
  readonly status: string | null;
  readonly first: ExText | null;
}

/** One function in one language. */
export interface GramPoint {
  readonly kind: 'point';
  readonly fn: string;
  readonly lang: string;
  readonly flag: string;
  readonly title: string;
  /** the aspect of the point (sounds, grammar, meaning, use) and its label, or null */
  readonly aspect: string | null;
  readonly aspectLabel: string;
  /** the status when not realized (≈ periphrastic, — absent) */
  readonly status: string | null;
  /** "works as in …" (D18; '' : none) */
  readonly familiar: string;
  readonly feas: FeasBar | null;
  readonly summary: ExText;
  readonly blocks: readonly GramBlock[];
  readonly askYourself: readonly ExText[];
  readonly traps: readonly Node[];
  readonly examples: readonly { readonly text: Node; readonly tr: string; readonly fresh: string | null }[];
  /** the comparison notes (R1), with, on request, the button to have Claude / Gemini write one for the native language */
  readonly notes: readonly Node[];
  readonly seeAlso: readonly { readonly label: string; readonly href: string; readonly note: Node | null }[];
  readonly across: readonly AcrossRow[] | null;
  /** the side-by-side strip of the course's languages (engine/lang/80_poly.js) */
  readonly strip: Node | null;
}

/** D16: what is new and what is familiar for this learner, computed from the languages they know. */
export interface LearnerView {
  readonly line: string;
  readonly newTitle: string;
  readonly famTitle: string;
  readonly news: readonly {
    readonly title: string;
    readonly what: ExText;
    readonly notes: readonly { readonly title: string; readonly value: string; readonly note: string }[];
  }[];
  readonly familiar: readonly { readonly title: string; readonly what: ExText; readonly asIn: string }[];
}

/** A language at a glance (fn.overview, D11). */
export interface GramOverview {
  readonly kind: 'overview';
  readonly fn: string;
  readonly lang: string;
  readonly title: string;
  readonly summary: ExText;
  readonly facts: readonly (readonly [string, ExText])[];
  readonly type: string;
  readonly why: ExText;
  readonly also: ExText | null;
  readonly peculiarities: readonly { readonly title: string; readonly text: ExText }[];
  readonly pathNote: ExText | null;
  readonly notes: readonly Node[];
  readonly library: { readonly label: string; readonly href: string };
  readonly learner: LearnerView | null;
  readonly others: readonly { readonly code: string; readonly label: string }[];
}

/** Not written yet in this language. */
export interface GramMissing {
  readonly kind: 'missing';
  readonly fn: string;
  readonly lang: string;
  readonly title: string;
  readonly note: string;
}

export type GramCard = GramPoint | GramOverview | GramMissing;

/** Lesson S00: the four types of languages (D11). */
export interface TypologyCard {
  readonly title: string;
  readonly intro: string;
  readonly types: readonly {
    readonly id: string;
    readonly name: string;
    readonly flags: string;
    readonly summary: string;
    readonly learnFirst: string | null;
    readonly examples: readonly { readonly flag: string; readonly text: ExText; readonly tr: string | null; readonly analysis: Node }[];
    readonly languages: string | null;
  }[];
  readonly spectrum: { readonly label: string; readonly text: string } | null;
  readonly notes: readonly Node[];
}

/** One function in the lane of a language. */
export interface LaneRowModel {
  readonly fn: string;
  readonly title: string;
  readonly state: string;
  readonly fnState: string;
  readonly step: string;
  readonly feas: string;
  readonly light: string;
  readonly can: boolean;
}
/** The 📐 lane of one language on the home. */
export interface LaneHome {
  readonly lang: string;
  readonly name: string;
  readonly counts: string;
  readonly mixed: boolean;
  readonly rows: readonly LaneRowModel[];
}

export interface GrammarPort extends WordPort {
  /** a function's card in one language (compact: in a lesson) */
  card(code: string, fn: string, o?: { readonly compact?: boolean }): GramCard;
  /** the four types of languages (null: the course has no typology) */
  typology(): TypologyCard | null;
  /** #/fn: the language shown (null: no such function), its rail outside the frame, the tutor's intents for ⋮ */
  fnPage(
    fn: string,
    code: string | null,
  ): {
    readonly lang: string;
    readonly rail: RailModel | null;
    readonly acts: readonly ViewAct[];
    /** what the old files still to port draw under the page (95_claude.js: the ⇄ comparison and ✨ more sentences), drawn by
        them until their port */
    readonly foreign: readonly Node[];
  } | null;
  /** #/grammar: the language shown, its rail, the functions of its open lessons */
  lane(code: string | null): {
    readonly lang: string;
    readonly label: string;
    readonly name: string;
    readonly rail: RailModel | null;
    readonly rows: readonly LaneRowModel[];
    readonly mixed: boolean;
  };
  /** the 📐 lane of every language studied, on the course's home */
  laneHome(): readonly LaneHome[];
  practiseFn(code: string, fn: string): void;
  practiseMixed(code: string): void;
  /** the rail of a run's theory card (outside the frame; null in the frame: the strip picks) */
  rail(current: string, onPick: (code: string) => void): RailModel | null;
  /** the language the course explains in (D19): the lang of its texts */
  explainLang(): string;
  /** an ⓘ hint of the frame with this text */
  hint(text: string): Node;
  go(hash: string): void;
  back(): void;
  setLang(code: string): void;
  /** the view's actions for the frame's ⋮ */
  menu(acts: readonly ViewAct[]): void;
}
