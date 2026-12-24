/**
 * One IndexedDB object store as a small record store of the page: the files kept on this device ("noema-files" / "files",
 * out-of-line keys: the DeviceFiles port, src/ports/source-files.ts) and the runs of the browser's pack generator
 * ("noema-packgen" / "runs", keyPath "id"). The names and shapes are the ones the older scripts wrote, so nothing kept
 * on a device is lost.
 */
import type { DeviceFile, DeviceFiles } from '../../ports/source-files.ts';

export interface IdbRecords<T> {
  get(key: string): Promise<T | null>;
  /** With a keyPath the key is in the value; without one it is given. */
  put(value: T, key?: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export function idbRecords<T>(name: string, store: string, keyPath: string | null, idb?: IDBFactory): IdbRecords<T> {
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> =>
    (db ??= new Promise<IDBDatabase>((res, rej) => {
      const f = idb ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB;
      if (!f) {
        rej(new Error('this browser has no IndexedDB'));
        return;
      }
      const q = f.open(name, 1);
      q.onupgradeneeded = () => {
        if (keyPath) q.result.createObjectStore(store, { keyPath });
        else q.result.createObjectStore(store);
      };
      q.onsuccess = () => {
        res(q.result);
      };
      q.onerror = () => {
        rej(q.error ?? new Error('indexedDB'));
      };
    }).catch((e: unknown) => {
      db = null; // tried again next time
      throw e;
    }));
  const tx = async <R>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest | null): Promise<R> => {
    const d = await open();
    return new Promise<R>((res, rej) => {
      const t = d.transaction(store, mode);
      const r = f(t.objectStore(store));
      t.oncomplete = () => {
        res(r?.result as R);
      };
      t.onerror = () => {
        rej(t.error ?? new Error('indexedDB'));
      };
    });
  };
  return {
    get: async key => (await tx<T | undefined>('readonly', s => s.get(key))) ?? null,
    put: async (value, key) => {
      await tx('readwrite', s => (keyPath ? s.put(value) : s.put(value, key)));
    },
    delete: async key => {
      await tx('readwrite', s => s.delete(key));
    },
  };
}

/** The files kept on this device (DeviceFiles): get answers null when the store cannot be opened. */
export function browserDeviceFiles(idb?: IDBFactory): DeviceFiles {
  const r = idbRecords<DeviceFile>('noema-files', 'files', null, idb);
  return {
    get: key => r.get(key).catch(() => null), // no store on this device (private mode): the file is not here
    put: (key, file) => r.put(file, key),
    delete: key => r.delete(key),
  };
}
