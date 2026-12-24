/**
 * The elements of the institutions area's screens of "tutor" (docs/adr/054): the lazy piece build/inst-tutor.js
 * (src/composition/inst-tutor-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "tutor" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { TutorCalendar } from './inst-calendar.ts';
import { TutorClient, TutorLessons } from './inst-client.ts';
import { TutorClients } from './inst-clients.ts';
import { TutorHours } from './inst-hours.ts';
import { TutorLedger } from './inst-ledger.ts';
import { TutorMine } from './inst-mine.ts';
import { TutorLessonReport, TutorReport } from './inst-report.ts';

export const TUTOR_ELEMENTS: InstElements = {
  'noema-inst-tutor-clients': TutorClients,
  'noema-inst-tutor-calendar': TutorCalendar,
  'noema-inst-tutor-hours': TutorHours,
  'noema-inst-tutor-client': TutorClient,
  'noema-inst-tutor-ledger': TutorLedger,
  'noema-inst-tutor-report': TutorReport,
  'noema-inst-tutor-mine': TutorMine,
  'noema-inst-tutor-lessons': TutorLessons,
  'noema-inst-tutor-lesson-report': TutorLessonReport,
};
