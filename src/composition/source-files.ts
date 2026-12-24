/**
 * 👁 The subject's files for the older pages: window.NoemaCore?.sourceFiles (= NoemaCore.sourceFiles), the API engine/srcfiles.js
 * had, over src/features/source-files. The account's cloud is reached through window.NoemaCore?.cloud at call time (the same
 * object as NoemaCore.cloud, src/composition/cloud.ts; tests stand in for its methods), the device's copies through
 * IndexedDB "noema-files", packages through JSZip. Every method that fails rejects with a NoemaError, as before.
 */
import { browserDeviceFiles } from '../adapters/browser/idb-records.ts';
import { browserFileHost, browserPackages } from '../adapters/browser/source-files.ts';
import { createSourceFiles, type SourceCloud } from '../features/source-files/application/source-files.ts';
import type { EntryTable } from '../features/sync/domain/entry-tables.ts';
import type { BridgeExtension } from './bridge.ts';
import type { Resolver } from './container.ts';
import { CLOCK, ERRORS, I18N, STORAGE } from './tokens.ts';

/** The parts of window.NoemaCore?.cloud the files use (src/composition/cloud.ts). */
interface CloudLike {
  session(): { readonly user: { readonly id: string } } | null;
  putFile(bucket: string, path: string, blob: Blob, type: string): Promise<{ chunks: number }>;
  getFile(bucket: string, path: string, chunks: number, o: { isPublic?: boolean; type?: string }): Promise<Blob>;
  deleteObjects(bucket: string, paths: readonly string[]): Promise<unknown>;
  partPaths(path: string, chunks: number): string[];
  uploadObject(path: string, blob: Blob, type: string): Promise<unknown>;
  downloadObject(path: string): Promise<{ readonly ok?: boolean; blob(): Promise<Blob> }>;
  rows: {
    put(acc: string, table: EntryTable, a: string, b: string | null, meta: unknown): void;
    del(acc: string, table: EntryTable, a: string, b: string | null): void;
  };
}
interface Page {
  NoemaCore?: {
    cloud?: CloudLike;
  };
  Noema?: { kv?: { set(k: string, v: string): void; del(k: string): void } };
}

const page = (): Page => globalThis as Page;
const nc = (): CloudLike | undefined => page().NoemaCore?.cloud;
const needCloud = (): CloudLike => {
  const c = nc();
  if (!c) throw new Error('NoemaCloud is not on this page'); // i18n-ignore (a broken page: the script list)
  return c;
};

/** NoemaCloud, called at call time. */
const cloudOf = (): SourceCloud => ({
  user: () => nc()?.session()?.user.id ?? null,
  putFile: (bucket, path, blob, type) => needCloud().putFile(bucket, path, blob, type),
  getFile: (bucket, path, chunks, o) => needCloud().getFile(bucket, path, chunks, o),
  remove: async (bucket, paths) => {
    await needCloud().deleteObjects(bucket, paths);
  },
  partPaths: (path, chunks) => needCloud().partPaths(path, chunks),
  upload: async (path, blob, type) => {
    await needCloud().uploadObject(path, blob, type);
  },
  download: async path => {
    const r = await needCloud().downloadObject(path);
    return r.ok === false ? null : r.blob();
  },
  row: (acc, table, a, b, meta) => {
    const c = needCloud();
    if (meta) c.rows.put(acc, table, a, b, meta);
    else c.rows.del(acc, table, a, b);
  },
});

export function createSourceFilesDoor(r: Resolver) {
  const kv = r.get(STORAGE).kv;
  const i18n = r.get(I18N);
  return createSourceFiles({
    kv,
    // through the app's store (its listeners send the change), else the device store
    writeIndex: (key, v) => {
      const k = page().Noema?.kv;
      if (k) {
        if (v === null) k.del(key);
        else k.set(key, v);
      } else kv.set(key, v ?? '{}');
    },
    files: browserDeviceFiles(),
    cloud: cloudOf(),
    packages: browserPackages(),
    host: browserFileHost(),
    now: () => r.get(CLOCK).now(),
    errors: r.get(ERRORS),
    t: (k, p) => i18n.t(k, p),
    errText: e => i18n.err(e),
    atob: s => atob(s),
  });
}

/** NoemaCore.sourceFiles: the same object as window.NoemaCore?.sourceFiles (published by start(), src/composition/browser.ts). */
export const sourceFilesBridge: BridgeExtension = { name: 'sourceFiles', build: r => createSourceFilesDoor(r) };
