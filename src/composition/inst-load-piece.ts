/**
 * The entry of build/inst-load.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "load" — the homework load across classes and the short oral checks (docs/adr/086). The area's frame
 * loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { LOAD_ELEMENTS } from '../features/assignments/ui/inst-load-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'load'] = LOAD_ELEMENTS;
