/**
 * The institutions area's screens of "reports" (UI-4, docs/adr/095, 096, 097): the school's reports and the staff's
 * workload, learning across the school, the anonymous course evaluations, the exports and the learning record store, and
 * the counsellor's wellbeing alerts — the workspace's Reports section (src/ui/screens/inst/spaces.ts), its sub-tabs in the
 * order of the nav entries below; the learner's evaluation form sits in their school space's Classes. Their elements come
 * with the lazy piece build/inst-reports.js (./inst-elements.ts); words in i18n/inst-reports (and the server's own of
 * i18n/inst-programme, inst-lrs and inst-wellbeing). Paths start with 'reports', but the alerts' (#/inst/wellbeing…), which
 * the notifications already link to (src/features/communication/domain/links.ts).
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { learningShows, wellbeingShows } from './inst-shows.ts';

const STAFF: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];
const MANAGERS: readonly Role[] = ['owner', 'admin'];

const screen = (
  name: string,
  path: string,
  title: string,
  roles: readonly Role[],
  more: Pick<InstScreenDef, 'nav' | 'parent' | 'shows'> = {},
): InstScreenDef => ({
  id: 'reports.' + name,
  area: 'reports',
  path,
  tag: 'noema-inst-reports-' + name,
  title: 'inst.reports.' + title,
  roles,
  kinds: ['school', 'centre', 'university'],
  ...more,
});

export const REPORTS_SCREENS: readonly InstScreenDef[] = [
  screen('school', 'reports', 'school.title', STAFF, { nav: { label: 'inst.reports.nav.school', icon: 'report', order: 70 } }),
  screen('learning', 'reports/learning', 'learning.title', STAFF, {
    nav: { label: 'inst.reports.nav.learning', icon: 'target', order: 71 },
    shows: learningShows,
  }),
  screen('evaluations', 'reports/evaluations', 'eval.title', STAFF, {
    nav: { label: 'inst.reports.nav.evaluations', icon: 'chat', order: 72 },
  }),
  screen('moderation', 'reports/evaluations/review', 'eval.reviewTitle', STAFF, { parent: 'reports.evaluations' }),
  screen('evaluation', 'reports/evaluations/:evaluationId', 'eval.results', STAFF, { parent: 'reports.evaluations' }),
  screen('exports', 'reports/exports', 'exports.title', MANAGERS, {
    nav: { label: 'inst.reports.nav.exports', icon: 'download', order: 73 },
  }),
  screen('wellbeing', 'wellbeing', 'wb.title', STAFF, {
    nav: { label: 'inst.reports.nav.wellbeing', icon: 'people', order: 74 },
    shows: wellbeingShows,
  }),
  screen('alert', 'wellbeing/alert/:alertId', 'wb.one', STAFF, { parent: 'reports.wellbeing' }),
  screen('answer', 'reports/evaluate/:evaluationId?', 'eval.mineTitle', ['learner'], {
    nav: { label: 'inst.reports.nav.answer', icon: 'chat', order: 75 },
  }),
];
