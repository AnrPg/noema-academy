/**
 * The tiles of teacher training (docs/adr/062, 063) on the Teaching page (#/inst/teaching; src/ui/screens/inst/teaching.ts explains a tile). The page's
 * list (src/features/planning/ui/inst-teaching-tiles.ts) already names this module: a tile is added here only.
 * Orders: lesson plans 10–19, the catalogue 20–29, training 30–39.
 */
import type { TeachingTile } from '../../../ui/screens/inst/teaching.ts';

export const TRAINING_TILES: readonly TeachingTile[] = [];
