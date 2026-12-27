/**
 * The elements of the institutions area's screens of "exam" (phase 4, UI-4): the lazy piece build/inst-exam.js
 * (src/composition/inst-exam-piece.ts) hands them to the area's frame, which defines them the first time a screen of "exam"
 * opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { ExamAccom } from './inst-accom.ts';
import { ExamAnalysis } from './inst-analysis.ts';
import { ExamAppeal, ExamAppeals } from './inst-appeals.ts';
import { ExamBlueprint } from './inst-blueprint.ts';
import { ExamDiagnosis } from './inst-diagnosis.ts';
import { ExamHub } from './inst-exam.ts';
import { ExamMine, ExamResult, ExamResults } from './inst-learner.ts';
import { ExamList } from './inst-list.ts';
import { ExamMarking } from './inst-marking.ts';
import { ExamSheet } from './inst-sheet.ts';
import { ExamVariants } from './inst-variants.ts';

export const EXAM_ELEMENTS: InstElements = {
  'noema-inst-exam-list': ExamList,
  'noema-inst-exam-appeals': ExamAppeals,
  'noema-inst-exam-appeal': ExamAppeal,
  'noema-inst-exam-mine': ExamMine,
  'noema-inst-exam-results': ExamResults,
  'noema-inst-exam-result': ExamResult,
  'noema-inst-exam-exam': ExamHub,
  'noema-inst-exam-blueprint': ExamBlueprint,
  'noema-inst-exam-variants': ExamVariants,
  'noema-inst-exam-accom': ExamAccom,
  'noema-inst-exam-sheet': ExamSheet,
  'noema-inst-exam-marking': ExamMarking,
  'noema-inst-exam-analysis': ExamAnalysis,
  'noema-inst-exam-diagnosis': ExamDiagnosis,
};
