/**
 * The institutions area's screens of "catalog" (docs/adr/054, phase 3): the pedagogy catalogue (docs/adr/055). They have
 * no nav entry of their own: they open from the Teaching section's sub-tab Pedagogy catalogue (docs/adr/073) and the
 * Teaching page's tile (./teaching.ts), and name the Teaching page ('teach.home') as their parent, so the Teaching
 * section stays selected. Paths start with 'teaching/catalog'; ids with 'catalog.'; tags with 'noema-inst-catalog-'. Words: i18n/inst-pedagogy (inst.pedagogy.cat.…). The elements are
 * ./inst-elements.ts (build/inst-catalog.js).
 *
 * Everyone signed in may read the catalogue and propose a correction (ADR 055), so its screens are for every member
 * (a link to a term opens for a learner too); only the Teaching page's people (owner, admin, teacher) see its tile.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const EVERYONE = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'] as const;

const screen = (name: string, path: string, title: string, parent: string): InstScreenDef => ({
  id: 'catalog.' + name,
  area: 'catalog',
  path: 'teaching/catalog' + path,
  tag: 'noema-inst-catalog-' + name,
  title,
  roles: EVERYONE,
  parent,
});

export const CATALOG_SCREENS: readonly InstScreenDef[] = [
  screen('home', '', 'inst.pedagogy.cat.home.title', 'teach.home'),
  screen('search', '/search', 'inst.pedagogy.cat.search.title', 'catalog.home'),
  screen('axis', '/axis/:axis', 'inst.pedagogy.cat.axis.title', 'catalog.home'),
  screen('term', '/term/:term', 'inst.pedagogy.cat.term.title', 'catalog.home'),
];
