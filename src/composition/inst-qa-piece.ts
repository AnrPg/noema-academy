/**
 * The entry of build/inst-qa.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "qa" (docs/adr/103). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { QA_ELEMENTS } from '../features/analytics/ui/qa-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'qa'] = QA_ELEMENTS;
