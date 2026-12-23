/**
 * The entry of build/inst.js (tools/esbuild.mjs, kind "lazy", on build/ui.js's shared Lit and kit): the institutions area
 * (docs/adr/053). NoemaShell's door (src/composition/inst-door.ts) runs it the first time #/inst opens; the one-file bundle
 * keeps it as text. The only module with a side effect on import; tests import inst-root.ts instead.
 */
import { INST_PIECE_KEY } from './inst-door.ts';
import { instRoot } from './inst-root.ts';

(globalThis as Record<string, unknown>)[INST_PIECE_KEY] = instRoot();
