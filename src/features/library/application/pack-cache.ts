/**
 * The device's copies of a cloud account's subjects, kept inside the budget (domain/pack-cache.ts says why and how). One
 * change of the index at a time; a local profile's pack is the only copy and is written as it is.
 */
import {
  ADOPTED,
  budgetOf,
  bytesOf,
  cacheKey,
  entriesOf,
  entryOf,
  evictionOrder,
  fullDeviceCount,
  isQuota,
  partIsStored,
  partKey,
  partName,
  type CacheIndex,
} from '../domain/pack-cache.ts';
import type { LibraryDeps } from './ports.ts';

/** The bytes of a value as uploaded (its JSON). */
export const sizeOf = (v: unknown): number => {
  try {
    return new TextEncoder().encode(JSON.stringify(v)).length;
  } catch {
    return 0; // a value that is no JSON is never uploaded: it counts for nothing
  }
};

export interface PackCache {
  /** Keep a copy (part: 'pack' or a locale) on this device, inside the budget. fromCloud: it came down from the account (it
      may leave later); false: pinned until markCopy(…, true) says its upload succeeded; left out: unchanged (the same pack
      with its web pictures embedded). Rejects only on a local profile. */
  keepCopy(acc: string, id: string, value: unknown, part?: string, o?: { fromCloud?: boolean }): Promise<void>;
  /** its upload succeeded (true: it may leave later) or it was changed here (false: pinned) */
  markCopy(acc: string, id: string, part: string, ok: boolean): Promise<void>;
  /** a copy was opened: it is the last to leave */
  touchCopy(acc: string, id: string): void;
  /** a subject leaves the index (deleted) */
  forget(acc: string, id: string): Promise<void>;
  /** the subjects whose copy is known to be the account's file (a restore point needs no copy of those) */
  confirmedCopies(acc: string): Promise<Set<string>>;
  /** the device is full: the older half of the copies leave (never `open`) → bytes freed */
  freeSpace(acc: string, open: string | null): Promise<number>;
  /** what this session downloaded of a subject is not it any more (another device, a new import) */
  onDropped(f: (acc: string, id: string) => void): void;
}

