/**
 * The institutions area's screens of "catalog" (docs/adr/054, phase 3): the pedagogy catalogue (docs/adr/055). They have no nav entry of their own:
 * they open from the Teaching page's tiles (./teaching.ts) and name a Teaching screen (e.g. 'teach.home') as their
 * parent, so the nav's Teaching entry stays current. Paths start with 'teaching/catalog'; ids with 'catalog.'; tags with
 * 'noema-inst-catalog-'. src/composition/inst-screens.ts already lists this module; the elements are ./inst-elements.ts.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const CATALOG_SCREENS: readonly InstScreenDef[] = [];
