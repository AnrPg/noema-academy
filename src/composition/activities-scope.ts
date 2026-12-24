/**
 * The one interface through which the activities (src/composition/activities.ts) reach the open subject: its settings and
 * their save, its exercise indexes (src/composition/subject-page.ts, the SubjectScope that NoemaCore.studyUi.subject() gives)
 * and the pack's pictures. Kept apart from activities.ts so the study bridge holds only this.
 */
import type { SubjectScope } from './subject-page.ts';

/* i18n-ignore-start */ // names of the engine, not text

/** What the activities need from the open subject. */
export interface EngineScope {
  /** the learner's settings as this page holds them (S.settings); null before a subject is open */
  settings(): Record<string, unknown> | null;
  /** writes the settings soon (save()) */
  save(): void;
  /** a picture of the pack in the language read (MEDIA[id]), or undefined */
  media(id: string): unknown;
  /** the subject's indexes of the exercises (COURSE, EX, ALL_EX): the exercises this app cannot run leave them */
  exercises(): {
    readonly chapters: readonly { exercises?: { id: string; type: string; activity?: unknown }[]; _hidden?: number }[];
    readonly byId: Record<string, unknown>;
    readonly all: unknown[];
  } | null;
}

/* the pack's pictures in the language read: engine/src/40_views.js's top-level MEDIA (classic scripts share one global scope) */
declare const MEDIA: Record<string, unknown> | undefined;

/** EngineScope over the open subject's page (`subject()` is null before a subject opens) */
export const engineScope = (subject: () => SubjectScope | null): EngineScope => ({
  settings: () => (subject()?.S.settings as Record<string, unknown> | undefined) ?? null,
  save: () => {
    subject()?.save();
  },
  media: id => (typeof MEDIA !== 'undefined' ? MEDIA[id] : undefined),
  exercises: () => {
    const s = subject();
    return s
      ? {
          chapters: s.COURSE as unknown as readonly { exercises?: { id: string; type: string; activity?: unknown }[]; _hidden?: number }[],
          byId: s.EX,
          all: s.ALL_EX,
        }
      : null;
  },
});

/* i18n-ignore-end */
