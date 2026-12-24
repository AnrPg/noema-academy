/**
 * The lazy pieces of the page (tools/esbuild.mjs kind "lazy"; docs/ARCHITECTURE.md §6.1): build/<name>.js runs once, when it
 * is first needed, from the file next to the script that asks (build/app.js or build/ui.js), and hands its module over on
 * globalThis[key].
 */
import { NoemaError } from '../kernel/errors.ts';

/** Where build/<name>.js is: next to this script. */
const pieceUrlNextTo = (script: string | undefined, name: string): string | null =>
  script && /(?:app|ui)\.js(\?.*)?$/.test(script) ? script.replace(/(?:app|ui)\.js(\?.*)?$/, `${name}.js$1`) : null;

/**
 * Runs the lazy piece build/<name>.js once (the file next to app.js or ui.js) and hands over what it
 * left on globalThis[key] (src/composition/engines.ts, src/composition/contracts.ts). A piece that is not there answers
 * `piece.unavailable`; a piece that refuses to run (its first lines threw: e.g. `piece.stale`, built for another build/app.js
 * than the page's, tools/esbuild.mjs uiShared) answers with the error it threw.
 */
export function pieceLoader<T>(script: string | undefined, name: string, key: string): () => Promise<T> {
  const url = pieceUrlNextTo(script, name),
    file = `build/${name}.js`;
  const left = (): T | undefined => (globalThis as Record<string, unknown>)[key] as T | undefined;
  let loading: Promise<T> | null = null;
  return () =>
    (loading ??= new Promise<T>((resolve, reject) => {
      const doc = (globalThis as { document?: Document }).document;
      if (left()) {
        resolve(left() as T);
        return;
      }
      if (!doc) {
        reject(new NoemaError('piece.unavailable', `no page to load ${file} into`));
        return;
      }
      if (!url) {
        reject(new NoemaError('piece.unavailable', `${file} cannot be located`));
        return;
      }
      const s = doc.createElement('script');
      // what the piece's own code threw while it ran (the page's error event names the script it came from)
      const page = globalThis as { addEventListener?: Window['addEventListener']; removeEventListener?: Window['removeEventListener'] };
      let thrown: unknown = null;
      const onError = (ev: ErrorEvent): void => {
        if (ev.filename === s.src) thrown = ev.error ?? ev.message;
      };
      page.addEventListener?.('error', onError);
      const settle = (): void => {
        page.removeEventListener?.('error', onError);
        const p = left();
        if (p) resolve(p);
        else
          reject(
            thrown == null ? new NoemaError('piece.unavailable', `${file} did not load`) : NoemaError.from(thrown, 'piece.unavailable'),
          );
      };
      s.src = url;
      s.onload = settle;
      s.onerror = () => {
        page.removeEventListener?.('error', onError);
        reject(new NoemaError('piece.unavailable', `${file} could not be loaded`));
      };
      doc.head.append(s);
    }).catch((e: unknown) => {
      loading = null; // a failed load may be tried again
      throw e;
    }));
}

/** Where build/lang-activities.js leaves its mount function (src/composition/lang-activities.ts, area5.ts). */
export const AREA5_PIECE_KEY = '__noemaLangActivitiesPiece';

/** Where build/pack-builder.js leaves its module (src/composition/pack-builder.ts, ai.ts). */
export const PACK_BUILDER_PIECE_KEY = '__noemaPackBuilderPiece';
