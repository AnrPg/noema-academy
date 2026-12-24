/**
 * THE RUNS OF A LANGUAGE COURSE (docs/LANGUAGES.md §6.7, §7.5, D22): today's session (reviews, new words in every language
 * one after the other, then the day's extras), a lesson's step of its ladder (its words, their practice, its theory, its
 * drills and the check), and a block of grammar practice. A run is a queue the port keeps; the screen asks it for the
 * next step, shows it, and hands each answer back (the run records it and may ask a wrong one once more, a little later).
 * A run has no address of its own: it is shown in the course's page until it ends or is stopped.
 */
import type { RunResult } from './course.ts';
import type { ExModel } from './exercises.ts';

export type RunKind = 'session' | 'lesson' | 'practice';

/** An action at the end of a run (or of its notice). */
export interface RunAction {
  readonly label: string;
  readonly primary: boolean;
  readonly cls?: string;
  readonly step?: string;
  readonly run: () => void;
}

/** The end of a session or of a practice block. */
export interface RunSummary {
  /** the box's classes (lx-result, lx-practicedone) */
  readonly cls: string;
  readonly title: string;
  readonly text: string | null;
  readonly rows: readonly { readonly text: string; readonly fn?: string; readonly lang?: string }[];
  /** the words met before they were taught (D20), as the course lists them */
  readonly newWords: Node | null;
  readonly actions: readonly RunAction[];
}

export type RunStep =
  /** an exercise: the small line above it (language, review, once more …) and its model */
  | {
      readonly t: 'ex';
      readonly which: string;
      readonly model: ExModel;
      /** more data-* of the exercise's box (check, poly) */
      readonly data: Readonly<Record<string, string>>;
    }
  /** theory to read (a lesson's step "tr"): a grammar point in the languages that learn it (fn null: the four types) */
  | { readonly t: 'read'; readonly fn: string | null; readonly langs: readonly string[] }
  /** a notice before a part of the run (the lesson check): its title, its text, its button */
  | { readonly t: 'note'; readonly title: string; readonly text: string; readonly button: string }
  | { readonly t: 'end'; readonly lesson: RunResult | null; readonly summary: RunSummary | null };

export interface LangRun {
  readonly kind: RunKind;
  /** the lesson it runs (null: not a lesson) */
  readonly node: string | null;
  /** the title shown above the stage ('' : none) */
  readonly title: string;
  /** how far it is, percent */
  progress(): number;
  /** the next step (the queue moves on) */
  next(): RunStep;
  /** the answer of the exercise on screen: recorded; 'next' when the run goes on at once (a new word met), else 'wait'
      (the screen shows "Next →") */
  answer(ok: boolean): 'next' | 'wait';
  /** ✕: stored, back where the run was started from */
  stop(): void;
}

export interface RunsPort {
  /** the run on screen (null: none) */
  current(): LangRun | null;
  /** today's session of the languages it plans (only: a batch of that one node in the language shown) */
  session(plan: object, o?: { readonly only?: string | null }): void;
  /** the next step of a lesson's ladder for these languages (checkOnly: the check; step: that step when it is open) */
  lesson(node: string, langs: readonly string[], o?: { readonly checkOnly?: boolean; readonly step?: string | null }): void;
  /** a block of grammar practice over items langcore made */
  practice(items: readonly object[], o: { readonly title: string; readonly back?: string; readonly again?: (() => void) | null }): void;
  /** ▶ practise one function in one language */
  practiseFn(code: string, fn: string): void;
  /** ▶ mixed practice of the functions of a language that can be practised now */
  practiseMixed(code: string): void;
  /** the grammar step of a daily plan (§7.5 step 3): one function with the words just learned, as the run's items */
  grammarItems(plan: object): readonly object[];
}
