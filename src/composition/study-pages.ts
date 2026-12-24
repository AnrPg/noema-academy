/**
 * The entry of build/study.js (tools/esbuild.mjs, kind "lazy"): the study area's pages (src/features/study/ui), which the
 * page runs once, before it opens the first subject (NoemaCore.studyUi.ready(), src/composition/study-ui.ts). It hands
 * them over on self.__noemaStudyPiece, which the loader reads right after the script has run.
 */
import { createStudyUi } from '../features/study/ui/root.ts';
import { openSubjectPage } from './subject-page.ts';
import { createSubjectEngine } from './subject-engine.ts';
import { mountTutor } from './tutor.ts';
import { installActivities } from './activities.ts';
import { gradeAnswer } from './study-grade.ts';

/** what build/study.js hands the page */
export interface StudyPiece {
  readonly createStudyUi: typeof createStudyUi;
  /** the tutor of the open subject (src/composition/tutor.ts): only ever used with a subject open, so it comes with its pages */
  readonly mountTutor: typeof mountTutor;
  /** the open subject's page (src/composition/subject-page.ts): the loader opens it (NoemaCore.studyUi.openSubject()) */
  readonly openSubjectPage: typeof openSubjectPage;
  /** the activities of the open pack (src/composition/activities.ts): installed once, before the subject's engine starts */
  readonly installActivities: typeof installActivities;
  /** the open subject's engine (src/composition/subject-engine.ts), made once */
  readonly createSubjectEngine: typeof createSubjectEngine;
  /** an answer graded by the study domain (the activities' sim exercises: src/composition/study-grade.ts) */
  readonly gradeAnswer: typeof gradeAnswer;
}

(globalThis as { __noemaStudyPiece?: StudyPiece }).__noemaStudyPiece = {
  createStudyUi,
  mountTutor,
  openSubjectPage,
  installActivities,
  createSubjectEngine,
  gradeAnswer,
};
