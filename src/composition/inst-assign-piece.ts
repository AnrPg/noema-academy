/**
 * The entry of build/inst-assign.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "assign" (docs/adr/054). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { ASSIGN_ELEMENTS } from '../features/assignments/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'assign'] = ASSIGN_ELEMENTS;
