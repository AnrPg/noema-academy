/**
 * The elements of the institutions area's screens of "class" (docs/adr/054): the lazy piece build/inst-class.js
 * (src/composition/inst-class-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "class" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { ClassJoin, ClassList, ClassNew } from './inst-classes.ts';
import { ClassInvite } from './inst-invite.ts';
import { ClassPicture } from './inst-picture.ts';
import { ShareContract, ShareList } from './inst-share.ts';
import { ClassSpace } from './inst-space.ts';

export const CLASS_ELEMENTS: InstElements = {
  'noema-inst-class-list': ClassList,
  'noema-inst-class-new': ClassNew,
  'noema-inst-class-join': ClassJoin,
  'noema-inst-class-sharing': ShareList,
  'noema-inst-class-contract': ShareContract,
  'noema-inst-class-space': ClassSpace,
  'noema-inst-class-invite': ClassInvite,
  'noema-inst-class-picture': ClassPicture,
};
