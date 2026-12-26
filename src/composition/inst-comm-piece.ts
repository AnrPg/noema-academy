/**
 * The entry of build/inst-comm.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "comm" (docs/adr/082, 088). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { COMM_ELEMENTS } from '../features/communication/ui/inst-comm-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'comm'] = COMM_ELEMENTS;
