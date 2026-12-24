/**
 * The institutions area's screens of "teach" (docs/adr/054 §Teaching, 073): the Teaching page — the first sub-tab,
 * "Overview", of the workspace's Teaching section (src/ui/screens/inst/spaces.ts) — and lesson plans (docs/adr/060, 061,
 * 064). The catalogue ("catalog", src/features/pedagogy/ui/inst.ts) and training ("training",
 * src/features/teacher-dev/ui/inst.ts) have no nav entry of their own: the section names their homes as its sub-tabs, and
 * their screens name 'teach.home' as their parent.
 * Paths start with 'teaching'. Lesson plans are for the people who plan (owner, admin, teacher); the server checks every
 * operation.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const PLANNERS: readonly Role[] = ['owner', 'admin', 'teacher'];

/** a screen of the area: teach.<name> at #/inst/<path>, element noema-inst-teach-<name> */
const screen = (name: string, path: string, title: string, more: Pick<InstScreenDef, 'nav' | 'parent'>): InstScreenDef => ({
  id: 'teach.' + name,
  area: 'teach',
  path,
  tag: 'noema-inst-teach-' + name,
  title,
  roles: PLANNERS,
  ...more,
});

export const TEACH_SCREENS: readonly InstScreenDef[] = [
  // after Grades (40), before the institution's own sections (50…); in the Teaching section it is the sub-tab "Overview"
  screen('home', 'teaching', 'inst.teach.title', {
    nav: { label: 'inst.teach.nav', tab: 'inst.teach.tab', icon: 'edit', order: 45, sub: 'inst.teach.navSub' },
  }),
  screen('plans', 'teaching/plans', 'inst.plan.list.title', { parent: 'teach.home' }),
  screen('plan', 'teaching/plans/:planId', 'inst.plan.title', { parent: 'teach.plans' }),
  screen('pedagogy', 'teaching/plans/:planId/pedagogy', 'inst.plan.ped.title', { parent: 'teach.plan' }),
  screen('draft', 'teaching/plans/:planId/draft', 'inst.plan.ai.title', { parent: 'teach.plans' }),
  screen('predict', 'teaching/plans/:planId/predict', 'inst.plan.predict.title', { parent: 'teach.plan' }),
  screen('policy', 'teaching/plans/:planId/policy', 'inst.plan.policy.title', { parent: 'teach.plan' }),
  screen('outcomes', 'teaching/outcomes', 'inst.plan.cov.title', { parent: 'teach.plans' }),
];
