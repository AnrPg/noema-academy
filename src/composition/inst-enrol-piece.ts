/**
 * The entry of build/inst-enrol.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "enrol" (phase 4: applications, the student record, changing an enrolment). The area's frame loads it
 * the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { ENROL_ELEMENTS } from '../features/enrolment/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'enrol'] = ENROL_ELEMENTS;
