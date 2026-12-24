/**
 * The entry of build/packgen.js (tools/esbuild.mjs, kind "lazy"): the generator of browser-made packs (src/features/packgen).
 * NoemaCore.packgen (src/composition/packgen-door.ts) runs it the first time a Roadmap step is built with Gemini; the
 * one-file bundle keeps it as text. The only module with a side effect on import; tests import packgen.ts instead.
 */
import { PACKGEN_PIECE_KEY } from './packgen-door.ts';
import { packGenPiece } from './packgen.ts';

(globalThis as Record<string, unknown>)[PACKGEN_PIECE_KEY] = packGenPiece;
