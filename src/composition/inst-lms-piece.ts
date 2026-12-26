/**
 * The entry of build/inst-lms.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "lms" (docs/adr/100). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { LMS_ELEMENTS } from '../features/integrations/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'lms'] = LMS_ELEMENTS;
