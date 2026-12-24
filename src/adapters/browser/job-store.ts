/**
 * The JobStore port over an IndexedDB database of its own with one object store of in-line keys (`id`): the pack
 * builder's jobs live in `noema-claude` / `jobs`, as engine/claude.js kept them, so a job started before is resumed.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../kernel/result.ts';
import type { JobStore } from '../../ports/job-store.ts';

export interface IdbJobStoreOptions {
  readonly name: string;
  readonly store: string;
  readonly indexedDB: () => IDBFactory | undefined;
}

const failed = (what: string, cause: unknown): NoemaError => new NoemaError('storage.failed', `the job store could not ${what}`, { cause });

export function idbJobStore<T extends { readonly id: string }>(o: IdbJobStoreOptions): JobStore<T> {
  let opening: Promise<Result<IDBDatabase>> | null = null;
  const open = (): Promise<Result<IDBDatabase>> =>
    (opening ??= new Promise(resolve => {
      let r: IDBOpenDBRequest;
      try {
        const f = o.indexedDB();
        if (!f) {
          resolve(err(new NoemaError('storage.unavailable', 'no IndexedDB here')));
          return;
        }
        r = f.open(o.name, 1);
      } catch (e) {
        resolve(err(new NoemaError('storage.unavailable', 'IndexedDB is blocked', { cause: e })));
        return;
      }
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(o.store)) r.result.createObjectStore(o.store, { keyPath: 'id' });
      };
      r.onsuccess = () => {
        resolve(ok(r.result));
      };
      r.onerror = () => {
        opening = null; // tried again next time
        resolve(err(new NoemaError('storage.unavailable', 'IndexedDB could not be opened', { cause: r.error })));
      };
    }));
  async function tx<R>(mode: IDBTransactionMode, what: string, work: (s: IDBObjectStore) => IDBRequest | null): AsyncResult<R> {
    const db = await open();
    if (!db.ok) return db;
    return new Promise(resolve => {
      try {
        const t = db.value.transaction(o.store, mode);
        const q = work(t.objectStore(o.store));
        t.oncomplete = () => {
          resolve(ok(q?.result as R));
        };
        t.onerror = () => {
          resolve(err(failed(what, t.error)));
        };
        t.onabort = () => {
          resolve(err(failed(what, t.error)));
        };
      } catch (e) {
        resolve(err(failed(what, e)));
      }
    });
  }
  return {
    put: job => tx<undefined>('readwrite', 'save a job', s => s.put(job)).then(r => (r.ok ? ok(undefined) : r)),
    get: id => tx<T | undefined>('readonly', 'read a job', s => s.get(id)),
    delete: id => tx<undefined>('readwrite', 'delete a job', s => s.delete(id)).then(r => (r.ok ? ok(undefined) : r)),
    all: () => tx<T[] | undefined>('readonly', 'list the jobs', s => s.getAll()).then(r => (r.ok ? ok(r.value ?? []) : r)),
  };
}
