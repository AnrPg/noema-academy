/**
 * The code workshop's projects in the account's store (Noema.kv, so the backups and the sync carry them): one key per project,
 * noema1:<account>:a:workshop.p.<id> (its files, without the history), and one per project's history, workshop.s.<id> (its
 * snapshots and the activity's files as last handed over), written only when a Run keeps a snapshot. There is no synced list of
 * the projects: the list is the project keys that exist, so projects made on two devices both stay once the sync has brought
 * them (a list in one key would be merged field by field, and the newer device's list would drop the other's). The open project
 * is this device's own (meta:workshop.current, never synced). What storage gives back is checked (parseProject, parseHistory)
 * before the page uses it, and kept parsed while the stored text stays the same.
 *
 * The piece keeps one store for the whole page load (workshop-piece.ts), so what it holds in memory outlives a visit of the page:
 *   · a project the store refused to write (the account is paused, or the device is full) is kept here as it was given, per
 *     account, and get() hands that copy back; retry() writes them, and nothing drops them but a write that worked, forget() or
 *     remove() (review X1);
 *   · a history is written within HISTORY_CHARS_MAX, and all the account's histories within HISTORY_TOTAL_MAX (review W3);
 *   · a history is written only while its project's key exists, so a project deleted elsewhere leaves no history behind (X2).
 */
import {
  HISTORY_CHARS_MAX,
  HISTORY_TOTAL_MAX,
  NO_HISTORY,
  fitHistory,
  parseHistory,
  parseProject,
  type Project,
  type ProjectHistory,
} from '../features/workshop/domain/projects.ts';
import type { HistoryResult, SaveResult, WorkshopStore } from './workshop-screen.ts';

/** the account's store as the workshop uses it (AccountKv: every write is timed for the sync), and this device's own keys */
export interface WorkshopKv {
  get(key: string): string | null;
  set(key: string, value: unknown): boolean;
  del(key: string): void;
  accountKey(name: string): string;
  /** the keys that begin with the prefix (the device's store) */
  keys(prefix: string): string[];
  /** a value of this device only for the open account (not synced, not in the backups); null removes it */
  local(name: string, value?: string | null): string | null;
  /** a write was refused because the account is paused (in use on another device, or just restored), not for lack of space */
  paused?(key: string): boolean;
  /** f hears the device keys that changed elsewhere: a pull of the sync (noema:remote) or another tab; returns the way to stop */
  watch?(f: (keys: readonly string[]) => void): () => void;
}

const PRE = 'workshop.p.';
const HIS = 'workshop.s.';
const ID = /^[\w-]{1,40}$/;

/** the ids of the account's projects: the project keys that exist (the Workshop tab counts them) */
export function projectIds(kv: Pick<WorkshopKv, 'keys' | 'accountKey'>): string[] {
  const pre = kv.accountKey(PRE);
  return kv
    .keys(pre)
    .map(k => k.slice(pre.length))
    .filter(id => ID.test(id));
}

