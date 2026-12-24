/**
 * The entry of build/inst-class.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "class" (docs/adr/054). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { CLASS_ELEMENTS } from '../features/classroom/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'class'] = CLASS_ELEMENTS;
