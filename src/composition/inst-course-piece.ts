/**
 * The entry of build/inst-course.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "course" — phase 4's courses and timetable (docs/adr/078, 080, 081, 085). The area's frame loads it the
 * first time one of them opens.
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { COURSE_ELEMENTS } from '../features/classroom/ui/course/elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'course'] = COURSE_ELEMENTS;
