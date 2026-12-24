/**
 * The entry of build/images.js (tools/esbuild.mjs, kind "lazy"): the picture finder wired to the page's fetch
 * (src/composition/images.ts), for window.NoemaImgLib's search (src/composition/images-door.ts). The only module with a
 * side effect on import.
 */
import { imageLibrary } from './images.ts';
import { IMAGES_PIECE_KEY } from './images-door.ts';

(globalThis as Record<string, unknown>)[IMAGES_PIECE_KEY] = imageLibrary();
