/**
 * The entry of build/inst-prog-setup.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the two
 * screens of "prog" set up once a term, the registration window and the CASE 1.1 import (docs/adr/103; their screens'
 * InstScreenDef.piece is 'prog-setup'). The area's frame loads it the first time one of them opens (phase-5 review 2
 * S2-R2-13: build/inst-prog.js was at 98 % of its budget).
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { PROG_SETUP_ELEMENTS } from '../features/enrolment/ui/prog-setup-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'prog-setup'] = PROG_SETUP_ELEMENTS;
