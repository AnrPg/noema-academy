/**
 * Every module of screens of the institutions area (docs/adr/054), in the order of their nav: the area's home, then one
 * module per area. Each area adds its screens in its own module (src/features/<feature>/ui/inst.ts), never here.
 */
import { HOME_SCREENS, instRegistry, type InstRegistry } from '../ui/screens/inst/index.ts';
import { TUTOR_SCREENS } from '../features/tutoring/ui/inst.ts';
import { CLASS_SCREENS } from '../features/classroom/ui/inst.ts';
import { ASSIGN_SCREENS } from '../features/assignments/ui/inst.ts';
import { GRADES_SCREENS } from '../features/gradebook/ui/inst.ts';
import { ADMIN_SCREENS } from '../features/org/ui/inst.ts';
import { NOTIFY_SCREENS } from '../features/communication/ui/inst.ts';
import { TEACH_SCREENS } from '../features/planning/ui/inst.ts';
import { CATALOG_SCREENS } from '../features/pedagogy/ui/inst.ts';
import { TRAINING_SCREENS } from '../features/teacher-dev/ui/inst.ts';
import { SCHOOL_SCREENS } from '../features/org/ui/school-inst.ts';
import { ENROL_SCREENS } from '../features/enrolment/ui/inst.ts';
import { PROG_SCREENS } from '../features/enrolment/ui/prog-inst.ts';
import { LMS_SCREENS } from '../features/integrations/ui/inst.ts';
import { GRAD_SCREENS } from '../features/credentials/ui/grad-inst.ts';
import { CRED_SCREENS } from '../features/credentials/ui/cred-inst.ts';
import { QA_SCREENS } from '../features/analytics/ui/qa-inst.ts';

export const INST_MODULES = [
  HOME_SCREENS,
  TUTOR_SCREENS,
  CLASS_SCREENS,
  ASSIGN_SCREENS,
  GRADES_SCREENS,
  ADMIN_SCREENS,
  NOTIFY_SCREENS,
  TEACH_SCREENS,
  CATALOG_SCREENS,
  TRAINING_SCREENS,
  SCHOOL_SCREENS,
  ENROL_SCREENS,
  PROG_SCREENS,
  LMS_SCREENS,
  GRAD_SCREENS,
  CRED_SCREENS,
  QA_SCREENS,
] as const;

export const instScreens = (): InstRegistry => instRegistry(INST_MODULES);
