/**
 * The entry of build/inst.js (tools/esbuild.mjs, kind "lazy", on build/ui.js's shared Lit and kit): the institutions area
 * (docs/adr/054). NoemaShell's door (src/composition/inst-door.ts) runs it the first time #/inst opens; the one-file bundle
 * keeps it as text. It also shares its frame and kit with its areas' pieces (src/composition/inst-shared.ts). The only
 * module with a side effect on import; tests import inst-root.ts instead.
 */
import { INST_PIECE_KEY } from './inst-door.ts';
import { instRoot } from './inst-root.ts';
import { INST_SHARED, INST_SHARED_KEY } from './inst-shared.ts';
import { shareTable } from './shared-stamps.ts';

shareTable(INST_SHARED_KEY, INST_SHARED);
(globalThis as Record<string, unknown>)[INST_PIECE_KEY] = instRoot();
