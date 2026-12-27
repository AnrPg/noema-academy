/**
 * The elements of the two screens of "prog" set up once a term (docs/adr/103): the registration window and the import of
 * learning outcomes (CASE 1.1). Their own lazy piece, build/inst-prog-setup.js (src/composition/inst-prog-setup-piece.ts;
 * InstScreenDef.piece 'prog-setup'), so the everyday screens' piece build/inst-prog.js stays light (phase-5 review 2
 * S2-R2-13).
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { ProgOutcomes } from './inst-prog-outcomes.ts';
import { ProgWindow } from './inst-prog-window.ts';

export const PROG_SETUP_ELEMENTS: InstElements = {
  'noema-inst-prog-window': ProgWindow,
  'noema-inst-prog-outcomes': ProgOutcomes,
};
