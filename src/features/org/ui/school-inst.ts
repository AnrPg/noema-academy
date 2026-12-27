/**
 * The institutions area's screens of "school" (phase 4, UI-4; docs/adr/075, 076, 079): a school's setup — its structure
 * of units with the roles in each, the academic calendar, branding and its own address, rooms and their reservations,
 * sign-in (single sign-on and children's cards) and importing learners and staff from sources that keep in sync. They sit
 * in the staff workspace's Organisation section (src/ui/screens/inst/spaces.ts). Paths start with 'school'.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const MANAGERS: readonly Role[] = ['owner', 'admin'];
/** a school, a centre or a university has a structure; a tutor's practice has none */
const KINDS = ['school', 'centre', 'university'] as const;

export const SCHOOL_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'school.tree',
    area: 'school',
    path: 'school/structure/:unitId?',
    tag: 'noema-inst-school-tree',
    title: 'inst.school.tree.title',
    roles: MANAGERS,
    kinds: KINDS,
    nav: { label: 'inst.school.nav.tree', icon: 'list', order: 80 },
  },
  {
    id: 'school.calendar',
    area: 'school',
    path: 'school/calendar',
    tag: 'noema-inst-school-calendar',
    title: 'inst.school.cal.title',
    roles: MANAGERS,
    kinds: KINDS,
    nav: { label: 'inst.school.nav.calendar', icon: 'today', order: 81 },
  },
  {
    id: 'school.brand',
    area: 'school',
    path: 'school/branding',
    tag: 'noema-inst-school-brand',
    title: 'inst.school.brand.title',
    roles: MANAGERS,
    kinds: KINDS,
    nav: { label: 'inst.school.nav.brand', icon: 'star', order: 82 },
  },
  {
    id: 'school.rooms',
    area: 'school',
    path: 'school/rooms',
    tag: 'noema-inst-school-rooms',
    title: 'inst.school.rooms.title',
    roles: ['owner', 'admin', 'staff'],
    kinds: KINDS,
    nav: { label: 'inst.school.nav.rooms', icon: 'map', order: 83 },
  },
  {
    id: 'school.signin',
    area: 'school',
    path: 'school/sign-in',
    tag: 'noema-inst-school-signin',
    title: 'inst.sso.ui.title',
    // a teacher opens the children's cards of their classes (a card locked or a page paused tells them: sso.sign_in_held)
    roles: [...MANAGERS, 'teacher'],
    // its nav entry stays the managers' (a teacher comes by the notification's link to the cards)
    shows: ctx => Promise.resolve(ctx.can('owner', 'admin')),
    kinds: KINDS,
    nav: { label: 'inst.sso.ui.nav', icon: 'lock', order: 84 },
  },
  {
    id: 'school.roster',
    area: 'school',
    path: 'school/import',
    tag: 'noema-inst-school-roster',
    title: 'inst.sso.imp.title',
    roles: MANAGERS,
    kinds: KINDS,
    nav: { label: 'inst.sso.imp.nav', icon: 'upload', order: 69 },
  },
];
