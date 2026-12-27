/**
 * The entry of build/inst-reports.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "reports" (UI-4: docs/adr/095, 096, 097). The area's frame loads it the first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { REPORTS_ELEMENTS } from '../features/analytics/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'reports'] = REPORTS_ELEMENTS;
