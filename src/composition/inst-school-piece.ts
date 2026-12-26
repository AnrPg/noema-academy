/**
 * The entry of build/inst-school.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "school" (phase 4: a school's setup). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { SCHOOL_ELEMENTS } from '../features/org/ui/school-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'school'] = SCHOOL_ELEMENTS;
