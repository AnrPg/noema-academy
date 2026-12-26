/**
 * THE LEGACY ADAPTER of the language course's screens (P2 of the redesign, docs/TECH_DEBT.md TD-12): every port of
 * LangScreenPorts (src/ports/lang-screens/views.ts) answered over the older course runtime (window.NoemaLang and the
 * course runtime of the page, base.ts; typed by runtime.ts). One module per group of views beside this
 * one; each group adds its line below. legacyCourseOf wires the course of a page once (its runtime, its page shell, its
 * ports) over what the page's screens do for it (PageScreens: the composition root hands them). When the languages
 * feature's domain is ready (P1), this adapter is pointed at it and then goes.
 */
import type { CoursePort, WordPort } from '../../ports/lang-screens/course.ts';
import type { ExModel, ExSpec } from '../../ports/lang-screens/exercises.ts';
import type { CourseParts } from '../../ports/lang-screens/parts.ts';
import type { ProdRunModel } from '../../ports/lang-screens/polyprod.ts';
import type { SpeechPort } from '../../ports/lang-screens/speech.ts';
import type { LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { aspectTools } from './aspects.ts';
import { claudePageOf, legacyClaude } from './claude.ts';
import { legacyDrills } from './drills.ts';
import { legacyExercises } from './exercises.ts';
import { legacyGrammar } from './grammar.ts';
import { legacyHome, type HomeFrame } from './home.ts';
import { lanesTools } from './lanes.ts';
import { legacyLessons } from './lessons.ts';
import { legacyPolyProd } from './polyprod.ts';
import { legacyPolyEx } from './polyprod-ex.ts';
import { legacyRuns, showRunOn, type RunItem } from './runs.ts';
import { legacyShell, type CourseScreens, type LegacyShell } from './shell.ts';
import { courseRuntime, langUiGlobal, type BaseWin, type LangUiGlobal, type PageRuntime } from './base.ts';
import type { LegacyLangRuntime } from './runtime.ts';
import { legacyScript, legacyTyping, registerScriptWidgets, scriptStepEl } from './script.ts';
import { legacySpeech, registerSpeechWidgets, sessionSpeechSteps, type CourseSpeech, type SpeechRuntime } from './speech.ts';
import { legacyWords } from './words.ts';
import { registerDeepWidgets, type ItemWidgets, type PortsNow } from './parts.ts';

export type { LegacyLangRuntime } from './runtime.ts';

/** What the page's screens do for the course (the composition root hands them: src/composition/lang-activities-root.ts). */
export interface PageScreens extends CourseScreens {
  /** puts the tutor's drawer on the page with the course's ports (src/ui/screens/languages/lang-prod.ts tutorDrawer) */
  tutorDrawer(ports: LangScreenPorts): void;
  /** the frame around the course: its sheet and its line icons */
  readonly frame: HomeFrame;
  /** the device's key-value store and the error reports (NoemaCore.storage.kv, NoemaCore.errors) */
  readonly kv: { get(k: string): string | null; set(k: string, v: string): void };
  report(e: unknown, where: string): void;
  /** folds a text as the search does (its script, its scholarly transliteration and plain Latin match) */
  fold(text: string): string;
  /** the card of a word over the page (src/ui/screens/languages/lang-word-pop.ts) */
  wordCard(ports: LangScreenPorts, code: string, lex: string, title: string): void;
  /** a run of production items in place of what host holds (lang-prod.ts prodRunIn) */
  prodRun(host: HTMLElement, ports: LangScreenPorts, model: ProdRunModel): void;
  /** the parts the models carry, with the course's ports (src/ui/screens/languages/lang-parts.ts courseParts) */
  parts(ports: () => LangScreenPorts): CourseParts;
}

/** The course of a page: its runtime (the open course's state), its page shell and its ports, wired once. */
export interface LegacyCourseOf {
  readonly rt: PageRuntime;
  readonly shell: LegacyShell;
  ports(): LangScreenPorts;
  /** the page's public course runtime (window.NoemaLangUI), set the first time */
  global(): LangUiGlobal;
}

const wired = new WeakMap<Window, LegacyCourseOf>();
/** The course of a page, wired once (the runtime reaches the shell and the ports through its doors, never through the page). */
export function legacyCourseOf(win: Window, screens: PageScreens): LegacyCourseOf {
  const have = wired.get(win);
  if (have) return have;
  let made: LangScreenPorts | null = null;
  const ports = (): LangScreenPorts => (made ??= legacyLangPorts(rt, win, shell, screens));
  const parts = screens.parts(ports);
  const rt: PageRuntime = courseRuntime(win as BaseWin, {
    shell: () => shell,
    ports,
    parts: () => parts,
    wordCard: (code, lex, title) => {
      screens.wordCard(ports(), code, lex, title);
    },
    prodRun: (host, model) => {
      screens.prodRun(host, ports(), model);
    },
  });
  const shell: LegacyShell = legacyShell(rt, win, ports, screens);
  const course: LegacyCourseOf = {
    rt,
    shell,
    ports,
    global: () => langUiGlobal(win, rt, shell, ports),
  };
  wired.set(win, course);
  return course;
}

/** The ports of the open course's views over the runtime of a page and its shell (legacyCourseOf makes them once). */
export function legacyLangPorts(rt: LegacyLangRuntime, win: Window, shell: LegacyShell, screens: PageScreens): LangScreenPorts {
  const base = shell.course;
  let speech: SpeechPort | null = null; // made below (it needs the course port, which needs the runs, which need the exercises)
  const widgets: ItemWidgets = {}, // the item types other groups draw (script, speech, depth): registered below
    P: PortsNow = () => ports; // the ports of this course, for the pieces the models hand the screens (made below)
  const ex = legacyExercises(
      rt,
      {
        params: (code, params, o) => rt.parts().params(code, params, o),
        typeIn: (code, o) => rt.parts().typeIn(code, o).el,
        widgets,
        doc: win.document,
      },
      (code, lex, box) => {
        speech?.introduced(code, lex, box);
      },
    ).port,
    polyEx = legacyPolyEx(rt, win, ex); // the polyglot and production items (polyprod-ex.ts)
  const exercises = Object.freeze({
    ...wordPort(base),
    ...ex,
    exercise: (spec: ExSpec): ExModel => (spec.kind === 'item' ? polyEx(spec.it) : null) ?? ex.exercise(spec),
  });
  const runs = legacyRuns(rt, exercises, {
    show: () => {
      showRunOn(win, rt, (r, host) => screens.view(r, host));
    },
    speechSteps: day => sessionSpeechSteps(ports.speech, day) as unknown as RunItem[], // a speech item is an item of the runs
    scriptStep: (a, done) => scriptStepEl(rt.parts(), a, done),
    deepLabel: kind => ports.words.deepLabel(kind),
    doc: win.document,
  });
  const aspects = aspectTools(rt, P, { doc: win.document, fold: t => screens.fold(t) });
  const course: CoursePort = Object.freeze({
    ...base,
    menu: (acts: readonly ViewAct[]) => {
      rt.frameMenu(acts);
    },
    ...legacyDrills(rt),
    ...legacyLessons(rt, runs.port, P),
    ...lanesTools(rt),
    aspect: (code: string, a: string) => aspects.aspectPage(code, a),
    fold: (x: string) => aspects.fold(x),
  });
  const grammar = Object.freeze({ ...wordPort(base), hint: (t: string) => base.hint(t), ...legacyGrammar(rt, runs.port, P, win.document) });
  const own = rt as SpeechRuntime, // the runtime's names the script and speech groups read (script.ts, speech.ts)
    typing = legacyTyping(own);
  const words = Object.freeze(legacyWords(rt, P, win.document)),
    claude = legacyClaude(rt, claudePageOf(win));
  const ports: LangScreenPorts = Object.freeze({
    course,
    home: legacyHome(rt, {
      runs: runs.port,
      words,
      claude,
      frame: screens.frame,
      kv: screens.kv,
      report: (e, where) => {
        screens.report(e, where);
      },
    }),
    exercises,
    runs: runs.port,
    grammar,
    words,
    claude,
    polyprod: legacyPolyProd(rt, win, exercises, {
      tutorDrawer: () => {
        screens.tutorDrawer(ports);
      },
    }),
    script: legacyScript(own, course, typing, win),
    speech: (speech = legacySpeech(own, course, typing, pageSpeech(win), win)),
  });
  const mk = rt.parts();
  registerScriptWidgets(widgets, mk);
  registerSpeechWidgets(widgets, mk);
  registerDeepWidgets(widgets, mk);
  return ports;
}

/** The languages' speech service of the page (NoemaCore.languages.speech: one Speech port and one browser adapter, ADR 058). */
function pageSpeech(win: Window): CourseSpeech {
  const s = (win as Window & { NoemaCore?: { languages?: { speech?: unknown } } }).NoemaCore?.languages?.speech;
  if (!s) throw new Error('this build has no NoemaCore.languages.speech');
  return s as CourseSpeech;
}

/** What every port that draws foreign words shares (the course's own answers). */
const wordPort = (c: WordPort): WordPort => ({
  word: (code, text, o) => c.word(code, text, o),
  openWord: (code, lex) => {
    c.openWord(code, lex);
  },
  translit: () => c.translit(),
  setTranslit: on => {
    c.setTranslit(on);
  },
});
