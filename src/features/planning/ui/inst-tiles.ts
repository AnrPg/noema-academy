/**
 * Lesson plans' tiles on the Teaching page (src/ui/screens/inst/teaching.ts): the person's own drafts (a way in, always
 * shown) and their own drafts by Claude waiting for their review (shown when there are some), one read of
 * plan.list_lesson_plans for both (`mine`, the server's choice: round 3 S2-3-05) — the plans list opens on the person's own too, so a manager's tiles never count other
 * teachers' work (phase-3 review S3-08); and the outcomes not yet covered by a published plan or a mapped exercise
 * (plan.get_outcome_coverage, the tenant's), shown when there are some, which opens the outcomes on "All outcomes", the
 * list it counts (S3-11).
 */
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { TeachingTile } from '../../../ui/screens/inst/teaching.ts';
import { kindOf, minePlans } from './inst-plan-kit.ts';

const PLANNERS = ['owner', 'admin', 'teacher'] as const;
const reads = new WeakMap<InstContext, Promise<{ readonly draft: number; readonly ai: number }>>();
const kinds = (ctx: InstContext): Promise<{ readonly draft: number; readonly ai: number }> => {
  let p = reads.get(ctx);
  if (!p) {
    // the person's own drafts, chosen by the server, every page (round 3 S2-3-05)
    p = minePlans(ctx, { status: 'draft' }).then(mine => ({
      draft: mine.filter(x => kindOf(x) === 'draft').length,
      ai: mine.filter(x => kindOf(x) === 'ai').length,
    }));
    // a failed read is not kept: Try again on the page reads it again (S3R3-05)
    p.catch(() => {
      reads.delete(ctx);
    });
    reads.set(ctx, p);
  }
  return p;
};

export const PLAN_TILES: readonly TeachingTile[] = [
  {
    id: 'teach.plans',
    screen: 'teach.plans',
    label: 'inst.teach.tile.plans',
    icon: 'edit',
    order: 10,
    roles: PLANNERS,
    always: true,
    count: async ctx => (await kinds(ctx)).draft,
  },
  {
    id: 'teach.review',
    screen: 'teach.plans',
    query: { show: 'ai' },
    label: 'inst.teach.tile.review',
    name: 'inst.teach.tile.reviewName',
    icon: 'spark',
    order: 11,
    roles: PLANNERS,
    count: async ctx => (await kinds(ctx)).ai,
  },

  {
    id: 'teach.outcomes',
    screen: 'teach.outcomes',
    // the screen on "All outcomes" (an empty framework): the tenant's outcomes, as the count (S3-11)
    query: { framework: '' },
    label: 'inst.teach.tile.outcomes',
    name: 'inst.teach.tile.outcomesName',
    icon: 'target',
    order: 12,
    roles: PLANNERS,
    count: async ctx => (await ctx.ops.planGetOutcomeCoverage({ tenantId: ctx.tenant.id })).uncovered,
  },
];
