/**
 * The elements of the institutions area's screens of "load" (docs/adr/086): the lazy piece build/inst-load.js
 * (src/composition/inst-load-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "load" opens. The screens' entries (path, roles, nav) are in ./inst-load.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { LoadHistory, LoadOral } from './inst-load-oral.ts';
import { LoadMine, LoadUnits, LoadWeek } from './inst-load-week.ts';

export const LOAD_ELEMENTS: InstElements = {
  'noema-inst-load-week': LoadWeek,
  'noema-inst-load-units': LoadUnits,
  'noema-inst-load-oral': LoadOral,
  'noema-inst-load-history': LoadHistory,
  'noema-inst-load-mine': LoadMine,
};
