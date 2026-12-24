/**
 * The institutions area's screens of "teach" (docs/adr/054 §Teaching; phase 3 choice C "One Teaching page under More"):
 * the Teaching page — the one nav entry of phase 3, under More on a phone — and lesson plans (docs/adr/060, 061, 064).
 * The catalogue ("catalog", src/features/pedagogy/ui/inst.ts) and training ("training", src/features/teacher-dev/ui/inst.ts)
 * have no entry of their own: their screens open from the Teaching page's tiles and name 'teach.home' as their parent.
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
  // after Grades (40), before the institution's own sections (50…): the first line of More for a teacher
  screen('home', 'teaching', 'inst.teach.title', { nav: { label: 'inst.teach.nav', icon: 'edit', order: 45, sub: 'inst.teach.navSub' } }),
];
