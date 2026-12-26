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

const EVERYONE: readonly Role[] = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'];
const TEACHING: readonly Role[] = ['owner', 'admin', 'teacher'];

/** a screen of the area: grades.<name> at #/inst/<path>, element noema-inst-grades-<name> */
const screen = (
  name: string,
  path: string,
  title: string,
  roles: readonly Role[],
  more: Pick<InstScreenDef, 'nav' | 'parent'>,
): InstScreenDef => ({
  id: 'grades.' + name,
  area: 'grades',
  path,
  tag: 'noema-inst-grades-' + name,
  title: 'inst.grades.' + title,
  roles,
  ...more,
});

export const GRADES_SCREENS: readonly InstScreenDef[] = [
  screen('dashboard', 'grades', 'dash.title', EVERYONE, {
    nav: { label: 'inst.grades.nav', icon: 'report', order: 40, sub: 'inst.grades.navSub' },
  }),
  screen('board', 'grades/board', 'board.title', EVERYONE, {
    nav: { label: 'inst.grades.board.nav', icon: 'list', order: 41, sub: 'inst.grades.board.navSub' },
  }),
  screen('quality', 'grades/quality', 'quality.title', TEACHING, { parent: 'grades.dashboard' }),
  screen('book', 'grades/class/:classId', 'book.short', TEACHING, { parent: 'grades.dashboard' }),
  screen('record', 'grades/class/:classId/record', 'record.title', TEACHING, { parent: 'grades.book' }),
  screen('setup', 'grades/class/:classId/setup', 'setup.title', TEACHING, { parent: 'grades.book' }),
  screen('lock', 'grades/class/:classId/lock', 'lock.title', TEACHING, { parent: 'grades.book' }),
  screen('outcomes', 'grades/class/:classId/outcomes', 'outcomes.short', EVERYONE, { parent: 'grades.dashboard' }),
  screen('learner', 'grades/class/:classId/learner/:learnerId', 'learner.short', EVERYONE, { parent: 'grades.dashboard' }),
  // UI-4 (docs/adr/091): early warnings (the gradebook's column and this weekly digest: staff only), progress reports and
  // the family's view of a sent one, normalisation, the portfolio (the learner's own, and a learner's for the staff)
  screen('warnings', 'grades/warnings', 'warn.digestTitle', TEACHING, {
    nav: { label: 'inst.grades.warn.nav', icon: 'flag', order: 42, sub: 'inst.grades.warn.navSub' },
  }),
  screen('reports', 'grades/class/:classId/reports', 'reports.short', TEACHING, { parent: 'grades.book' }),
  screen('normalise', 'grades/class/:classId/normalise', 'norm.short', TEACHING, { parent: 'grades.book' }),
  screen('report', 'grades/report/:reportId', 'reports.one', EVERYONE, { parent: 'grades.dashboard' }),
  screen('myportfolio', 'grades/portfolio', 'pf.mine', ['learner'], {
    nav: { label: 'inst.grades.pf.nav', icon: 'star', order: 43, sub: 'inst.grades.pf.navSub' },
  }),
  screen('portfolio', 'grades/portfolio/:learnerId', 'pf.short', EVERYONE, { parent: 'grades.dashboard' }),
];
