/**
 * The entry of build/study.js (tools/esbuild.mjs, kind "lazy"): the study area's pages (src/features/study/ui), which the
 * page runs once, before it opens the first subject (NoemaCore.studyUi.ready(), src/composition/study-ui.ts). It hands
 * them over on self.__noemaStudyPiece, which the loader reads right after the script has run.
 */
import { createStudyUi } from '../features/study/ui/root.ts';
import { openSubjectPage } from './subject-page.ts';
import { installSubjectEngine } from './subject-engine.ts';
import { mountTutor } from './tutor.ts';
import { installActivityGlobals } from './activities.ts';

/** what build/study.js hands the page */
export interface StudyPiece {
  readonly createStudyUi: typeof createStudyUi;
  /** the tutor of the open subject (src/composition/tutor.ts): only ever used with a subject open, so it comes with its pages */
  readonly mountTutor: typeof mountTutor;
  /** the open subject's page (src/composition/subject-page.ts): engine/engine.js opens it first thing */
  readonly openSubjectPage: typeof openSubjectPage;
  /** the activities of the open pack (src/composition/activities.ts): installed once, before the subject's engine starts */
  readonly installActivityGlobals: typeof installActivityGlobals;
  /** the open subject's engine names the older scripts call (src/composition/subject-engine.ts), put on the page once */
  readonly installSubjectEngine: typeof installSubjectEngine;
}

(globalThis as { __noemaStudyPiece?: StudyPiece }).__noemaStudyPiece = {
  createStudyUi,
  mountTutor,
  openSubjectPage,
  installActivityGlobals,
  installSubjectEngine,
};
