/**
 * The institutions area's screens of "comm" (docs/adr/082, 088; phase 4, the owner's choices in CHOICES.md
 * "Communication"): announcements, conversations, office hours with their week grid, and a member of the staff's public
 * profile with the page its link opens. Words: i18n/inst-comm (inst.comm.…). Paths start with 'comm'; nav order 62–66.
 * They sit in the Messages section of every space (src/ui/screens/inst/spaces.ts): the staff's workspace, the school
 * learner's space and Family.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const EVERYONE: readonly Role[] = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'];
const STAFF: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];

export const COMM_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'comm.messages',
    area: 'comm',
    path: 'comm/messages',
    tag: 'noema-inst-comm-messages',
    title: 'inst.comm.conv.title',
    roles: EVERYONE,
    nav: { label: 'inst.comm.conv.nav', icon: 'chat', order: 62, sub: 'inst.comm.conv.navSub' },
  },
  {
    id: 'comm.conversation',
    area: 'comm',
    path: 'comm/messages/:conversationId',
    tag: 'noema-inst-comm-conversation',
    title: 'inst.comm.conv.one',
    roles: EVERYONE,
    parent: 'comm.messages',
  },
  {
    id: 'comm.announce',
    area: 'comm',
    path: 'comm/announce',
    tag: 'noema-inst-comm-announce',
    title: 'inst.comm.ann.title',
    roles: EVERYONE,
    nav: { label: 'inst.comm.ann.nav', icon: 'bell', order: 63, sub: 'inst.comm.ann.navSub' },
  },
  {
    id: 'comm.office',
    area: 'comm',
    path: 'comm/office',
    tag: 'noema-inst-comm-office',
    title: 'inst.comm.office.title',
    roles: EVERYONE,
    nav: { label: 'inst.comm.office.nav', icon: 'today', order: 64, sub: 'inst.comm.office.navSub' },
  },
  {
    id: 'comm.profile',
    area: 'comm',
    path: 'comm/profile',
    tag: 'noema-inst-comm-profile',
    title: 'inst.comm.profile.title',
    roles: STAFF,
    nav: { label: 'inst.comm.profile.nav', icon: 'user', order: 65, sub: 'inst.comm.profile.navSub' },
  },
  {
    id: 'comm.staff',
    area: 'comm',
    path: 'comm/staff/:personId',
    tag: 'noema-inst-comm-staff',
    title: 'inst.comm.profile.pageTitle',
    roles: EVERYONE,
    parent: 'comm.office',
  },
  {
    id: 'comm.card',
    area: 'comm',
    path: 'comm/p/:token',
    tag: 'noema-inst-comm-card',
    title: 'inst.comm.profile.pageTitle',
    roles: EVERYONE,
    open: true,
  },
];