export function createPackCache(d: LibraryDeps): PackCache {
  let budgetNow: number | null = null;
  const budget = async (): Promise<number> => (budgetNow ??= budgetOf(await d.quota().catch(() => 0)));
  let inCloud: Promise<Map<string, number> | null> | null = null; // the account's packs/ listing, read once a session and only when a copy may have to leave
  async function cloudSize(acc: string, name: string): Promise<number | null> {
    if (!d.cloud.isAccount(acc)) return null;
    inCloud ??= d.cloud
      .list('packs/')
      .then(l => new Map((l ?? []).map(o => [o.name, o.size] as const)))
      .catch(() => null);
    const m = await inCloud;
    if (!m) inCloud = null; // could not be listed: nothing leaves now, asked again next time
    return m?.get(name) ?? null;
  }
  const dropped: ((acc: string, id: string) => void)[] = [];

  let queue: Promise<unknown> = Promise.resolve(); // one change of the index at a time
  function edit<T>(acc: string, f: (ix: CacheIndex) => Promise<T> | T): Promise<T> {
    const run = queue.then(async () => {
      const ix = ((await d.db.get(cacheKey(acc)).catch(() => null)) ?? {}) as CacheIndex;
      if (!ix[ADOPTED]) await adopt(acc, ix);
      const r = await f(ix);
      // the index is small; a refused write is tried with the next change
      await d.db.put(cacheKey(acc), ix).catch((e: unknown) => {
        d.report(e, 'loader.cache.index', 'info');
      });
      return r;
    });
    queue = run.catch(() => undefined);
    return run;
  }
  /** copies kept before the index, measured once (one at a time): the oldest of all, first to make room */
  async function adopt(acc: string, ix: CacheIndex): Promise<void> {
    const measure = async (k: string, id: string, part: string): Promise<void> => {
      const e = entryOf(ix, id);
      if (e.b[part] == null) e.b[part] = sizeOf(await d.db.get(k).catch(() => null));
    };
    for (const k of await d.db.keys(acc + '|').catch(() => [])) await measure(k, k.slice(acc.length + 1), 'pack');
    for (const k of await d.db.keys('tr|' + acc + '|').catch(() => [])) {
      const [id, loc] = k.slice(acc.length + 4).split('|');
      if (id && loc) await measure(k, id, loc);
    }
    ix[ADOPTED] = 1;
  }
  /** every part of the copy is what the account holds → it may leave (and does) */
  async function dropCopy(acc: string, ix: CacheIndex, id: string): Promise<boolean> {
    const e = entryOf(ix, id);
    for (const part of Object.keys(e.b)) if (!partIsStored(e, part, await cloudSize(acc, partName(id, part)))) return false;
    for (const part of Object.keys(e.b))
      await d.db.del(partKey(acc, id, part)).catch((x: unknown) => {
        d.report(x, 'loader.cache.drop', 'info');
      });
    for (const f of dropped) f(acc, id);
    Reflect.deleteProperty(ix, id);
    return true;
  }
  /** copies leave, least recently opened first, until `need` more bytes fit the budget (all: a full device, the older half
      leaves, at least one); never `keep` → bytes freed */
  async function makeRoom(acc: string, ix: CacheIndex, need: number, keep: string | null, all = false): Promise<number> {
    const max = await budget();
    let total = entriesOf(ix).reduce((a, [, e]) => a + bytesOf(e), 0) + need,
      freed = 0,
      n = 0;
    const order = evictionOrder(ix, keep);
    for (const [id, e] of order) {
      if (all ? n >= fullDeviceCount(order.length) : total <= max) break;
      const sz = bytesOf(e);
      if (await dropCopy(acc, ix, id)) {
        total -= sz;
        freed += sz || 1;
        n++;
      }
    }
    return freed;
  }

  return {
    keepCopy(acc, id, value, part = 'pack', o = {}) {
      const key = partKey(acc, id, part);
      if (!d.cloud.isAccount(acc)) return d.db.put(key, value);
      const bytes = sizeOf(value);
      return edit(acc, async ix => {
        const en = entryOf(ix, id),
          more = bytes - (en.b[part] ?? 0); // a replacement needs only the difference
        if (more > 0) await makeRoom(acc, ix, more, id);
        try {
          await d.db.put(key, value);
        } catch (e) {
          if (!isQuota(e) || !(await makeRoom(acc, ix, Math.max(more, 0), id, true))) throw e;
          await d.db.put(key, value);
        }
        en.at = d.now();
        en.b[part] = bytes;
        (en.ok ??= {})[part] = o.fromCloud ?? en.ok[part] ?? false; // undefined: the same file with more in it (web pictures)
      }).catch((e: unknown) => {
        // it stays in memory and in the account: nothing to tell the learner
        d.report(e, 'loader.cache.keep', 'info');
      });
    },
    markCopy: (acc, id, part, ok) =>
      d.cloud.isAccount(acc)
        ? edit(acc, ix => {
            (entryOf(ix, id, d.now()).ok ??= {})[part] = ok;
          }).catch((e: unknown) => {
            d.report(e, 'loader.cache.mark', 'info');
          })
        : Promise.resolve(),
    touchCopy(acc, id) {
      if (d.cloud.isAccount(acc))
        edit(acc, ix => {
          const e = ix[id];
          if (e && typeof e === 'object') e.at = d.now();
        }).catch((e: unknown) => {
          d.report(e, 'loader.cache.touch', 'info');
        });
    },
    forget: (acc, id) =>
      d.cloud.isAccount(acc)
        ? edit(acc, ix => {
            Reflect.deleteProperty(ix, id);
          }).catch((e: unknown) => {
            d.report(e, 'loader.cache.forget', 'info');
          })
        : Promise.resolve(),
    confirmedCopies: async acc =>
      d.cloud.isAccount(acc)
        ? edit(
            acc,
            ix =>
              new Set(
                entriesOf(ix)
                  .filter(([, e]) => e.ok?.['pack'] === true)
                  .map(([id]) => id),
              ),
          ).catch(() => new Set<string>())
        : new Set<string>(),
    freeSpace: async (acc, open) => (d.cloud.isAccount(acc) ? edit(acc, ix => makeRoom(acc, ix, 0, open, true)).catch(() => 0) : 0),
    onDropped(f) {
      dropped.push(f);
    },
  };
}
