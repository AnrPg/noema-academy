/**
 * The door of build/tools.js in build/runtimes.js (review T22): tool-task@1's plugin, whose entry runs build/tools.js (the
 * file next to build/runtimes.js) the first time a tool task needs its runtime, and takes the runtime it hands over
 * (globalThis.__noemaToolsPiece, src/composition/tools-piece.ts). The frame's Settings › Linked tools reaches the same piece
 * by loading tool-task@1 (src/composition/shell/tools-page.ts). The other activities never load it.
 */
import { NoemaError } from '../kernel/errors.ts';
import type { RuntimeModule, RuntimePlugin } from '../runtimes/types.ts';

export const TOOLS_PIECE_KEY = '__noemaToolsPiece';

/** where build/tools.js is: next to the script running now (build/runtimes.js), read while it runs */
export function toolsUrlNextTo(script: string | null | undefined): string | null {
  return script && /runtimes\.js(\?.*)?$/.test(script) ? script.replace(/runtimes\.js(\?.*)?$/, 'tools.js$1') : null;
}

/** runs build/tools.js once → its runtime module (a failed load may be tried again) */
export function toolsLoader(
  url: string | null,
  doc: Document | undefined = (globalThis as { document?: Document }).document,
): () => Promise<RuntimeModule> {
  let loading: Promise<RuntimeModule> | null = null;
  const left = (): RuntimeModule | undefined =>
    ((globalThis as Record<string, unknown>)[TOOLS_PIECE_KEY] as { module?: RuntimeModule } | undefined)?.module;
  return () =>
    (loading ??= new Promise<RuntimeModule>((resolve, reject) => {
      const have = left();
      if (have) {
        resolve(have);
        return;
      }
      if (!doc || !url) {
        reject(new NoemaError('compute.unavailable', 'build/tools.js cannot be located'));
        return;
      }
      const s = doc.createElement('script');
      s.src = url;
      s.onload = () => {
        const m = left();
        if (m) resolve(m);
        else reject(new NoemaError('compute.unavailable', 'build/tools.js did not load'));
      };
      s.onerror = () => {
        reject(new NoemaError('compute.unavailable', 'build/tools.js could not be loaded'));
      };
      doc.head.append(s);
    }).catch((e: unknown) => {
      loading = null;
      throw e;
    }));
}

/** tool-task@1's plugin with its code in build/tools.js */
export function lazyToolTask(p: RuntimePlugin, load: () => Promise<RuntimeModule>): RuntimePlugin {
  return Object.freeze({ ...p, entry: load });
}
