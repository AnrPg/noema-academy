/**
 * The code workshop's projects in the account's store (Noema.kv, so the backups and the sync carry them): one key per project,
 * noema1:<account>:a:workshop.p.<id> (its files, without the history), and one per project's history, workshop.s.<id> (its
 * snapshots and the activity's files as last handed over), written only when a Run keeps a snapshot. There is no synced list of
 * the projects: the list is the project keys that exist, so projects made on two devices both stay once the sync has brought
 * them (a list in one key would be merged field by field, and the newer device's list would drop the other's). The open project
 * is this device's own (meta:workshop.current, never synced). What storage gives back is checked (parseProject, parseHistory)
 * before the page uses it, and kept parsed while the stored text stays the same.
 */
import { NO_HISTORY, parseHistory, parseProject, type Project, type ProjectHistory } from '../features/workshop/domain/projects.ts';
import type { SaveResult, WorkshopStore } from './workshop-screen.ts';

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

  // an older version kept a synced index { ids, current }: its open project becomes this device's, and the index goes
  const OLD = kv.accountKey('workshop');
  const old = json(kv.get(OLD));
  if (old !== null) {
    const cur = (old as { current?: unknown }).current;
    if (typeof cur === 'string' && !kv.local('workshop.current')) kv.local('workshop.current', cur);
    kv.del(OLD);
  }

  const get = (id: string): Project | null => {
    const raw = kv.get(KEY(id));
    if (raw == null) {
      parsed.delete(id);
      return null;
    }
    const had = parsed.get(id);
    if (had?.raw === raw) return had.p;
    const p = parseProject(json(raw));
    parsed.set(id, { raw, p });
    return p;
  };
  const hist = new Map<string, { raw: string; h: ProjectHistory }>();
  const history = (id: string): ProjectHistory => {
    // a project saved by an older version held its snapshots itself
    const raw = kv.get(HKEY(id)) ?? kv.get(KEY(id));
    if (raw == null) return NO_HISTORY;
    const had = hist.get(id);
    if (had?.raw === raw) return had.h;
    const h = parseHistory(json(raw));
    hist.set(id, { raw, h });
    return h;
  };
  const putHistory = (id: string, h: ProjectHistory): SaveResult => {
    if (!h.snapshots.length && !h.activity) {
      kv.del(HKEY(id));
      return 'ok';
    }
    return result(HKEY(id), kv.set(HKEY(id), JSON.stringify({ v: 1, ...h })));
  };
  return {
    list: () =>
      projectIds(kv)
        .map(get)
        .filter((p): p is Project => p !== null),
    get,
    put(p) {
      const raw = kv.get(KEY(p.id));
      // an older project held its snapshots itself: they move to the history key before the project is written without them
      if (raw?.includes('"snapshots"') && kv.get(HKEY(p.id)) == null) {
        const h = history(p.id);
        if (h.snapshots.length) putHistory(p.id, h);
      }
      return result(KEY(p.id), kv.set(KEY(p.id), JSON.stringify(p)));
    },
    history: id => (kv.get(KEY(id)) == null ? NO_HISTORY : history(id)),
    putHistory,
    remove(id) {
      kv.del(KEY(id));
      kv.del(HKEY(id));
      parsed.delete(id);
      hist.delete(id);
      if (kv.local('workshop.current') === id) kv.local('workshop.current', null);
    },
    current: () => kv.local('workshop.current'),
    setCurrent(id) {
      if (kv.local('workshop.current') !== id) kv.local('workshop.current', id);
    },
    count: () => projectIds(kv).length,
    newId: () => 'w' + now().toString(36) + Math.random().toString(36).slice(2, 6),
  };
}
