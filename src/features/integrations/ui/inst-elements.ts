/**
 * The elements of the institutions area's screens of "lms" (docs/adr/100): the lazy piece build/inst-lms.js
 * (src/composition/inst-lms-piece.ts) hands them to the area's frame, which defines them the first time a screen of "lms"
 * opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { LmsClassList } from './inst-lms-classlist.ts';
import { LmsConnect } from './inst-lms-connect.ts';
import { LmsHome } from './inst-lms-home.ts';
import { LmsLaunch } from './inst-lms-launch.ts';

export const LMS_ELEMENTS: InstElements = {
  'noema-inst-lms-home': LmsHome,
  'noema-inst-lms-connect': LmsConnect,
  'noema-inst-lms-launch': LmsLaunch,
  'noema-inst-lms-classlist': LmsClassList,
};
