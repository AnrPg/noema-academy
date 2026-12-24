/* noema-lite — what every service of the Roadmaps (jobs, sharing, import, From your sources) is made with: the curriculum
   module (read at call time), the world (src/ports/roadmap-world.ts), the learner's words and the clock. The app's root
   hands its I18n port and Clock; the connector and the node tools hand no words (the services fall back to English or the
   key: nothing there is for a learner). */
import type { RoadmapWorld } from '../../../ports/roadmap-world.ts';
import type { Translate } from '../domain/texts.ts';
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
  now(): number;
}

/** An error's words without an I18n port: its message. */
export const plainErr = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** A failure for the older callers, which catch and show `.message`. */
export const failure = (message: string): Error => new Error(message);
