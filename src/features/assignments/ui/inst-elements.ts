/**
 * The elements of the institutions area's screens of "assign" (docs/adr/054): the lazy piece build/inst-assign.js
 * (src/composition/inst-assign-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "assign" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { AssignGrade, AssignWork } from './inst-grade.ts';
import { AssignDo, AssignMine, AssignReview } from './inst-learn.ts';
import { AssignClasses, AssignItem, AssignNew } from './inst-teach.ts';

export const ASSIGN_ELEMENTS: InstElements = {
  'noema-inst-assign-classes': AssignClasses,
  'noema-inst-assign-new': AssignNew,
  'noema-inst-assign-item': AssignItem,
  'noema-inst-assign-work': AssignWork,
  'noema-inst-assign-grade': AssignGrade,
  'noema-inst-assign-mine': AssignMine,
  'noema-inst-assign-do': AssignDo,
  'noema-inst-assign-review': AssignReview,
};
