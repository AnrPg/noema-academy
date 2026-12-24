/**
 * The entry of build/art.js (tools/esbuild.mjs, kind "lazy"): the pictures of the characters (src/ui/art). build/ui.js runs it
 * while the page loads (src/composition/art-door.ts); the one-file bundle keeps it as text. The only module with a side effect
 * on import; tests import src/ui/art/index.ts instead.
 */
import { ART } from '../ui/art/index.ts';
import { ART_PIECE_KEY } from './art-door.ts';

(globalThis as Record<string, unknown>)[ART_PIECE_KEY] = ART;
