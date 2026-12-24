/**
 * The institutions area's screens of "tutor" (docs/adr/054, docs/handoff/ui2-screens.md): the private tutor: clients, bookings, the calendar, the ledger and progress reports (docs/adr/042–044).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-tutor/en.arb, its test). Paths start with 'tutor'.
 *
 * A tutor is a teacher or a manager of the tenant (owner, admin, teacher); the client's learner and guardian have their
 * own entries (My lessons, a client's page and a sent report for them). The server checks every operation.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef, InstTenantKind } from '../../../ui/screens/inst/registry.ts';

const TUTORS: readonly Role[] = ['owner', 'admin', 'teacher'];
const CLIENTS: readonly Role[] = ['learner', 'guardian'];
/** private lessons are a tutoring practice's and a learning centre's, never a school's (S3-07) */
const KINDS: readonly InstTenantKind[] = ['tutor', 'centre'];

export const TUTOR_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'tutor.clients',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor',
    tag: 'noema-inst-tutor-clients',
    title: 'inst.tutor.clients.title',
    roles: TUTORS,
    nav: { label: 'inst.tutor.nav', icon: 'user', order: 10, sub: 'inst.tutor.navSub' },
  },
  {
    id: 'tutor.calendar',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/calendar',
    tag: 'noema-inst-tutor-calendar',
    title: 'inst.tutor.calendar.title',
    roles: TUTORS,
    nav: { label: 'inst.tutor.calendar.nav', icon: 'today', order: 11, sub: 'inst.tutor.calendar.navSub' },
  },
  {
    id: 'tutor.hours',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/hours',
    tag: 'noema-inst-tutor-hours',
    title: 'inst.tutor.hours.title',
    roles: TUTORS,
    parent: 'tutor.calendar',
  },
  {
    id: 'tutor.client',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/client/:clientId',
    tag: 'noema-inst-tutor-client',
    title: 'inst.tutor.client.title',
    roles: TUTORS,
    parent: 'tutor.clients',
  },
  {
    id: 'tutor.ledger',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/client/:clientId/ledger',
    tag: 'noema-inst-tutor-ledger',
    title: 'inst.tutor.ledger.title',
    roles: TUTORS,
    parent: 'tutor.client',
  },
  {
    id: 'tutor.report',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/client/:clientId/report/:reportId?',
    tag: 'noema-inst-tutor-report',
    title: 'inst.tutor.report.title',
    roles: TUTORS,
    parent: 'tutor.client',
  },
  {
    id: 'tutor.mine',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/mine',
    tag: 'noema-inst-tutor-mine',
    title: 'inst.tutor.mine.title',
    roles: CLIENTS,
    nav: { label: 'inst.tutor.mine.nav', icon: 'today', order: 12, sub: 'inst.tutor.mine.navSub' },
  },
  {
    id: 'tutor.lessons',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/lessons/:clientId',
    tag: 'noema-inst-tutor-lessons',
    title: 'inst.tutor.client.title',
    roles: CLIENTS,
    parent: 'tutor.mine',
  },
  {
    id: 'tutor.lessonReport',
    area: 'tutor',
    kinds: KINDS,
    path: 'tutor/lessons/:clientId/report/:reportId',
    tag: 'noema-inst-tutor-lesson-report',
    title: 'inst.tutor.report.title',
    roles: CLIENTS,
    parent: 'tutor.lessons',
  },
];
