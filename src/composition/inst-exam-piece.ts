/**
 * The entry of build/inst-exam.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "exam" (phase 4: S1-ASM, S1-MARK, LX-EXAM; docs/adr/087, 089, 090). The area's frame loads it the
 * first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { EXAM_ELEMENTS } from '../features/assessment/ui/inst-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'exam'] = EXAM_ELEMENTS;
