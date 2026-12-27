/**
 * The entry of build/inst-cred.js (tools/esbuild.mjs, kind "lazy", `shared: 'inst'`): the elements of the institutions
 * area's screens of "cred" (docs/adr/103), and those of the public check (#/check/<code>) and of My learning's
 * credentials (#/credentials), which the area's root draws outside any institution (src/composition/inst-root.ts).
 */
import { INST_AREA_KEY } from '../ui/screens/inst/registry.ts';
import { CRED_ELEMENTS } from '../features/credentials/ui/cred-elements.ts';

(globalThis as Record<string, unknown>)[INST_AREA_KEY + 'cred'] = CRED_ELEMENTS;
