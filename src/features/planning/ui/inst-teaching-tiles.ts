/**
 * The tiles of the Teaching page (#/inst/teaching, src/ui/screens/inst/teaching.ts): one line per feature of phase 3.
 * A feature adds its tiles in its own module (lesson plans below; the catalogue's in src/features/pedagogy/ui/teaching.ts;
 * training's in src/features/teacher-dev/ui/teaching.ts) — this list only names each module once. Phase 4 adds the school
 * library's (src/features/classroom/ui/course/teaching.ts).
 */
import type { TeachingTile } from '../../../ui/screens/inst/teaching.ts';
import { CATALOG_TILES } from '../../pedagogy/ui/teaching.ts';
import { TRAINING_TILES } from '../../teacher-dev/ui/teaching.ts';
import { COURSE_TILES } from '../../classroom/ui/course/teaching.ts';
import { PLAN_TILES } from './inst-tiles.ts';

export const TEACHING_TILES: readonly TeachingTile[] = [...PLAN_TILES, ...CATALOG_TILES, ...TRAINING_TILES, ...COURSE_TILES];
