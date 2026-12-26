/**
 * The elements of the institutions area's screens of "prog" (docs/adr/103): the lazy piece build/inst-prog.js
 * (src/composition/inst-prog-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "prog" opens. The screens' entries (path, roles, nav) are in ./prog-inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { ProgCatalogue } from './inst-prog-catalogue.ts';
import { ProgOutcomes } from './inst-prog-outcomes.ts';
import { ProgMine, ProgProgramme, ProgProgrammes } from './inst-prog-programmes.ts';
import { ProgRegister } from './inst-prog-register.ts';
import { ProgRegistrations } from './inst-prog-registrations.ts';
import { ProgWindow } from './inst-prog-window.ts';

export const PROG_ELEMENTS: InstElements = {
  'noema-inst-prog-programmes': ProgProgrammes,
  'noema-inst-prog-programme': ProgProgramme,
  'noema-inst-prog-mine': ProgMine,
  'noema-inst-prog-catalogue': ProgCatalogue,
  'noema-inst-prog-window': ProgWindow,
  'noema-inst-prog-registrations': ProgRegistrations,
  'noema-inst-prog-outcomes': ProgOutcomes,
  'noema-inst-prog-register': ProgRegister,
};
