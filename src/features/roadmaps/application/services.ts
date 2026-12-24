/* noema-lite — what every service of the Roadmaps (jobs, sharing, import, From your sources) is made with: the curriculum
   module (read at call time), the world (src/ports/roadmap-world.ts), the learner's words and the clock. The app's root
   hands its I18n port and Clock; the connector and the node tools hand no words (the services fall back to English or the
   key: nothing there is for a learner). */
import type { Clock } from '../../../ports/clock.ts';
import type { RoadmapWorld } from '../../../ports/roadmap-world.ts';
import { NoemaError, type ErrorCode } from '../../../kernel/errors.ts';
import type { TextParams, Translate } from '../domain/texts.ts';
import type { CurriculumApi } from './curriculum-api.ts';

export interface ServiceTexts {
  t: Translate;
  /** an error's words for the learner (its code's message, else its own text) */
  err(e: unknown): string;
}
export interface ServiceDeps {
  curriculum(): CurriculumApi;
  world: RoadmapWorld;
  /** the learner's words, read at the call (undefined: none in this runtime — English, or the key) */
  texts?: (() => ServiceTexts | undefined) | undefined;
  /** the time and the timers (the Clock port; a test hands a manual one) */
  clock: ServiceClock;
}
export type ServiceClock = Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'>;

/** An error's words without an I18n port: its message. */
export const plainErr = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** A failure the learner reads (ADR 004): a NoemaError whose code says what failed and whose message is the learner's words
    (the older callers catch and show `.message`; `NoemaError extends Error`). key: the i18n key of those words, kept in
    params so an error report (ErrorReporter, src/adapters/local/error-reporter.ts keeps `params`) names which text the
    learner was shown whatever their language; the text's own values are left out (names, addresses: not for reports). */
export const failure = (code: ErrorCode, message: string, key?: string): NoemaError =>
  new NoemaError(code, message, key ? { params: { key } } : {});
/** failure() with the words of a key: refusal(rt)('state.not_found', 'roadmap.notFound'). */
export const refusal =
  (rt: Translate) =>
  (code: ErrorCode, key: string, params?: TextParams): NoemaError =>
    failure(code, rt(key, params), key);
