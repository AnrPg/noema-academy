/* An in-memory private bucket for the connector's unit tests: the Storage methods the tools use (signed links as plain
   URLs, text / JSON reads, JSON writes, listing a folder, removal). */
import type { Storage, StorageObject } from '../services/storage.ts';

export interface FakeStorage {
  storage: Storage;
  files: Map<string, string>;
}

export function fakeStorage(): FakeStorage {
  const files = new Map<string, string>();
  const ok = <T>(x: T): Promise<T> => Promise.resolve(x);
  const storage = {
    uploadUrl: (p: string) => ok('https://sb.test/storage/v1/upload/' + p),
    downloadUrl: (p: string) => ok('https://sb.test/storage/v1/download/' + p),
    text: (p: string) => ok(files.get(p) ?? null),
    json: <T>(p: string): Promise<T | null> => {
      const t = files.get(p);
      if (t == null) return ok(null);
      try {
        return ok(JSON.parse(t) as T);
      } catch {
        return ok(null);
      }
    },
    writeJson: (p: string, body: string | Uint8Array) => {
      files.set(p, typeof body === 'string' ? body : new TextDecoder().decode(body));
      return ok(undefined);
    },
    list: (prefix: string, limit = 1000, search = ''): Promise<StorageObject[]> =>
      ok(
        [...files.keys()]
          .filter(k => k.startsWith(prefix) && !k.slice(prefix.length).includes('/') && k.slice(prefix.length).includes(search))
          .sort()
          .slice(0, limit)
          .map((k): StorageObject => ({ name: k.slice(prefix.length) })),
      ),
    remove: (ps: string[]) => {
      for (const p of ps) files.delete(p);
      return ok(undefined);
    },
  } as unknown as Storage;
  return { storage, files };
}
