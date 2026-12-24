/**
 * The tiles of the pedagogy catalogue (docs/adr/055) on the Teaching page (#/inst/teaching; src/ui/screens/inst/teaching.ts explains a tile). The page's
 * list (src/features/planning/ui/inst-teaching-tiles.ts) already names this module: a tile is added here only.
 * Orders: lesson plans 10–19, the catalogue 20–29, training 30–39.
 */
import type { TeachingTile } from '../../../ui/screens/inst/teaching.ts';

export const CATALOG_TILES: readonly TeachingTile[] = [
  {
    id: 'catalog.home',
    screen: 'catalog.home',
    label: 'inst.pedagogy.cat.tile',
    icon: 'book',
    order: 20,
    always: true,
    count: async ctx => (await ctx.ops.pedagogyListAxes({})).counts.terms,
  },
];
