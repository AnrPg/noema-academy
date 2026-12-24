/**
 * The entry of build/inst-catalog.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "catalog" (docs/adr/054). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { CATALOG_ELEMENTS } from '../features/pedagogy/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'catalog'] = CATALOG_ELEMENTS;
