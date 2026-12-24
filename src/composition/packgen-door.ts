/**
 * NoemaCore.packgen — the generator of browser-made packs for the older pages (engine/curriculum.js builds a Roadmap step
 * with it when no Claude key is there). Its code is the lazy piece build/packgen.js, run the first time:
 *
 *   NoemaCore.packgen.generate({ acc, curriculum, nodeId, packId, onLog, signal, model }) → Promise<pack>
 *       rejects with the AI's own error (a stop: kind 'aborted') or a NoemaError
 *   NoemaCore.packgen.forget(packId) → Promise      forgets a kept run
 *
 * window.NoemaPackGen is the same object (the name engine/curriculum.js calls).
 */
import type { GenerateInput } from '../features/packgen/application/generate.ts';
import type { MessageParams } from '../ports/i18n.ts';
import type { BridgeExtension } from './bridge.ts';
import { token } from './container.ts';
import type { PackGenPiece } from './packgen.ts';
import { I18N } from './tokens.ts';

/** Where build/packgen.js leaves its factory (src/composition/packgen-piece.ts). */
export const PACKGEN_PIECE_KEY = '__noemaPackGenPiece';
export type PackGenFactory = (t: (key: string, params?: MessageParams) => string) => PackGenPiece;
/** the load of build/packgen.js (registered by the browser root, next to build/app.js) */
export const PACKGEN_PIECE = token<() => Promise<PackGenFactory>>('packgen.piece', 'the load of build/packgen.js');

export interface PackGenDoor {
  generate(input: GenerateInput): Promise<Record<string, unknown>>;
  forget(packId: string): Promise<void>;
}

export const packgenBridge: BridgeExtension = {
  name: 'packgen',
  build: r => {
    let piece: Promise<PackGenPiece> | null = null;
    const load = (): Promise<PackGenPiece> =>
      (piece ??= r
        .get(PACKGEN_PIECE)()
        .then(make => {
          const i18n = r.get(I18N);
          return make((k, p) => i18n.t(k, p));
        })
        .catch((e: unknown) => {
          piece = null; // a failed load may be tried again
          throw e;
        }));
    const door: PackGenDoor = {
      async generate(input) {
        const x = await (await load()).generator.generate(input);
        if (x.ok) return x.value;
        // the AI's own error as the old generator threw it (curriculum.js reads its kind and code)
        const cause = x.error.cause;
        throw cause instanceof Error ? cause : x.error;
      },
      forget: async id => (await load()).generator.forget(id),
    };
    return Object.freeze(door);
  },
};
