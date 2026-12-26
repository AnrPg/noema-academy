/**
 * The views of an open language course (its own addresses: #/c/<id>, #/fn/<id>/<code>, #/script/<code> …) as Lit screens,
 * and the ports they read through (docs/LANGUAGES.md §8). The course's router parses the address into a CourseRoute and
 * mounts the screen of its view (src/ui/screens/languages/course-views.ts); each group of views reads through a port of its
 * own, listed in LangScreenPorts. Today one adapter answers them all over the older course runtime
 * (src/adapters/lang-legacy, on window.NoemaLang); later the languages feature's application services do, and the screens
 * do not change.
 */
import type { ClaudePort } from './claude.ts';
import type { CoursePort } from './course.ts';
import type { PolyProdPort } from './polyprod.ts';
import type { ScriptPort } from './script.ts';
import type { SpeechPort } from './speech.ts';
import type { WordsPort } from './words.ts';
import type { ExercisePort } from './exercises.ts';
import type { GrammarPort } from './grammar.ts';
import type { HomePort } from './home.ts';
import type { RunsPort } from './runs.ts';

/** A course address parsed: #/fn/past/he → { name: 'fn', arg: 'past', arg2: 'he' }; the home is { name: 'home' }. */
export interface CourseRoute {
  readonly name: string;
  readonly arg: string | null;
  readonly arg2: string | null;
}

/** The course's own views (#/<name>/…; src/ui/screens/languages/course-views.ts draws a screen for each), so that a course
    address given at the start (?subject=lang:<id>#/grammar/de) opens inside the frame (#/lang/<id>/grammar/de). */
export const COURSE_VIEW_NAMES = [
  'aspects',
  'c',
  'claude',
  'cmp',
  'deep',
  'deepen',
  'field',
  'fn',
  'grammar',
  'home',
  'lanes',
  'lesson',
  'listen',
  'node',
  'parts',
  'peculiar',
  'poly',
  'read',
  'recall',
  'run',
  'script',
  'settings',
  'sort',
  'w',
  'write',
] as const;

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
  /** the home of a combined course: one big card, the next lessons, the map; the rest in the frame's ⋮ (home.ts) */
  readonly home: HomePort;
  /** ✨ the course's Claude work: the task queue, refills, the languages a package added (claude.ts) */
  readonly claude: ClaudePort;
  /** ⇄ the compare lane, the polyglot drills, ✍️ writing, 📖 reading, 🎓 the language tutor (polyprod.ts) */
  readonly polyprod: PolyProdPort;
  /** 🔤 scripts and input: the script lane, letters and characters, script drills, the answer field (script.ts) */
  readonly script: ScriptPort;
  /** 🎧 listening and speaking: the lane, the settings, the speech exercises, the device's voices (speech.ts) */
  readonly speech: SpeechPort;
  /** the words: a node, a concept, a word's card, the field map, name them all, settings, peculiarities, depth (words.ts) */
  readonly words: WordsPort;
  /** the exercises: a model per exercise, its checks (exercises.ts) */
  readonly exercises: ExercisePort;
  /** the runs: today's session, a lesson's step, grammar practice (runs.ts) */
  readonly runs: RunsPort;
  /** the grammar: a function's page and card, the 📐 lanes (grammar.ts) */
  readonly grammar: GrammarPort;
}