/** the projects of the open account in its store */
export function workshopStore(app: { readonly kv: WorkshopKv }, now: () => number = Date.now): WorkshopStore {
  const { kv } = app;
  const KEY = (id: string): string => kv.accountKey(PRE + id);
  const HKEY = (id: string): string => kv.accountKey(HIS + id);
  const parsed = new Map<string, { raw: string; p: Project | null }>();
  const json = (raw: string | null): unknown => {
    try {
      return JSON.parse(raw ?? 'null');
    } catch {
      return null; // not JSON: nothing
    }
  };
  const result = (key: string, done: boolean): SaveResult => (done ? 'ok' : kv.paused?.(key) ? 'paused' : 'full');
  /** the projects the store refused, by their full key (so another account's never mix in) */
  const unsaved = new Map<string, Project>();

  // an older version kept a synced index { ids, current }: its open project becomes this device's, and the index goes (once an
  // account for this page load: the store outlives an account switch)
  const migrated = new Set<string>();
  const migrate = (): void => {
    const OLD = kv.accountKey('workshop');
    if (migrated.has(OLD)) return;
    migrated.add(OLD);
    const old = json(kv.get(OLD));
    if (old === null) return;
    const cur = (old as { current?: unknown }).current;
    if (typeof cur === 'string' && !kv.local('workshop.current')) kv.local('workshop.current', cur);
    kv.del(OLD);
  };
  migrate();

  const stored = (id: string): Project | null => {
    const key = KEY(id);
    const raw = kv.get(key);
    if (raw == null) {
      parsed.delete(key);
      return null;
    }
    const had = parsed.get(key);
    if (had?.raw === raw) return had.p;
    const p = parseProject(json(raw));
    parsed.set(key, { raw, p });
    return p;
  };
  const get = (id: string): Project | null => unsaved.get(KEY(id)) ?? stored(id);
  const has = (id: string): boolean => kv.get(KEY(id)) != null;
  const hist = new Map<string, { raw: string; h: ProjectHistory }>();
  const history = (id: string): ProjectHistory => {
    // a project saved by an older version held its snapshots itself
    const key = HKEY(id);
    const raw = kv.get(key) ?? kv.get(KEY(id));
    if (raw == null) return NO_HISTORY;
    const had = hist.get(key);
    if (had?.raw === raw) return had.h;
    const h = parseHistory(json(raw));
    hist.set(key, { raw, h });
    return h;
  };
  /** the characters the other projects' histories hold */
  const others = (id: string): number => {
    const mine = HKEY(id);
    return kv.keys(kv.accountKey(HIS)).reduce((n, k) => (k === mine ? n : n + (kv.get(k)?.length ?? 0)), 0);
  };
  const putHistory = (id: string, h: ProjectHistory): HistoryResult => {
    const key = HKEY(id);
    if (!has(id)) return 'ok'; // deleted (here or elsewhere): no history without its project
    if (!h.snapshots.length && !h.activity) {
      kv.del(key);
      hist.delete(key);
      return 'ok';
    }
    const room = Math.min(HISTORY_CHARS_MAX, HISTORY_TOTAL_MAX - others(id));
    const fit = fitHistory(h, room);
    const trimmed = room < HISTORY_CHARS_MAX && fit.dropped > fitHistory(h, HISTORY_CHARS_MAX).dropped;
    const raw = JSON.stringify({ v: 1, ...fit.history });
    const r = result(key, kv.set(key, raw));
    if (r !== 'ok') return r;
    hist.set(key, { raw, h: fit.history });
    return trimmed ? 'trimmed' : 'ok';
  };
  const put = (p: Project, o?: { keep?: boolean }): SaveResult => {
    const key = KEY(p.id);
    const raw = kv.get(key);
    // an older project held its snapshots itself: they move to the history key first, and the project is written without them
    // only once they are there (review X11: a refused move keeps the old copy whole, and the next save tries again)
    if (raw?.includes('"snapshots"') && kv.get(HKEY(p.id)) == null) {
      const h = history(p.id);
      const moved = h.snapshots.length ? putHistory(p.id, h) : 'ok';
      if (moved !== 'ok' && moved !== 'trimmed') {
        if (o?.keep !== false) unsaved.set(key, p);
        return moved;
      }
    }
    const text = JSON.stringify(p);
    const r = result(key, kv.set(key, text));
    if (r === 'ok') {
      unsaved.delete(key);
      parsed.set(key, { raw: text, p });
    } else if (o?.keep !== false) unsaved.set(key, p);
    return r;
  };
  /** the ids of this account's projects with a copy the store refused */
  const unsavedIds = (): string[] => {
    const pre = kv.accountKey(PRE);
    return [...unsaved.keys()].filter(k => k.startsWith(pre)).map(k => k.slice(pre.length));
  };
  return {
    list: () => {
      migrate();
      return projectIds(kv)
        .map(get)
        .filter((p): p is Project => p !== null);
    },
    get,
    stored,
    has,
    put,
    unsaved: unsavedIds,
    forget(id) {
      unsaved.delete(KEY(id));
    },
    retry() {
      let worst: SaveResult = 'ok';
      for (const id of unsavedIds()) {
        const p = unsaved.get(KEY(id));
        if (!p || !has(id)) continue; // deleted elsewhere meanwhile: the page offers a copy, never writes it back by itself
        const r = put(p);
        if (r !== 'ok' && worst === 'ok') worst = r;
      }
      return worst;
    },
    history: id => (has(id) ? history(id) : NO_HISTORY),
    putHistory,
    remove(id) {
      kv.del(KEY(id));
      kv.del(HKEY(id));
      parsed.delete(KEY(id));
      hist.delete(HKEY(id));
      unsaved.delete(KEY(id));
      if (kv.local('workshop.current') === id) kv.local('workshop.current', null);
    },
    current: () => {
      migrate();
      return kv.local('workshop.current');
    },
    setCurrent(id) {
      if (kv.local('workshop.current') !== id) kv.local('workshop.current', id);
    },
    count: () => projectIds(kv).length,
    newId: () => 'w' + now().toString(36) + Math.random().toString(36).slice(2, 6),
    watch(f) {
      if (!kv.watch) return () => undefined;
      return kv.watch(keys => {
        const pre = kv.accountKey(PRE),
          hpre = kv.accountKey(HIS);
        const ids = new Set<string>();
        for (const k of keys) {
          const id = k.startsWith(pre) ? k.slice(pre.length) : k.startsWith(hpre) ? k.slice(hpre.length) : '';
          if (ID.test(id)) ids.add(id);
        }
        if (ids.size) f([...ids]);
      });
    },
  };
}
