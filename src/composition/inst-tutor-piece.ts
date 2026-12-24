/**
 * The entry of build/inst-tutor.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "tutor" (docs/adr/054). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { TUTOR_ELEMENTS } from '../features/tutoring/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'tutor'] = TUTOR_ELEMENTS;
