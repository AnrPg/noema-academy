/**
 * The views of an open language course (its own addresses: #/c/<id>, #/fn/<id>/<code>, #/script/<code> …) as Lit screens,
 * and the ports they read through (docs/LANGUAGES.md §8). The course's router parses the address into a CourseRoute and
 * mounts the screen of its view (src/ui/screens/languages/course-views.ts); each group of views reads through a port of its
 * own, listed in LangScreenPorts. Today one adapter answers them all over the older course runtime
 * (src/adapters/lang-legacy, on window.NoemaLang); later the languages feature's application services do, and the screens
 * do not change.
 */
import type { CoursePort } from './course.ts';
import type { ExercisePort } from './exercises.ts';
import type { GrammarPort } from './grammar.ts';
import type { RunsPort } from './runs.ts';

/** A course address parsed: #/fn/past/he → { name: 'fn', arg: 'past', arg2: 'he' }; the home is { name: 'home' }. */
export interface CourseRoute {
  readonly name: string;
  readonly arg: string | null;
  readonly arg2: string | null;
}

/** One action a view hands the frame's ⋮ menu (main's calm style: one primary action on the page, the rest in ⋮). */
export interface ViewAct {
  readonly label: string;
  readonly icon?: string;
  /** a second line under the label (the frame's rows) */
  readonly sub?: string;
  run(): void;
}

/**
 * Every port of the course's views, one per group (each group of P2 adds its own line here and its interface in a file of
 * its own beside this one).
 */
export interface LangScreenPorts {
  /** the open course: its languages, its home, lessons, aspects, drills, words (course.ts) */
  readonly course: CoursePort;
  /** the exercises: a model per exercise, its checks (exercises.ts) */
  readonly exercises: ExercisePort;
  /** the runs: today's session, a lesson's step, grammar practice (runs.ts) */
  readonly runs: RunsPort;
  /** the grammar: a function's page and card, the 📐 lanes (grammar.ts) */
  readonly grammar: GrammarPort;
}
