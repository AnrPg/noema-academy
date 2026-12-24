/**
 * The entry of build/inst-teach.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "teach" (docs/adr/054): the Teaching page and lesson plans. The area's frame loads it the first time
 * one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { TEACH_ELEMENTS } from '../features/planning/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'teach'] = TEACH_ELEMENTS;
