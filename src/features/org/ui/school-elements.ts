/**
 * The elements of the institutions area's screens of "school" (phase 4, UI-4): the lazy piece build/inst-school.js
 * (src/composition/inst-school-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "school" opens. The screens' entries (path, roles, nav) are in ./school-inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { SchoolBrand } from './school-brand.ts';
import { SchoolCalendar } from './school-calendar.ts';
import { SchoolRooms } from './school-rooms.ts';
import { SchoolRoster } from './school-roster.ts';
import { SchoolSignin } from './school-signin.ts';
import { SchoolTree } from './school-tree.ts';

export const SCHOOL_ELEMENTS: InstElements = {
  'noema-inst-school-tree': SchoolTree,
  'noema-inst-school-calendar': SchoolCalendar,
  'noema-inst-school-brand': SchoolBrand,
  'noema-inst-school-rooms': SchoolRooms,
  'noema-inst-school-signin': SchoolSignin,
  'noema-inst-school-roster': SchoolRoster,
};
