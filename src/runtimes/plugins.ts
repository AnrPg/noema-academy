/* Every activity runtime as a plugin of the microkernel (kind 'runtime'): its manifest and switch (manifests.ts) and its lazy
   entry, the runtime's code (an import() that esbuild bundles into build/runtimes.js, the node bundle and the harness). */
import { RUNTIME_DESCRIPTORS } from './manifests.ts';
import type { RuntimeModule, RuntimePlugin } from './types.ts';

const ENTRIES: Readonly<Record<string, () => Promise<{ default: RuntimeModule }>>> = {
  'external-embed@1': () => import('./external-embed/runtime.ts'),
  'sim-spec@1': () => import('./sim-spec/runtime.ts'),
  'html-app@1': () => import('./html-app/runtime.ts'),
  'wasm-module@1': () => import('./wasm-module/runtime.ts'),
  'py-module@1': () => import('./py-module/runtime.ts'),
  'h5p@1': () => import('./h5p/runtime.ts'),
  'code@1': () => import('./code/runtime.ts'),
  'tool-task@1': () => import('./tool-task/runtime.ts'),
};

export const RUNTIME_PLUGINS: readonly RuntimePlugin[] = Object.freeze(
  RUNTIME_DESCRIPTORS.map(d => {
    const load = ENTRIES[d.manifest.id];
    if (!load) throw new Error(`src/runtimes/plugins.ts has no entry for ${d.manifest.id}`);
    return Object.freeze({ ...d, entry: () => load().then(m => m.default) });
  }),
);
