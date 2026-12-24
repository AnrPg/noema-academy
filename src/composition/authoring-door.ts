/**
 * NoemaCore.authoring — the content contract for packs generated in the browser (Create with Claude, src/features/packgen):
 * tools/CONTENT_SPEC.md and docs/VISUAL.md as text, bundled into the lazy piece build/authoring.js
 * (src/composition/authoring-piece.ts; formerly the generated engine/authoring.js and its window.NOEMA_AUTHORING):
 *
 *   NoemaCore.authoring.spec() → Promise<{ content, visual }>   (the piece runs once, the first time a prompt needs it)
 */
import type { BridgeExtension } from './bridge.ts';
import { token } from './container.ts';

/** The texts of the content contract. */
export interface AuthoringSpec {
  /** tools/CONTENT_SPEC.md */
  readonly content: string;
  /** docs/VISUAL.md */
  readonly visual: string;
}
/** Where build/authoring.js leaves its texts. */
export const AUTHORING_PIECE_KEY = '__noemaAuthoringPiece';
/** the load of build/authoring.js (registered by the browser root) */
export const AUTHORING_PIECE = token<() => Promise<AuthoringSpec>>('authoring.piece', 'the load of build/authoring.js');

export const authoringBridge: BridgeExtension = {
  name: 'authoring',
  build: r => Object.freeze({ spec: (): Promise<AuthoringSpec> => r.get(AUTHORING_PIECE)() }),
};
