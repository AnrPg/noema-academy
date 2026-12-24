/**
 * THE LEGACY ADAPTER of the language course's screens (P2 of the redesign, docs/TECH_DEBT.md TD-12): every port of
 * LangScreenPorts (src/ports/lang-screens/views.ts) answered over the older course runtime (window.NoemaLang and the
 * course state engine/lang hands over as window.NoemaLangUI.rt, runtime.ts). One module per group of views beside this
 * one; each group adds its line below. When the languages feature's domain is ready (P1), this adapter is pointed at it
 * and then goes.
 */
import type { CoursePort } from '../../ports/lang-screens/course.ts';
import type { LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { claudePageOf, legacyClaude } from './claude.ts';
import { legacyDrills } from './drills.ts';
import { legacyPolyProd } from './polyprod.ts';
import { legacyRuntime, type LegacyLangRuntime } from './runtime.ts';
import { legacyScript, legacyTyping, reportError } from './script.ts';
import { legacySpeech, type SpeechRuntime } from './speech.ts';
import { browserSpeech } from '../browser/speech.ts';
import { legacyWords } from './words.ts';

export { legacyRuntime, type LegacyLangRuntime } from './runtime.ts';

const made = new WeakMap<LegacyLangRuntime, LangScreenPorts>();

/** The ports of the open course's views over the runtime of this page (made once per runtime: they read its state live). */
export function legacyLangPorts(rt: LegacyLangRuntime, win: Window = window): LangScreenPorts {
  const have = made.get(rt);
  if (have) return have;
  const course: CoursePort = Object.freeze({
    ...(rt.COURSE_PORT as CoursePort),
    menu: (acts: readonly ViewAct[]) => {
      rt.frameMenu(acts);
    },
    ...legacyDrills(rt),
  });
  const own = rt as SpeechRuntime, // the names of engine/lang/99zz_rt.js the script and speech groups read (script.ts, speech.ts)
    typing = legacyTyping(own);
  const ports: LangScreenPorts = Object.freeze({
    course,
    words: Object.freeze(legacyWords(rt)),
    claude: legacyClaude(rt, claudePageOf(win)),
    polyprod: legacyPolyProd(rt, win),
    script: legacyScript(own, course, typing, win),
    speech: legacySpeech(
      own,
      course,
      typing,
      browserSpeech(win, (e, where) => {
        reportError(win, e, where, 'debug');
      }),
      win,
    ),
  });
  made.set(rt, ports);
  return ports;
}

/** The same, over a page (window.NoemaLangUI.rt). */
export const legacyLangPortsOf = (win: Window): LangScreenPorts => legacyLangPorts(legacyRuntime(win), win);
