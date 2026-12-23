/**
 * The institutions area's screens of "grades" (docs/adr/054, docs/handoff/ui2-screens.md): the gradebook, outcome progress and the pending-work board (docs/adr/045, 046).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-grades/en.arb, its test). Paths start with 'grades'.
 *
 * The dashboard (docs/adr/051) is the area's home for every role; each tile's number opens its source (inst-view.ts
 * sourceScreen). Content quality (docs/adr/048) is for teachers and managers.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { GradesBoard } from './inst-board.ts';
import { GradesBook } from './inst-book.ts';
import { GradesDashboard } from './inst-dashboard.ts';
import { GradesLearner } from './inst-learner.ts';
import { GradesLock } from './inst-lock.ts';
import { GradesOutcomes } from './inst-outcomes.ts';
import { GradesQuality } from './inst-quality.ts';
import { GradesRecord } from './inst-record.ts';
import { GradesSetup } from './inst-setup.ts';

const EVERYONE: readonly Role[] = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'];
const TEACHING: readonly Role[] = ['owner', 'admin', 'teacher'];

/** a screen of the area: grades.<name> at #/inst/<path>, element noema-inst-grades-<name> */
const screen = (
  name: string,
  path: string,
  element: CustomElementConstructor,
  title: string,
  roles: readonly Role[],
  more: Pick<InstScreenDef, 'nav' | 'parent'>,
): InstScreenDef => ({
  id: 'grades.' + name,
  area: 'grades',
  path,
  tag: 'noema-inst-grades-' + name,
  element,
  title: 'inst.grades.' + title,
  roles,
  ...more,
});

export const GRADES_SCREENS: readonly InstScreenDef[] = [
  screen('dashboard', 'grades', GradesDashboard, 'dash.title', EVERYONE, {
    nav: { label: 'inst.grades.nav', icon: 'report', order: 40, sub: 'inst.grades.navSub' },
  }),
  screen('board', 'grades/board', GradesBoard, 'board.title', EVERYONE, {
    nav: { label: 'inst.grades.board.nav', icon: 'list', order: 41, sub: 'inst.grades.board.navSub' },
  }),
  screen('quality', 'grades/quality', GradesQuality, 'quality.title', TEACHING, { parent: 'grades.dashboard' }),
  screen('book', 'grades/class/:classId', GradesBook, 'book.short', TEACHING, { parent: 'grades.dashboard' }),
  screen('record', 'grades/class/:classId/record', GradesRecord, 'record.title', TEACHING, { parent: 'grades.book' }),
  screen('setup', 'grades/class/:classId/setup', GradesSetup, 'setup.title', TEACHING, { parent: 'grades.book' }),
  screen('lock', 'grades/class/:classId/lock', GradesLock, 'lock.title', TEACHING, { parent: 'grades.book' }),
  screen('outcomes', 'grades/class/:classId/outcomes', GradesOutcomes, 'outcomes.short', EVERYONE, { parent: 'grades.dashboard' }),
  screen('learner', 'grades/class/:classId/learner/:learnerId', GradesLearner, 'learner.short', EVERYONE, { parent: 'grades.dashboard' }),
];
