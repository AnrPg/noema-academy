/**
 * THE LEGACY ADAPTER of the language course's screens (P2 of the redesign, docs/TECH_DEBT.md TD-12): every port of
 * LangScreenPorts (src/ports/lang-screens/views.ts) answered over the older course runtime (window.NoemaLang and the
 * course state engine/lang hands over as window.NoemaLangUI.rt, runtime.ts). One module per group of views beside this
 * one; each group adds its line below. When the languages feature's domain is ready (P1), this adapter is pointed at it
 * and then goes.
 */
import type { CoursePort, WordPort } from '../../ports/lang-screens/course.ts';
import type { LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { legacyDrills } from './drills.ts';
import { legacyExercises } from './exercises.ts';
import { legacyGrammar } from './grammar.ts';
import { legacyLessons } from './lessons.ts';
import { legacyRuns } from './runs.ts';
import { legacyRuntime, type LegacyLangRuntime } from './runtime.ts';

export { legacyRuntime, type LegacyLangRuntime } from './runtime.ts';

const made = new WeakMap<LegacyLangRuntime, LangScreenPorts>();

/** The ports of the open course's views over the runtime of this page (made once per runtime: they read its state live). */
export function legacyLangPorts(rt: LegacyLangRuntime): LangScreenPorts {
  const have = made.get(rt);
  if (have) return have;
  const base = rt.COURSE_PORT as CoursePort;
  const exercises = Object.freeze({ ...wordPort(base), ...legacyExercises(rt).port });
  const runs = legacyRuns(rt, exercises);
  const course: CoursePort = Object.freeze({
    ...base,
    menu: (acts: readonly ViewAct[]) => {
      rt.frameMenu(acts);
    },
    ...legacyDrills(rt),
    ...legacyLessons(rt, runs.port),
  });
  const grammar = Object.freeze({ ...wordPort(base), hint: (t: string) => base.hint(t), ...legacyGrammar(rt, runs.port) });
  const ports: LangScreenPorts = Object.freeze({ course, exercises, runs: runs.port, grammar });
  made.set(rt, ports);
  return ports;
}

/** What every port that draws foreign words shares (the course's own answers). */
const wordPort = (c: CoursePort): WordPort => ({
  word: (code, text, o) => c.word(code, text, o),
  openWord: (code, lex) => {
    c.openWord(code, lex);
  },
  translit: () => c.translit(),
  setTranslit: on => {
    c.setTranslit(on);
  },
});

/** The same, over a page (window.NoemaLangUI.rt). */
export const legacyLangPortsOf = (win: Window): LangScreenPorts => legacyLangPorts(legacyRuntime(win));
