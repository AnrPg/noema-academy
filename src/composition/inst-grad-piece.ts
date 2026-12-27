/**
 * The entry of build/inst-grad.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "grad" (docs/adr/103). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { GRAD_ELEMENTS } from '../features/credentials/ui/grad-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'grad'] = GRAD_ELEMENTS;
