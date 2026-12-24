/**
 * The entry of build/pack-builder.js (tools/esbuild.mjs, kind "lazy"): "Create with Claude" — the pack builder, the Claude
 * agent and the web pictures. NoemaCore.ai.claude (src/composition/ai.ts) runs it the first time a job is made, run or
 * listed. The only module with a side effect on import; tests import pack-builder-root.ts instead.
 */
import { packBuilderPiece } from './pack-builder-root.ts';
import { PACK_BUILDER_PIECE_KEY } from './pieces.ts';

(globalThis as Record<string, unknown>)[PACK_BUILDER_PIECE_KEY] = { packBuilderPiece };
