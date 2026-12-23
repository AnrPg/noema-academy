/**
 * The institutions area's screens of "tutor" (docs/adr/054, docs/handoff/ui2-screens.md): the private tutor: clients, bookings, the calendar, the ledger and progress reports (docs/adr/042–044).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-tutor/en.arb, its test). Paths start with 'tutor'.
 *
 * A tutor is a teacher or a manager of the tenant (owner, admin, teacher); the client's learner and guardian have their
 * own entries (My lessons, a client's page and a sent report for them). The server checks every operation.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { TutorCalendar } from './inst-calendar.ts';
import { TutorClient, TutorLessons } from './inst-client.ts';
import { TutorClients } from './inst-clients.ts';
import { TutorHours } from './inst-hours.ts';
import { TutorLedger } from './inst-ledger.ts';
import { TutorMine } from './inst-mine.ts';
import { TutorLessonReport, TutorReport } from './inst-report.ts';

const TUTORS: readonly Role[] = ['owner', 'admin', 'teacher'];
const CLIENTS: readonly Role[] = ['learner', 'guardian'];

export const TUTOR_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'tutor.clients',
    area: 'tutor',
    path: 'tutor',
    tag: 'noema-inst-tutor-clients',
    element: TutorClients,
    title: 'inst.tutor.clients.title',
    roles: TUTORS,
    nav: { label: 'inst.tutor.nav', icon: 'user', order: 10, sub: 'inst.tutor.navSub' },
  },
  {
    id: 'tutor.calendar',
    area: 'tutor',
    path: 'tutor/calendar',
    tag: 'noema-inst-tutor-calendar',
    element: TutorCalendar,
    title: 'inst.tutor.calendar.title',
    roles: TUTORS,
    nav: { label: 'inst.tutor.calendar.nav', icon: 'today', order: 11, sub: 'inst.tutor.calendar.navSub' },
  },
  {
    id: 'tutor.hours',
    area: 'tutor',
    path: 'tutor/hours',
    tag: 'noema-inst-tutor-hours',
    element: TutorHours,
    title: 'inst.tutor.hours.title',
    roles: TUTORS,
    parent: 'tutor.calendar',
  },
  {
    id: 'tutor.client',
    area: 'tutor',
    path: 'tutor/client/:clientId',
    tag: 'noema-inst-tutor-client',
    element: TutorClient,
    title: 'inst.tutor.client.title',
    roles: TUTORS,
    parent: 'tutor.clients',
  },
  {
    id: 'tutor.ledger',
    area: 'tutor',
    path: 'tutor/client/:clientId/ledger',
    tag: 'noema-inst-tutor-ledger',
    element: TutorLedger,
    title: 'inst.tutor.ledger.title',
    roles: TUTORS,
    parent: 'tutor.client',
  },
  {
    id: 'tutor.report',
    area: 'tutor',
    path: 'tutor/client/:clientId/report/:reportId?',
    tag: 'noema-inst-tutor-report',
    element: TutorReport,
    title: 'inst.tutor.report.title',
    roles: TUTORS,
    parent: 'tutor.client',
  },
  {
    id: 'tutor.mine',
    area: 'tutor',
    path: 'tutor/mine',
    tag: 'noema-inst-tutor-mine',
    element: TutorMine,
    title: 'inst.tutor.mine.title',
    roles: CLIENTS,
    nav: { label: 'inst.tutor.mine.nav', icon: 'today', order: 12, sub: 'inst.tutor.mine.navSub' },
  },
  {
    id: 'tutor.lessons',
    area: 'tutor',
    path: 'tutor/lessons/:clientId',
    tag: 'noema-inst-tutor-lessons',
    element: TutorLessons,
    title: 'inst.tutor.client.title',
    roles: CLIENTS,
    parent: 'tutor.mine',
  },
  {
    id: 'tutor.lessonReport',
    area: 'tutor',
    path: 'tutor/lessons/:clientId/report/:reportId',
    tag: 'noema-inst-tutor-lesson-report',
    element: TutorLessonReport,
    title: 'inst.tutor.report.title',
    roles: CLIENTS,
    parent: 'tutor.lessons',
  },
];
