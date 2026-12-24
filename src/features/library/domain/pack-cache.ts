/**
 * The device's copies of a cloud account's subjects: a cache sized for the strictest browser. A cloud account's packs and
 * translation files live in its storage; this device keeps copies so that lessons open at once and offline. Safari is the
 * strictest browser (at most about 1 GB a site, much less in an iPhone's web views, and a site unused for 7 days loses it
 * all), so the copies stay under a budget (PACK_BUDGET, or a quarter of what the browser grants when that is less): the
 * least recently opened leave first, and a write the device refuses as full makes room and tries once more. A copy leaves
 * only when it is known to be what the account's storage holds: it came down from there, or its upload from here succeeded
 * (ok), or (a copy kept before this index) the stored file has its very size. A copy written here and not uploaded yet is
 * the only one: it stays. A local profile's packs never enter the cache.
 *
 * The index (the 'packs' store's key cache|<account>): { [packId]: { at: last opened, b: { pack|<locale>: bytes },
 * ok: { part: bool } }, '@adopted': 1 }.
 */

export const PACK_BUDGET = 150 * 1024 * 1024;

/** One subject's copies: when it was last opened, the bytes of each part ('pack' or a locale), whether each is the account's. */
export interface CacheEntry {
  at: number;
  b: Record<string, number>;
  /** what the cloud confirmed, per part (an index written before this was known has none) */
  ok?: Record<string, boolean>;
}
/** The index as stored ('@adopted': the copies kept before the index were measured once). */
export type CacheIndex = Record<string, CacheEntry | 1 | undefined>;

export const ADOPTED = '@adopted';
export const cacheKey = (acc: string): string => 'cache|' + acc;
/** A translation's key in the 'packs' store. */
export const trKey = (acc: string, id: string, loc: string): string => `tr|${acc}|${id}|${loc}`;
/** A part's key in the 'packs' store: the pack itself (<account>|<id>) or a translation. */
export const partKey = (acc: string, id: string, part: string): string => (part === 'pack' ? acc + '|' + id : trKey(acc, id, part));
/** A part's file in the account's packs/ folder. */
export const partName = (id: string, part: string): string => (part === 'pack' ? id + '.json' : `${id}.tr.${part}.json`);

/** The budget on a device that grants `quota` bytes to the site (0: unknown). */
export const budgetOf = (quota: number): number => Math.min(PACK_BUDGET, quota ? Math.floor(quota / 4) : PACK_BUDGET);

/** A storage write refused because the device is full. */
export const isQuota = (e: unknown): boolean => {
  if (!e || typeof e !== 'object') return false;
  const x = e as { name?: unknown; code?: unknown };
  return x.name === 'QuotaExceededError' || x.name === 'NS_ERROR_DOM_QUOTA_REACHED' || x.code === 22 || x.code === 1014;
};

/** The subjects of the index with their copies. */
export const entriesOf = (ix: CacheIndex): [string, CacheEntry][] =>
  Object.entries(ix).filter((x): x is [string, CacheEntry] => x[0] !== ADOPTED && typeof x[1] === 'object');
/** The bytes a subject's copies take. */
export const bytesOf = (e: CacheEntry | undefined): number => Object.values(e?.b ?? {}).reduce((a, n) => a + (n || 0), 0);
/** The entry of a subject, made when it is not there. */
export function entryOf(ix: CacheIndex, id: string, at = 0): CacheEntry {
  const e = ix[id];
  if (e && typeof e === 'object') {
    e.ok ??= {};
    return e;
  }
  const made: CacheEntry = { at, b: {}, ok: {} };
  ix[id] = made;
  return made;
}

/** The subjects whose copies may leave, least recently opened first (never `keep`). */
export const evictionOrder = (ix: CacheIndex, keep: string | null): [string, CacheEntry][] =>
  entriesOf(ix)
    .filter(([id]) => id !== keep)
    .sort((a, b) => (a[1].at || 0) - (b[1].at || 0));

/** Whether a part of a copy is what the account's storage holds: `size` the stored file's size (null: not there). */
export function partIsStored(e: CacheEntry, part: string, size: number | null): boolean {
  if (size == null) return false; // not in the account's storage: this copy is the only one, it stays
  const ok = e.ok?.[part];
  return !(ok === false || (ok !== true && size !== e.b[part])); // changed here since, or not known to be the same file
}

/** How many copies leave at most when the device says it is full: the older half, at least one. */
export const fullDeviceCount = (n: number): number => Math.max(1, Math.ceil(n / 2));
