/**
 * The elements of the institutions area's screens of "teach" (docs/adr/054): the lazy piece build/inst-teach.js
 * (src/composition/inst-teach-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "teach" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { TeachHome } from './inst-teaching.ts';

export const TEACH_ELEMENTS: InstElements = {
  'noema-inst-teach-home': TeachHome,
};
