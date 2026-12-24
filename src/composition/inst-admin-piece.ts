/**
 * The entry of build/inst-admin.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "admin" (docs/adr/054). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { ADMIN_ELEMENTS } from '../features/org/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'admin'] = ADMIN_ELEMENTS;
