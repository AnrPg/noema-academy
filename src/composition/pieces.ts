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
 * left on globalThis[key] (src/composition/engines.ts, src/composition/contracts.ts).
 */
export function pieceLoader<T>(script: string | undefined, name: string, key: string): () => Promise<T> {
  const url = pieceUrlNextTo(script, name),
    file = `build/${name}.js`;
  const left = (): T | undefined => (globalThis as Record<string, unknown>)[key] as T | undefined;
  let loading: Promise<T> | null = null;
  return () =>
    (loading ??= new Promise<T>((resolve, reject) => {
      const doc = (globalThis as { document?: Document }).document;
      const settle = (): void => {
        const p = left();
        if (p) resolve(p);
        else reject(new NoemaError('compute.unavailable', `${file} did not load`));
      };
      if (left()) {
        settle();
        return;
      }
      if (!doc) {
        reject(new NoemaError('compute.unavailable', `no page to load ${file} into`));
        return;
      }
      if (!url) {
        reject(new NoemaError('compute.unavailable', `${file} cannot be located`));
        return;
      }
      const s = doc.createElement('script');
      s.src = url;
      s.onload = settle;
      s.onerror = () => {
        reject(new NoemaError('compute.unavailable', `${file} could not be loaded`));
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
