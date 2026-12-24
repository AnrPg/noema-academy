/**
 * The entry tables (cloud/supabase.sql §17, docs/SYNC.md §Entry tables): one row per entry instead of one key/value row per
 * cache, so this device, the others and the Claude connector writing at the same time never drop each other's entry.
 *
 *  • source_files  subject × source → its meta (👁 the files of a subject's sources)     cache a:srcfiles:<subject>
 *  • bridges       pack × pair → its summary (文A, src/features/bridges)                   cache a:bridges
 *  • bookmarks     bookmark → its record (docs/BOOKMARKS.md §4)                            cache a:bookmarks
 *  • user_media    subject × item → its record (docs/MULTIMEDIA.md §6)                     cache a:usermedia:<subject>
 *
 * This device keeps them in local caches (the screens read those). A change goes into an outbox (`RowBox`, kept in the
 * account's meta:rowbox) and is sent with the next push; a pull rebuilds the caches from the rows plus what the outbox still
 * holds. Bookmarks and media are written by the study pages as a whole object: each write is compared with the copy before it
 * and only the entries that changed are queued (`diffed`). A removal there is a stamped tombstone, so it travels like any
 * change; the server keeps the later change of an entry (its meta.upd). Pure: the columns of the rows are the adapter's.
 */

import { textOf } from '../../../kernel/text.ts';
import type { Entry, EntryTable } from '../../../ports/cloud.ts';

export type { Entry, EntryTable };
export const ENTRY_TABLES: readonly EntryTable[] = ['source_files', 'bridges', 'bookmarks', 'user_media'];

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x !== null && typeof x === 'object' && !Array.isArray(x);

export interface TableDef {
  /** The cache key of an entry's first id. */
  key(a: string): string;
  /** Is this cache key one of the table's? */
  mine(k: string): boolean;
  set(cache: Obj, a: string, b: string | null, meta: unknown): void;
  del(cache: Obj, a: string, b: string | null): void;
  /** The entries of one cache. */
  entries(k: string, cache: unknown): Entry[];
  /** Written as a whole object: each write is compared with the copy before it. */
  readonly diffed: boolean;
}

const obj = (x: unknown): Obj => (isObj(x) ? x : {});
const SRC = 'a:srcfiles:',
  MEDIA = 'a:usermedia:';

export const TABLES: { readonly [t in EntryTable]: TableDef } = {
  source_files: {
    key: a => SRC + a,
    mine: k => k.startsWith(SRC),
    set: (v, _a, b, m) => {
      v[b ?? ''] = m;
    },
    del: (v, _a, b) => {
      Reflect.deleteProperty(v, b ?? '');
    },
    entries: (k, v) => Object.entries(obj(v)).map(([b, m]) => [k.slice(SRC.length), b, m] as const),
    diffed: false,
  },
  bridges: {
    key: () => 'a:bridges',
    mine: k => k === 'a:bridges',
    set: (v, a, b, m) => {
      const o = obj(v[a]);
      o[b ?? ''] = m;
      v[a] = o;
    },
    del: (v, a, b) => {
      const o = v[a];
      if (!isObj(o)) return;
      Reflect.deleteProperty(o, b ?? '');
      if (!Object.keys(o).length) Reflect.deleteProperty(v, a);
    },
    entries: (_k, v) => Object.entries(obj(v)).flatMap(([a, o]) => Object.entries(obj(o)).map(([b, m]) => [a, b, m] as const)),
    diffed: false,
  },
  bookmarks: {
    key: () => 'a:bookmarks',
    mine: k => k === 'a:bookmarks',
    set: (v, a, _b, m) => {
      v[a] = m;
    },
    del: (v, a) => {
      Reflect.deleteProperty(v, a);
    },
    entries: (_k, v) => Object.entries(obj(v)).map(([a, m]) => [a, null, m] as const),
    diffed: true,
  },
  user_media: {
    key: a => MEDIA + a,
    mine: k => k.startsWith(MEDIA),
    set: (v, _a, b, m) => {
      v[b ?? ''] = m;
    },
    del: (v, _a, b) => {
      Reflect.deleteProperty(v, b ?? '');
    },
    entries: (k, v) => Object.entries(obj(v)).map(([b, m]) => [k.slice(MEDIA.length), b, m] as const),
    diffed: true,
  },
};

