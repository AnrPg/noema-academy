/**
 * Every area's elements of the institutions area at once (docs/adr/054), for the tests and for tools that run the screens
 * without the lazy pieces: the page itself never imports this module (each area's elements come with build/inst-<area>.js).
 */
import type { InstElements, InstScreenPiece } from '../ui/screens/inst/registry.ts';
import { TUTOR_ELEMENTS } from '../features/tutoring/ui/inst-elements.ts';
import { CLASS_ELEMENTS } from '../features/classroom/ui/inst-elements.ts';
import { ASSIGN_ELEMENTS } from '../features/assignments/ui/inst-elements.ts';
import { GRADES_ELEMENTS } from '../features/gradebook/ui/inst-elements.ts';
import { ADMIN_ELEMENTS } from '../features/org/ui/inst-elements.ts';
import { NOTIFY_ELEMENTS } from '../features/communication/ui/inst-elements.ts';
import { TEACH_ELEMENTS } from '../features/planning/ui/inst-elements.ts';
import { CATALOG_ELEMENTS } from '../features/pedagogy/ui/inst-elements.ts';
import { TRAINING_ELEMENTS } from '../features/teacher-dev/ui/inst-elements.ts';
import { SCHOOL_ELEMENTS } from '../features/org/ui/school-elements.ts';
import { ENROL_ELEMENTS } from '../features/enrolment/ui/inst-elements.ts';
import { COMM_ELEMENTS } from '../features/communication/ui/inst-comm-elements.ts';
import { LOAD_ELEMENTS } from '../features/assignments/ui/inst-load-elements.ts';
import { EXAM_ELEMENTS } from '../features/assessment/ui/inst-elements.ts';
import { PROG_ELEMENTS } from '../features/enrolment/ui/prog-elements.ts';
import { PROG_SETUP_ELEMENTS } from '../features/enrolment/ui/prog-setup-elements.ts';
import { LMS_ELEMENTS } from '../features/integrations/ui/inst-elements.ts';

export const INST_ELEMENTS: Readonly<Partial<Record<InstScreenPiece, InstElements>>> = {
  tutor: TUTOR_ELEMENTS,
  class: CLASS_ELEMENTS,
  assign: ASSIGN_ELEMENTS,
  grades: GRADES_ELEMENTS,
  admin: ADMIN_ELEMENTS,
  notify: NOTIFY_ELEMENTS,
  teach: TEACH_ELEMENTS,
  catalog: CATALOG_ELEMENTS,
  training: TRAINING_ELEMENTS,
  school: SCHOOL_ELEMENTS,
  enrol: ENROL_ELEMENTS,
  comm: COMM_ELEMENTS,
  load: LOAD_ELEMENTS,
  exam: EXAM_ELEMENTS,
  prog: PROG_ELEMENTS,
  'prog-setup': PROG_SETUP_ELEMENTS,
  lms: LMS_ELEMENTS,
};

/** an area's elements (or a piece's of its own, InstScreenDef.piece) without its piece */
export const loadInstArea = (piece: InstScreenPiece): Promise<InstElements> => Promise.resolve(INST_ELEMENTS[piece] ?? {});
