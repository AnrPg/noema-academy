/**
 * The entry of build/xapi.js (tools/esbuild.mjs, kind "lazy"): the learning record as xAPI and the course as cmi5.
 * NoemaCore.xapi (src/composition/xapi-door.ts) runs it the first time it is needed. The only module with a side effect on import; tests import xapi-root.ts instead.
 */
import { XAPI_PIECE_KEY } from './xapi-door.ts';
import { xapiPiece } from './xapi-root.ts';

(globalThis as Record<string, unknown>)[XAPI_PIECE_KEY] = xapiPiece;
