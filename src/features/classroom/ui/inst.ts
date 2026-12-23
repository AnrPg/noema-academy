/**
 * The institutions area's screens of "class" (docs/adr/054, docs/handoff/ui2-screens.md): a class: its space and stream, the class picture and its reteaching lesson (docs/adr/018, 047).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-class/en.arb, its test). Paths start with 'class'.
 *
 * The fixed paths come before 'class/:classId' (the first matching screen wins).
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { ClassJoin, ClassList, ClassNew } from './inst-classes.ts';
import { ClassInvite } from './inst-invite.ts';
import { ClassPicture } from './inst-picture.ts';
import { ShareContract, ShareList } from './inst-share.ts';
import { ClassSpace } from './inst-space.ts';

const RUN = ['owner', 'admin', 'teacher'] as const;
const IN_CLASS = ['owner', 'admin', 'teacher', 'staff', 'learner'] as const;

export const CLASS_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'class.list',
    area: 'class',
    path: 'class',
    tag: 'noema-inst-class-list',
    element: ClassList,
    title: 'inst.class.list.title',
    roles: IN_CLASS,
    nav: { label: 'inst.class.nav', icon: 'school', order: 20, sub: 'inst.class.navSub' },
  },
  {
    id: 'class.new',
    area: 'class',
    path: 'class/new',
    tag: 'noema-inst-class-new',
    element: ClassNew,
    title: 'inst.class.new.title',
    roles: RUN,
    parent: 'class.list',
  },
  {
    id: 'class.join',
    area: 'class',
    path: 'class/join/:code',
    tag: 'noema-inst-class-join',
    element: ClassJoin,
    title: 'inst.class.join.title',
    roles: ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'],
  },
  {
    id: 'class.sharing',
    area: 'class',
    path: 'class/sharing',
    tag: 'noema-inst-class-sharing',
    element: ShareList,
    title: 'inst.class.share.title',
    roles: ['learner'],
    nav: { label: 'inst.class.share.nav', icon: 'share', order: 21, sub: 'inst.class.share.navSub' },
  },
  {
    id: 'class.contract',
    area: 'class',
    path: 'class/sharing/:contractId',
    tag: 'noema-inst-class-contract',
    element: ShareContract,
    title: 'inst.class.share.one',
    roles: ['learner'],
    parent: 'class.sharing',
  },
  {
    id: 'class.space',
    area: 'class',
    path: 'class/:classId',
    tag: 'noema-inst-class-space',
    element: ClassSpace,
    title: 'inst.class.space.title',
    roles: IN_CLASS,
    parent: 'class.list',
  },
  {
    id: 'class.invite',
    area: 'class',
    path: 'class/:classId/invite',
    tag: 'noema-inst-class-invite',
    element: ClassInvite,
    title: 'inst.class.invite.title',
    roles: RUN,
    parent: 'class.space',
  },
  {
    id: 'class.picture',
    area: 'class',
    path: 'class/:classId/picture',
    tag: 'noema-inst-class-picture',
    element: ClassPicture,
    title: 'inst.class.pic.title',
    roles: RUN,
    parent: 'class.space',
  },
];
