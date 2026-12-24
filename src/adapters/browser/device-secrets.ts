/**
 * DeviceSecrets in the browser (src/ports/device-secrets.ts, docs/adr/057 "The token rule"): IndexedDB database
 * "noema-device-secrets", apart from the account's store (src/adapters/browser/storage.ts), so nothing here is synced, backed up
 * or exported. Store "key" holds ONE AES-GCM 256 key made by WebCrypto with extractable: false — its bytes can never be read, not
 * even by this page, only used to encrypt and decrypt here. Store "secrets" holds, per name, { iv, data }: a fresh 96-bit IV and
 * the ciphertext (with GCM's tag) of the value. Clearing the site's data removes both; a key that is gone makes the old values
 * unreadable (get answers null, and the caller asks the learner to link again).
 *
 * `backend` is the storage under it (IndexedDB by default; a test passes one in memory, src/adapters/browser/device-secrets.test.ts).
 */
import type { DeviceSecrets } from '../../ports/device-secrets.ts';

const DB = 'noema-device-secrets',
  KEYS = 'key',
  SECRETS = 'secrets',
  KEY_ID = 'aes-gcm-1';

/** what the adapter needs of a key-value store with two stores (IndexedDB) */
export interface SecretsBackend {
  get(store: string, key: string): Promise<unknown>;
  put(store: string, key: string, value: unknown): Promise<void>;
  delete(store: string, key: string): Promise<void>;
  keys(store: string): Promise<readonly string[]>;
}

interface Sealed {
  readonly iv: Uint8Array;
  readonly data: Uint8Array;
}
const isSealed = (v: unknown): v is Sealed =>
  !!v && typeof v === 'object' && (v as Sealed).iv instanceof Uint8Array && (v as Sealed).data instanceof Uint8Array;

/** IndexedDB as the backend */
export function indexedDbBackend(idb: IDBFactory): SecretsBackend {
  let db: Promise<IDBDatabase> | null = null;
  const conn = (): Promise<IDBDatabase> =>
    (db ??= new Promise((res, rej) => {
      const q = idb.open(DB, 1);
      q.onupgradeneeded = () => {
        q.result.createObjectStore(KEYS);
        q.result.createObjectStore(SECRETS);
      };
      q.onsuccess = () => {
        res(q.result);
      };
      q.onerror = () => {
        db = null;
        rej(q.error ?? new Error('indexedDB'));
      };
    }));
  const run = async <T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const d = await conn();
    return new Promise((res, rej) => {
      const r = f(d.transaction(store, mode).objectStore(store));
      r.onsuccess = () => {
        res(r.result as T);
      };
      r.onerror = () => {
        rej(r.error ?? new Error('indexedDB'));
      };
    });
  };
  return {
    get: (store, key) => run<unknown>(store, 'readonly', s => s.get(key)),
    put: async (store, key, value) => {
      await run(store, 'readwrite', s => s.put(value, key));
    },
    delete: async (store, key) => {
      await run(store, 'readwrite', s => s.delete(key));
    },
    keys: async store =>
      (await run<IDBValidKey[]>(store, 'readonly', s => s.getAllKeys())).filter((k): k is string => typeof k === 'string'),
  };
}

export function browserDeviceSecrets(o: { readonly backend?: SecretsBackend; readonly subtle?: SubtleCrypto } = {}): DeviceSecrets {
  const backend = o.backend ?? indexedDbBackend(indexedDB);
  const subtle = o.subtle ?? crypto.subtle;
  let key: Promise<CryptoKey> | null = null;
  /** the device's key: the one kept, or a new non-extractable one (made once) */
  const theKey = (): Promise<CryptoKey> =>
    (key ??= (async () => {
      const have = await backend.get(KEYS, KEY_ID);
      if (have && typeof have === 'object' && (have as CryptoKey).type === 'secret') return have as CryptoKey;
      const k = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await backend.put(KEYS, KEY_ID, k);
      return k;
    })().catch((e: unknown) => {
      key = null;
      throw e;
    }));
  const enc = new TextEncoder(),
    dec = new TextDecoder();
  return {
    async put(name, value) {
      const k = await theKey();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(value)));
      await backend.put(SECRETS, name, { iv, data } satisfies Sealed);
    },
    async get(name) {
      const v = await backend.get(SECRETS, name);
      if (!isSealed(v)) return null;
      try {
        const k = await theKey();
        return dec.decode(
          await subtle.decrypt({ name: 'AES-GCM', iv: v.iv as Uint8Array<ArrayBuffer> }, k, v.data as Uint8Array<ArrayBuffer>),
        );
      } catch {
        return null; // made under a key that is gone (the site's data was partly cleared): unreadable, link again
      }
    },
    remove: name => backend.delete(SECRETS, name),
    async names(prefix) {
      return (await backend.keys(SECRETS)).filter(k => k.startsWith(prefix)).sort();
    },
  };
}

/** removes every value whose name starts with a prefix, without the key (nothing is decrypted): an account's records when it
    logs out of a shared device (src/composition/shell/tools-page.ts, docs/adr/057 "The token rule") → how many were removed */
export async function forgetDeviceSecrets(prefix: string, backend: SecretsBackend = indexedDbBackend(indexedDB)): Promise<number> {
  if (!prefix) return 0; // never everything
  const names = (await backend.keys(SECRETS)).filter(k => k.startsWith(prefix));
  for (const n of names) await backend.delete(SECRETS, n);
  return names.length;
}
