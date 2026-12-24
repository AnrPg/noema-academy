/**
 * The key/value channel (docs/SYNC.md §Key/value): the rest of an account's device store that is neither progress (the
 * learning log's events) nor settings (the registers) — Roadmaps, language courses, records… — mirrored into the cloud's
 * rows (Remote rows `kv`, table noema_kv; key = the part after `noema1:<account>:`), and the entry tables (entry-tables.ts).
 *
 * Compare-and-swap, so no device can overwrite a newer copy whatever its clock says: every device remembers, per key, the
 * cloud version its copy comes from (meta:base) and which keys it changed since (meta:unsynced, a mark per change). A push
 * only replaces the row if it is still that version; when it is not, or when a pull finds a key changed on both sides, the
 * two copies are combined (kv-merge.ts) and a restore point is kept first when something could be dropped.
 * A pull first reads only the keys and their versions, then the values of the rows that changed (a sync where nothing changed
 * downloads no Roadmap and no course again). The cloud's old rows of progress and settings (from before the log and the
 * registers) are taken in once per version (meta:legacy).
 *
 * Everything this channel keeps is in the account's meta keys of the device store, in the same form as before the port
 * (meta:base, meta:unsynced, meta:legacy, meta:rowbox, meta:rowsync), so a device keeps what it had not sent yet.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { fromPromise, ok, unwrap, type AsyncResult } from '../../../kernel/result.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { RemoteRow, RemoteRows } from '../../../ports/remote.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import {
  boxId,
  diffCache,
  ENTRY_TABLES,
  entriesToSend,
  rebuildCaches,
  TABLES,
  tableOf,
  type EntryTable,
  type RowBox,
  type RowChange,
  type RowOp,
} from '../domain/entry-tables.ts';
import { accountPrefix, deviceKey, kvSkip, legacyKey, SETTINGS_KEY, tabled } from '../domain/kv-keys.ts';
import { mergeValue, type CurriculumMerge } from '../domain/kv-merge.ts';
import type { EntryTableServer, SyncChannel } from './ports.ts';

export const KV_COLLECTION = 'kv';
/** A key that keeps changing on another device is given up for this round after this many tries. */
const MAX_TRIES = 3;
/** At most one restore point before combining every 10 minutes. */
const RESTORE_POINT_EVERY_MS = 10 * 60_000;

/** What the channel needs of the page around it (the old screens' store, the Roadmaps, the backups). */
export interface KvHost {
  /** Every key (without the account prefix) the account has on this device. */
  accountKeys(account: string): readonly string[];
  /** Keeps a restore point of the account (before combining drops anything). */
  restorePoint(account: string): Promise<void>;
  /** The Roadmaps' merge of two copies of a Roadmap record (null: none here). */
  readonly mergeCurriculum: CurriculumMerge | null;
  /** The Gemini key kept on this device (an older version synced it inside a:settings). */
  geminiKey(account: string): { get(): string | null; set(key: string): void };
  /** The cloud's old a:settings row, field by field as old as the row → the device keys it changed. */
  importLegacySettings(account: string, text: string, version: string): Promise<readonly string[]>;
  /** One of the cloud's old progress rows → the learning log's migration. */
  legacyProgress(account: string, key: string, text: string): Promise<void>;
  /** The settings record changed here (the registers note it). */
  settingsChanged(account: string): void;
  /** Something waits to be sent (the loop's wait starts). */
  changed(): void;
  /** Device keys this channel changed outside a pull (a combined copy of a push): the open page folds them in. */
  remote(account: string, keys: readonly string[]): void;
  /** A pull ended → its device keys (the open subject reads its results inbox). */
  pulled(account: string, keys: readonly string[]): void;
  /** Right before the page is left: what the open page holds is saved. */
  beforeLeave(): void;
}

export interface KvChannelDeps {
  readonly kv: KeyValueStore;
  readonly rows: RemoteRows;
  readonly tables: EntryTableServer;
  readonly now: () => number;
  readonly errors: ErrorReporter;
  readonly host: KvHost;
}

export interface KvChannel extends SyncChannel {
  /** A device key of the signed-in account was written by the app: queue it (a record, a diffed cache or the settings). */
  noteLocal(account: string, fullKey: string): void;
  /** Queues a change of one entry of an entry table for the next push. */
  queueRow(account: string, table: EntryTable, a: string, b: string | null, change: RowChange): void;
}