/** The table a cache key belongs to, if any. */
export const tableOf = (k: string): EntryTable | null => ENTRY_TABLES.find(t => TABLES[t].mine(k)) ?? null;

/** A queued change of one entry. `mark` tells a change from a later one of the same entry (only the one sent is removed). */
export type RowChange = { readonly op: 'put'; readonly meta: unknown } | { readonly op: 'del'; readonly upd?: string };
export type RowOp = RowChange & { readonly t: EntryTable; readonly a: string; readonly b: string | null; readonly mark: number };
/** The outbox: one change per entry (the last one wins). */
export type RowBox = Readonly<Record<string, RowOp>>;

export const boxId = (t: EntryTable, a: string, b: string | null): string => JSON.stringify([t, a, b]);

const updOf = (m: unknown): string => (isObj(m) && m['upd'] ? textOf(m['upd']) : '');

/**
 * A write of a diffed cache → the change of every entry that differs from the copy before it (`was`: the cache as the last pull
 * or write left it; unknown → every entry is sent, none removed). A removed entry is removed only at the version removed here:
 * a row another device changed since stays.
 */
export function diffCache(t: EntryTable, k: string, was: unknown, now: unknown): Array<{ a: string; b: string | null; change: RowChange }> {
  const d = TABLES[t],
    out: Array<{ a: string; b: string | null; change: RowChange }> = [];
  const before = new Map(was !== undefined ? d.entries(k, was).map(([a, b, m]) => [boxId(t, a, b), m] as const) : []);
  const nowEntries = d.entries(k, now);
  for (const [a, b, m] of nowEntries)
    if (isObj(m) && JSON.stringify(before.get(boxId(t, a, b))) !== JSON.stringify(m)) out.push({ a, b, change: { op: 'put', meta: m } });
  if (was !== undefined) {
    const left = new Set(nowEntries.map(([a, b]) => boxId(t, a, b)));
    for (const [a, b, m] of d.entries(k, was))
      if (!left.has(boxId(t, a, b))) {
        const upd = updOf(m);
        out.push({ a, b, change: upd ? { op: 'del', upd } : { op: 'del' } });
      }
  }
  return out;
}

/**
 * The first pull of a table sends up every entry this device has and the table lacks (made before the tables), and — for a
 * diffed table — every entry here that is newer than the table's (an edit made offline before the move).
 */
export function entriesToSend(
  t: EntryTable,
  caches: ReadonlyArray<readonly [string, unknown]>,
  there: ReadonlyMap<string, unknown>,
  box: RowBox,
): Array<{ a: string; b: string | null; meta: unknown }> {
  const d = TABLES[t],
    out: Array<{ a: string; b: string | null; meta: unknown }> = [];
  for (const [k, v] of caches) {
    if (!d.mine(k)) continue;
    for (const [a, b, m] of d.entries(k, v)) {
      const id = boxId(t, a, b);
      if (!isObj(m) || id in box) continue;
      if (!there.has(id) || (d.diffed && updOf(m) > updOf(there.get(id)))) out.push({ a, b, meta: m });
    }
  }
  return out;
}

/** The table's rows plus what the outbox still holds → the caches as they must be now (cache key → its object). */
export function rebuildCaches(t: EntryTable, rows: readonly Entry[], box: RowBox): Map<string, Obj> {
  const d = TABLES[t],
    have = new Map<string, Obj>(),
    there = new Map<string, unknown>();
  const cache = (a: string): Obj => {
    const k = d.key(a);
    let v = have.get(k);
    if (!v) have.set(k, (v = {}));
    return v;
  };
  for (const [a, b, m] of rows) {
    d.set(cache(a), a, b, m);
    there.set(boxId(t, a, b), m);
  }
  for (const op of Object.values(box)) {
    if (op.t !== t) continue;
    const v = cache(op.a);
    if (op.op === 'put') d.set(v, op.a, op.b, op.meta);
    else if (!(op.upd && updOf(there.get(boxId(t, op.a, op.b))) > op.upd)) d.del(v, op.a, op.b); // a row changed since the version removed here stays
  }
  return have;
}
