/**
 * The elements of the institutions area's screens of "reports" (UI-4): the lazy piece build/inst-reports.js
 * (src/composition/inst-reports-piece.ts) hands them to the area's frame. The screens' entries are in ./inst.ts.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { ReportsSchool } from './inst-school.ts';
import { ReportsLearning } from './inst-learning.ts';
import { ReportsAnswer, ReportsEvaluation, ReportsEvaluations, ReportsModeration } from './inst-evaluations.ts';
import { ReportsExports } from './inst-exports.ts';
import { ReportsWellbeing } from './inst-wellbeing.ts';

class ReportsAlert extends ReportsWellbeing {}

export const REPORTS_ELEMENTS: InstElements = {
  'noema-inst-reports-school': ReportsSchool,
  'noema-inst-reports-learning': ReportsLearning,
  'noema-inst-reports-evaluations': ReportsEvaluations,
  'noema-inst-reports-moderation': ReportsModeration,
  'noema-inst-reports-evaluation': ReportsEvaluation,
  'noema-inst-reports-exports': ReportsExports,
  'noema-inst-reports-wellbeing': ReportsWellbeing,
  'noema-inst-reports-alert': ReportsAlert,
  'noema-inst-reports-answer': ReportsAnswer,
};
