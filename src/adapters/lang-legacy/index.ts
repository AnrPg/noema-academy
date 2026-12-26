/**
 * THE LEGACY ADAPTER of the language course's screens (P2 of the redesign, docs/TECH_DEBT.md TD-12): every port of
 * LangScreenPorts (src/ports/lang-screens/views.ts) answered over the older course runtime (window.NoemaLang and the
 * course runtime of the page, base.ts; typed by runtime.ts). One module per group of views beside this
 * one; each group adds its line below. When the languages feature's domain is ready (P1), this adapter is pointed at it
 * and then goes.
 */
import type { CoursePort, WordPort } from '../../ports/lang-screens/course.ts';
import type { ExModel, ExSpec } from '../../ports/lang-screens/exercises.ts';
import type { SpeechPort } from '../../ports/lang-screens/speech.ts';
import type { LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { aspectTools } from './aspects.ts';
import { claudePageOf, legacyClaude } from './claude.ts';
import { legacyDrills } from './drills.ts';
import { arrangeClassicHomes } from './classic-home.ts';
import { watchExerciseAsk } from './exercise-ask.ts';
import { legacyExercises } from './exercises.ts';
import { legacyGrammar } from './grammar.ts';
import { legacyHome } from './home.ts';
import { lanesTools } from './lanes.ts';
import { legacyLessons } from './lessons.ts';
import { legacyPolyProd } from './polyprod.ts';
import { legacyPolyEx } from './polyprod-ex.ts';
import { legacyRuns, showRunOn, type RunItem } from './runs.ts';
import { legacyShell, type LegacyShell, type ShellRuntime } from './shell.ts';
import { legacyRuntime } from './base.ts';
import type { LegacyLangRuntime } from './runtime.ts';
import { legacyScript, legacyTyping, registerScriptWidgets, scriptStepEl } from './script.ts';
import { legacySpeech, registerSpeechWidgets, sessionSpeechSteps, type CourseSpeech, type SpeechRuntime } from './speech.ts';
import { legacyWords } from './words.ts';
import { paramsBlock, registerDeepWidgets, scriptInput, type ItemWidgets, type PortsNow } from './parts.ts';

export { langUiGlobal, legacyRuntime } from './base.ts';
export type { LegacyLangRuntime } from './runtime.ts';

const made = new WeakMap<LegacyLangRuntime, LangScreenPorts>();

/** The ports of the open course's views over the runtime of this page (made once per runtime: they read its state live). */
export function legacyLangPorts(rt: LegacyLangRuntime, win: Window = window): LangScreenPorts {
  const have = made.get(rt);
  if (have) return have;
  const shell = legacyShell(rt as ShellRuntime, win, () => ports), // the page shell (router, home, top bar) and the course port's base
    base = shell.course;
  let speech: SpeechPort | null = null; // made below (it needs the course port, which needs the runs, which need the exercises)
  const widgets: ItemWidgets = {}, // the item types other groups draw (script, speech, depth): registered below
    P: PortsNow = () => ports; // the ports of this course, for the pieces the models hand the screens (made below)
  const ex = legacyExercises(
      rt,
      {
        params: (code, params, o) => paramsBlock(win.document, P(), code, params, o),
        typeIn: (code, o) => scriptInput(win.document, P(), code, o).el,
        widgets,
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
      showRunOn(win, rt);
    },
    speechSteps: day => sessionSpeechSteps(ports.speech, day) as unknown as RunItem[], // a speech item is an item of the runs
    scriptStep: (a, done) => scriptStepEl(win.document, ports.script, a, done),
    deepLabel: kind => ports.words.deepLabel(kind),
  });
  const aspects = aspectTools(rt, P);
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
  const grammar = Object.freeze({ ...wordPort(base), hint: (t: string) => base.hint(t), ...legacyGrammar(rt, runs.port, P) });
  const own = rt as SpeechRuntime, // the runtime's names the script and speech groups read (script.ts, speech.ts)
    typing = legacyTyping(own);
  const words = Object.freeze(legacyWords(rt, P)),
    claude = legacyClaude(rt, claudePageOf(win));
  const ports: LangScreenPorts = Object.freeze({
    course,
    home: legacyHome(rt, { runs: runs.port, words, claude }),
    exercises,
    runs: runs.port,
    grammar,
    words,
    claude,
    polyprod: legacyPolyProd(rt, win, exercises),
    script: legacyScript(own, course, typing, win),
    speech: (speech = legacySpeech(own, course, typing, pageSpeech(win), win)),
    shell: shell.page,
  });
  registerScriptWidgets(widgets, win.document, ports.script);
  registerSpeechWidgets(widgets, win.document, ports.speech);
  registerDeepWidgets(widgets, win.document, P);
  arrangeClassicHomes(rt, ports.home); // the whole page's home (shell: false), as 99_qa.js arranged it
  watchExerciseAsk(win.document, rt, ports.polyprod, course); // "Ask <character>" on every exercise of a run in the frame
  made.set(rt, ports);
  return ports;
}

/** The page shell of the open course over a page (the runtime's doors call it, base.ts: NoemaShell.area5's langShell). */
export const legacyShellOf = (win: Window): LegacyShell => legacyShell(legacyRuntime(win), win, () => legacyLangPortsOf(win));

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

/** The same, over the course runtime of a page (base.ts). */
export const legacyLangPortsOf = (win: Window): LangScreenPorts => legacyLangPorts(legacyRuntime(win), win);
