/**
 * The elements of the institutions area's screens of "grades" (docs/adr/054): the lazy piece build/inst-grades.js
 * (src/composition/inst-grades-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "grades" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { GradesBoard } from './inst-board.ts';
import { GradesBook } from './inst-book.ts';
import { GradesDashboard } from './inst-dashboard.ts';
import { GradesLearner } from './inst-learner.ts';
import { GradesLock } from './inst-lock.ts';
import { GradesOutcomes } from './inst-outcomes.ts';
import { GradesQuality } from './inst-quality.ts';
import { GradesRecord } from './inst-record.ts';
import { GradesSetup } from './inst-setup.ts';
import { GradesWarnings } from './inst-warnings.ts';
import { GradesReports } from './inst-reports.ts';
import { GradesReport } from './inst-report.ts';
import { GradesNormalise } from './inst-normalise.ts';
import { GradesMyPortfolio, GradesPortfolio } from './inst-portfolio.ts';

export const GRADES_ELEMENTS: InstElements = {
  'noema-inst-grades-dashboard': GradesDashboard,
  'noema-inst-grades-board': GradesBoard,
  'noema-inst-grades-quality': GradesQuality,
  'noema-inst-grades-book': GradesBook,
  'noema-inst-grades-record': GradesRecord,
  'noema-inst-grades-setup': GradesSetup,
  'noema-inst-grades-lock': GradesLock,
  'noema-inst-grades-outcomes': GradesOutcomes,
  'noema-inst-grades-learner': GradesLearner,
  'noema-inst-grades-warnings': GradesWarnings,
  'noema-inst-grades-reports': GradesReports,
  'noema-inst-grades-report': GradesReport,
  'noema-inst-grades-normalise': GradesNormalise,
  'noema-inst-grades-myportfolio': GradesMyPortfolio,
  'noema-inst-grades-portfolio': GradesPortfolio,
};
