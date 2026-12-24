/**
 * Lesson plans' tiles on the Teaching page (src/ui/screens/inst/teaching.ts): the drafts (a way in, always shown) and
 * Claude's drafts waiting for the teacher's review (shown when there are some), one read of plan.list_lesson_plans for
 * both; and the outcomes not yet covered by a published plan or a mapped exercise (plan.get_outcome_coverage), shown when
 * there are some.
 */
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { TeachingTile } from '../../../ui/screens/inst/teaching.ts';
import { kindOf } from './inst-plan-kit.ts';

const PLANNERS = ['owner', 'admin', 'teacher'] as const;
const reads = new WeakMap<InstContext, Promise<{ readonly draft: number; readonly ai: number }>>();
const kinds = (ctx: InstContext): Promise<{ readonly draft: number; readonly ai: number }> => {
  let p = reads.get(ctx);
  if (!p) {
    p = ctx.ops.planListLessonPlans({ tenantId: ctx.tenant.id, status: 'draft', limit: 200 }).then(r => ({
      draft: r.plans.filter(x => kindOf(x) === 'draft').length,
      ai: r.plans.filter(x => kindOf(x) === 'ai').length,
    }));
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
    icon: 'spark',
    order: 11,
    roles: PLANNERS,
    count: async ctx => (await kinds(ctx)).ai,
  },

  {
    id: 'teach.outcomes',
    screen: 'teach.outcomes',
    label: 'inst.teach.tile.outcomes',
    icon: 'target',
    order: 12,
    roles: PLANNERS,
    count: async ctx => (await ctx.ops.planGetOutcomeCoverage({ tenantId: ctx.tenant.id })).uncovered,
  },
];
