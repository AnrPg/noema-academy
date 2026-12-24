/**
 * The modules build/inst.js shares with the lazy pieces of its areas (build/inst-<area>.js, docs/adr/054): one frame
 * kit (InstScreen, InstLoad, InstCommand, the names' cache, the area's classes) and one registry on the page.
 * build/inst.js puts this table on globalThis.__noemaInstShared (src/composition/inst-piece.ts); an area's piece is built
 * with tools/esbuild.mjs `shared: 'inst'`, which turns every import of one of these modules into a read of this table
 * (and of build/ui.js's, src/composition/ui-shared.ts). The keys are the path from the repository's root.
 */
import * as kit from '../ui/screens/inst/kit.ts';
import * as registry from '../ui/screens/inst/registry.ts';

export const INST_SHARED: Readonly<Record<string, object>> = Object.freeze({
  'src/ui/screens/inst/kit.ts': kit,
  'src/ui/screens/inst/registry.ts': registry,
});

/** Where build/inst.js leaves the table for its areas' pieces. */
export const INST_SHARED_KEY = '__noemaInstShared';
