/**
 * The entry of build/inst-training.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "training" (docs/adr/054). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { TRAINING_ELEMENTS } from '../features/teacher-dev/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'training'] = TRAINING_ELEMENTS;
