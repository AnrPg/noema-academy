/**
 * The entry of build/inst-prog.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "prog" (docs/adr/103). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { PROG_ELEMENTS } from '../features/enrolment/ui/prog-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'prog'] = PROG_ELEMENTS;