type Meta = Record<string, unknown>;
type Marks = Record<string, number>;
type Versions = Record<string, string>;

const isObj = (x: unknown): x is Meta => x !== null && typeof x === 'object' && !Array.isArray(x);
const parse = (s: string | null): unknown => {
  if (s === null) return undefined;
  try {
    return JSON.parse(s) as unknown;
  } catch {
    // not JSON (an older or broken copy): read as nothing, the cloud's copy or the next write replaces it
    return undefined;
  }
};

export function createKvChannel(d: KvChannelDeps): KvChannel {
  const { kv, host } = d;
  let seq = 0,
    full = false,
    restoredAt = 0;
  /** The diffed caches as the last pull or write left them (account|key → the cache). */
  const snap = new Map<string, unknown>();

  const read = (k: string): string | null => {
    const r = kv.get(k);
    return r.ok ? r.value : null;
  };
  const metaKey = (acc: string, name: string): string => deviceKey(acc, 'meta:' + name);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the shape of the meta map it reads
  const meta = <T extends Meta>(acc: string, name: string): T => {
    const v = parse(read(metaKey(acc, name)));
    return (isObj(v) ? v : {}) as T;
  };
  const metaSave = (acc: string, name: string, v: Meta): void => {
    const r = kv.set(metaKey(acc, name), JSON.stringify(v));
    if (!r.ok) full = true; // a full storage: the core warns the learner
  };
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the shape of the meta map it changes
  const metaSet = <T extends Meta>(acc: string, name: string, f: (m: T) => void): void => {
    const m = meta<T>(acc, name);
    f(m);
    metaSave(acc, name, m);
  };
  const newMark = (): number => d.now() * 1000 + (++seq % 1000);
  const markDirty = (acc: string, k: string): void => {
    metaSet<Marks>(acc, 'unsynced', m => {
      m[k] = newMark();
    });
    host.changed();
  };
  /** Clean only if not changed again meanwhile. */
  const clean = (acc: string, k: string, mark?: number): void => {
    metaSet<Marks>(acc, 'unsynced', m => {
      if (mark === undefined || m[k] === mark) Reflect.deleteProperty(m, k);
    });
  };
  const put = (fullKey: string, v: string): boolean => {
    if (kv.set(fullKey, v).ok) return true;
    full = true;
    return false;
  };
  const restorePoint = async (acc: string): Promise<void> => {
    const now = d.now();
    if (now - restoredAt < RESTORE_POINT_EVERY_MS) return;
    restoredAt = now;
    try {
      await host.restorePoint(acc);
    } catch (e) {
      d.errors.report(e, { where: 'cloud.restorepoint', severity: 'warning' });
    }
  };
  const curriculum = host.mergeCurriculum ?? undefined;
  const mergeCur = (k: string, base: string, other: string): string | null =>
    k.startsWith('a:curriculum:') && curriculum ? curriculum(k, base, other) : null;

  /* ---------- the entry tables ---------- */

  const queueRow = (acc: string, t: EntryTable, a: string, b: string | null, change: RowChange): void => {
    metaSet<Record<string, RowOp>>(acc, 'rowbox', m => {
      m[boxId(t, a, b)] = { t, a, b, ...change, mark: newMark() };
    });
    host.changed();
  };
  const rowDiff = (acc: string, k: string): void => {
    const t = tableOf(k);
    if (!t || !TABLES[t].diffed) return;
    const sk = acc + '|' + k,
      now = parse(read(deviceKey(acc, k))) ?? {};
    for (const x of diffCache(t, k, snap.get(sk), now)) queueRow(acc, t, x.a, x.b, x.change);
    snap.set(sk, now);
  };
  async function pushRows(acc: string, keepalive: boolean): Promise<number> {
    const box = meta<Record<string, RowOp>>(acc, 'rowbox');
    let n = 0;
    for (const [id, op] of Object.entries(box)) {
      if (!ENTRY_TABLES.includes(op.t)) continue;
      if (op.op === 'put') unwrap(await d.tables.put(op.t, op.a, op.b, op.meta, { keepalive }));
      else unwrap(await d.tables.remove(op.t, op.a, op.b, op.upd ?? null, { keepalive }));
      metaSet<Record<string, RowOp>>(acc, 'rowbox', m => {
        if (m[id]?.mark === op.mark) Reflect.deleteProperty(m, id);
      });
      n++;
    }
    return n;
  }
  async function pullRows(acc: string): Promise<string[]> {
    const pre = accountPrefix(acc),
      changed: string[] = [],
      rs = meta<{ at?: string; tables?: Record<string, boolean> }>(acc, 'rowsync');
    // the first pull of each table sends up what this device has and the table lacks (rowsync.at: the first two tables)
    const firstOf = (t: EntryTable): boolean => !rs.tables?.[t] && !(rs.at && (t === 'source_files' || t === 'bridges'));
    const localKeys = (): string[] => (unwrapKeys(kv.keys(pre)) ?? []).map(k => k.slice(pre.length)).filter(tabled);
    for (const t of ENTRY_TABLES) {
      const def = TABLES[t],
        rows = unwrap(await d.tables.list(t));
      const mine = localKeys().filter(k => def.mine(k));
      if (firstOf(t)) {
        const there = new Map(rows.map(([a, b, m]) => [boxId(t, a, b), m] as const));
        const caches = mine.map(k => [k, parse(read(pre + k)) ?? {}] as const);
        for (const x of entriesToSend(t, caches, there, meta<RowBox>(acc, 'rowbox')))
          queueRow(acc, t, x.a, x.b, { op: 'put', meta: x.meta });
      }
      const have = rebuildCaches(t, rows, meta<RowBox>(acc, 'rowbox'));
      for (const k of new Set([...have.keys(), ...mine])) {
        const h = have.get(k),
          v = h && Object.keys(h).length ? JSON.stringify(h) : null,
          cur = read(pre + k);
        if (v === cur) {
          if (def.diffed) snap.set(acc + '|' + k, parse(cur) ?? {});
          continue;
        }
        if (v === null) kv.delete(pre + k);
        else if (!put(pre + k, v)) continue;
        if (def.diffed) snap.set(acc + '|' + k, h ?? {});
        changed.push(pre + k);
      }
    }
    metaSave(acc, 'rowsync', {
      at: rs.at ?? new Date(d.now()).toISOString(),
      tables: Object.fromEntries(ENTRY_TABLES.map(t => [t, true])),
    });
    return changed;
  }
  const unwrapKeys = (r: ReturnType<KeyValueStore['keys']>): string[] | null => (r.ok ? r.value : null);

  /* ---------- the key/value rows ---------- */

  /** The cloud copy `cur` (null = deleted there) of a key this device changed too → combined into this device's copy. */
  async function resolve(acc: string, k: string, cur: RemoteRow | null): Promise<string | null> {
    const full_ = deviceKey(acc, k),
      local = read(full_),
      mark = meta<Marks>(acc, 'unsynced')[k];
    if (!cur) {
      metaSet<Versions>(acc, 'base', b => {
        Reflect.deleteProperty(b, k);
      });
      if (local === null) clean(acc, k, mark); // deleted there and here; else what this device has is uploaded again
      return null;
    }
    if (local === null || local === cur.value) {
      // deleted here but changed there (keep the data), or the same content
      if (local === null && !put(full_, cur.value)) return null;
      metaSet<Versions>(acc, 'base', b => {
        b[k] = cur.version;
      });
      clean(acc, k, mark);
      return local === null ? full_ : null;
    }
    const mtime = meta<Record<string, number>>(acc, 'mtime');
    const { value, lost } = mergeValue(k, local, cur.value, (mtime[k] ?? 0) > (Date.parse(cur.version) || 0), curriculum);
    if (lost) await restorePoint(acc);
    if (read(full_) !== local) return null; // changed again meanwhile: the next round combines that
    if (value !== local && !put(full_, value)) return null;
    metaSet<Versions>(acc, 'base', b => {
      b[k] = cur.version;
    });
    if (value === cur.value) clean(acc, k, mark);
    else markDirty(acc, k);
    return value !== local ? full_ : null;
  }

  /** Uploads one changed key, only over the cloud version this copy comes from; otherwise combines and tries again. */
  async function pushKey(acc: string, k: string, mark: number | undefined, keepalive: boolean, tries = 0): Promise<void> {
    const b = meta<Versions>(acc, 'base')[k] ?? null,
      full_ = deviceKey(acc, k);
    let v = read(full_);
    if (v !== null && k.startsWith('a:curriculum:') && !tries) {
      // an older copy saved on this device keeps the cloud's chapter plans (they are stamped, so merging is safe)
      const row = unwrap(await d.rows.get(KV_COLLECTION, k));
      const m = row ? mergeCur(k, v, row.value) : null;
      if (m && put(full_, m)) {
        v = m;
        host.remote(acc, [full_]);
      }
    }
    if (v === null) {
      if (!b) {
        clean(acc, k, mark); // never reached the cloud
        return;
      }
      const r = await d.rows.delete(KV_COLLECTION, k, { expected: b, keepalive });
      if (r.ok) {
        metaSet<Versions>(acc, 'base', x => {
          Reflect.deleteProperty(x, k);
        });
        clean(acc, k, mark);
        return;
      }
      if (r.error.code !== 'remote.conflict') throw r.error;
    } else {
      const r = await d.rows.put(KV_COLLECTION, k, v, { expected: b, keepalive });
      if (r.ok) {
        metaSet<Versions>(acc, 'base', x => {
          x[k] = r.value.version;
        });
        clean(acc, k, mark);
        return;
      }
      if (r.error.code !== 'remote.conflict') throw r.error;
    }
    // refused: another device (or the Claude connector) changed it since this device last saw it
    if (tries >= MAX_TRIES)
      throw new NoemaError('cloud.keeps_changing', `“${k}” keeps changing on another device: trying again later`, {
        params: { key: k },
        retryable: true,
      });
    const cur = unwrap(await d.rows.get(KV_COLLECTION, k));
    const changed = await resolve(acc, k, cur);
    if (changed) host.remote(acc, [changed]);
    const m = meta<Marks>(acc, 'unsynced')[k];
    if (m !== undefined) await pushKey(acc, k, m, keepalive, tries + 1);
  }

  /** The cloud's rows → this device. Returns the full keys that changed here. */
  async function pullKv(acc: string): Promise<string[]> {
    const heads = unwrap(await d.rows.heads(KV_COLLECTION));
    const pre = accountPrefix(acc),
      base = meta<Versions>(acc, 'base'),
      dirty = meta<Marks>(acc, 'unsynced'),
      seen = new Set<string>(),
      keys: string[] = [],
      conflicts: RemoteRow[] = [];
    for (const k of Object.keys(base)) if (kvSkip(k)) Reflect.deleteProperty(base, k); // entry tables (pulled below), progress and settings
    for (const k of Object.keys(dirty)) if (kvSkip(k)) clean(acc, k);
    // legacy: the rows of progress and settings from before the log and the registers, taken in once per version
    const took = meta<Versions>(acc, 'legacy'),
      legacy = heads.filter(r => legacyKey(r.key) && took[r.key] !== r.version);
    const want = heads
      .filter(r => !kvSkip(r.key) && base[r.key] !== r.version)
      .map(r => r.key)
      .concat(legacy.map(r => r.key));
    const got = new Map(unwrap(await d.rows.getMany(KV_COLLECTION, want)).map(r => [r.key, r] as const));
    for (const h of legacy) {
      const r = got.get(h.key);
      if (!r) continue;
      let seenAt = r.version;
      if (r.key === SETTINGS_KEY) {
        const o = parse(r.value);
        if (isObj(o) && typeof o['apiKey'] === 'string') {
          // a Gemini key an older version synced: kept on this device, taken out of the cloud's row
          const gk = host.geminiKey(acc);
          if (o['apiKey'] && !gk.get()) gk.set(o['apiKey']);
          Reflect.deleteProperty(o, 'apiKey');
          const w = await d.rows.put(KV_COLLECTION, SETTINGS_KEY, JSON.stringify(o), { expected: r.version });
          if (w.ok) seenAt = w.value.version;
          else if (w.error.code !== 'remote.conflict') throw w.error; // refused: an older app wrote it again meanwhile, the next pull looks
        }
        keys.push(...(await host.importLegacySettings(acc, JSON.stringify(isObj(o) ? o : {}), r.version)));
      } else {
        const had = read(pre + r.key);
        await host.legacyProgress(acc, r.key, r.value);
        if (read(pre + r.key) !== had) keys.push(pre + r.key);
      }
      metaSet<Versions>(acc, 'legacy', m => {
        m[r.key] = seenAt;
      });
    }
    for (const h of heads) {
      if (kvSkip(h.key)) continue; // never stored here as they are
      seen.add(h.key);
      if (base[h.key] === h.version) continue; // the cloud still has the version this copy comes from
      const r = got.get(h.key);
      if (!r) continue; // deleted between the two requests: the next pull sees it
      const local = read(pre + r.key);
      // changed here too (or a copy that never synced with this version): combine; else simply take the cloud's
      if (r.key in dirty || (base[r.key] === undefined && local !== null && local !== r.value)) {
        conflicts.push(r);
        continue;
      }
      // a Roadmap keeps the chapter plans only this copy has (an older app or the connector may write a stale copy whole)
      const m = local !== null && local !== r.value ? mergeCur(r.key, r.value, local) : null,
        v = m ?? r.value;
      if (local !== v && !put(pre + r.key, v)) continue; // storage full: try again next time
      if (local !== v) keys.push(pre + r.key);
      base[r.key] = r.version;
      if (m) markDirty(acc, r.key);
    }
    for (const k of Object.keys(base))
      if (!seen.has(k)) {
        // deleted on another device; changed here since: it is uploaded again (keeping data beats losing it)
        if (!(k in dirty) && read(pre + k) !== null) {
          kv.delete(pre + k);
          keys.push(pre + k);
        }
        Reflect.deleteProperty(base, k);
      }
    metaSave(acc, 'base', base);
    // data that never reached the cloud (made offline before this version, or the row was refused) → upload
    for (const k of host.accountKeys(acc)) if (!seen.has(k) && !(k in base) && !kvSkip(k)) markDirty(acc, k);
    for (const r of conflicts) {
      const k = await resolve(acc, r.key, r);
      if (k) keys.push(k);
    }
    keys.push(...(await pullRows(acc)));
    if (full) {
      full = false;
      d.errors.report(
        new NoemaError(
          'cloud.storage_full',
          'This device’s storage is full: some changes from your other devices could not be saved here.',
        ),
        { where: 'cloud.pull.full', severity: 'warning' },
      );
    }
    host.pulled(acc, keys);
    return keys;
  }

  async function pushKv(acc: string, keepalive: boolean): Promise<number> {
    const dirty = meta<Marks>(acc, 'unsynced');
    for (const k of Object.keys(dirty)) if (kvSkip(k)) clean(acc, k);
    const keys = Object.keys(dirty).filter(k => !kvSkip(k));
    // the page is being hidden: every request leaves at once (keepalive), a slower loop could be cut off
    if (keepalive) await Promise.all(keys.map(k => pushKey(acc, k, dirty[k], true)));
    else for (const k of keys) await pushKey(acc, k, dirty[k], false);
    return keys.length + (await pushRows(acc, keepalive));
  }

  const failure = (e: unknown): NoemaError => NoemaError.from(e, 'cloud.unknown');

  return {
    name: 'kv',
    pending: account =>
      Promise.resolve(
        ok(
          Object.keys(meta<Marks>(account, 'unsynced')).filter(k => !kvSkip(k)).length +
            Object.keys(meta<RowBox>(account, 'rowbox')).length,
        ),
      ),
    pull: (account, { reason }): AsyncResult<readonly string[]> =>
      fromPromise(
        pullKv(account).then(keys =>
          // this tab took the account over: what the other one did may be in this browser already — the open page reads all of it
          reason === 'takeover' ? [...new Set([...keys, ...host.accountKeys(account).map(k => deviceKey(account, k))])] : keys,
        ),
        failure,
      ),
    push: (account, { keepalive }) => fromPromise(pushKv(account, keepalive), failure),
    beforeLeave: () => {
      host.beforeLeave();
    },
    noteLocal(account, fullKey) {
      const k = fullKey.slice(accountPrefix(account).length);
      if (k === SETTINGS_KEY) host.settingsChanged(account);
      else if (tabled(k)) rowDiff(account, k);
      else if (!kvSkip(k)) markDirty(account, k);
    },
    queueRow,
  };
}
