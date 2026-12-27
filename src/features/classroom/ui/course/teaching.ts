/**
 * The school library's tile on the Teaching page (#/inst/teaching; src/ui/screens/inst/teaching.ts explains a tile), its
 * way in (phase 4, docs/adr/078): the versions waiting for the person's decision as its number. The page's list
 * (src/features/planning/ui/inst-teaching-tiles.ts) names this module once. Orders: lesson plans 10–19, the catalogue
 * 20–29, training 30–39, the library 40–49.
 */
import type { TeachingTile } from '../../../../ui/screens/inst/teaching.ts';

export const COURSE_TILES: readonly TeachingTile[] = [
  {
    id: 'course.library',
    screen: 'course.library',
    label: 'inst.course.lib.tile',
    icon: 'cards',
    order: 40,
    roles: ['owner', 'admin', 'teacher', 'staff'],
    always: true,
    // a tenant without the library (its switch off) answers no number (the tile's icon)
    count: async ctx => {
      try {
        return (await ctx.ops.libraryListReviews({ tenantId: ctx.tenant.id })).reviews.length;
      } catch {
        return null;
      }
    },
  },
];
