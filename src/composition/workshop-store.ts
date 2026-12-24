/**
 * The code workshop's projects in the account's store (Noema.kv, so the backups and the sync carry them): the index
 * noema1:<account>:a:workshop ({ v: 1, ids, current }) and one key per project, workshop.p.<id>. What storage gives back is
 * checked (parseProject) before the page uses it. src/composition/shell/workshop-page.ts reads only the index (the tab's count).
 */
import { parseProject, type Project } from '../features/workshop/domain/projects.ts';
import type { WorkshopStore } from './workshop-screen.ts';

/** the account's store as the workshop uses it (AccountKv: every write is timed for the sync) */
export interface WorkshopKv {
  get(key: string): string | null;
  set(key: string, value: unknown): boolean;
  del(key: string): void;
  accountKey(name: string): string;
}
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);

/** the projects of the open account in its store */
export function workshopStore(app: { readonly kv: WorkshopKv }, now: () => number = Date.now): WorkshopStore {
  const IDX = (): string => app.kv.accountKey('workshop');
  const KEY = (id: string): string => app.kv.accountKey('workshop.p.' + id);
  interface Index {
    ids: string[];
    current: string | null;
  }
  const index = (): Index => {
    try {
      const v = JSON.parse(app.kv.get(IDX()) ?? 'null') as unknown;
      if (isObj(v) && Array.isArray(v.ids))
        return { ids: v.ids.filter((x): x is string => typeof x === 'string'), current: typeof v.current === 'string' ? v.current : null };
    } catch {
      return { ids: [], current: null }; // not JSON: an empty workshop
    }
    return { ids: [], current: null };
  };
  const putIndex = (i: Index): boolean => app.kv.set(IDX(), JSON.stringify({ v: 1, ...i }));
  const get = (id: string): Project | null => {
    try {
      return parseProject(JSON.parse(app.kv.get(KEY(id)) ?? 'null'));
    } catch {
      return null;
    }
  };
  return {
    list: () =>
      index()
        .ids.map(get)
        .filter((p): p is Project => p !== null),
    get,
    put(p) {
      if (!app.kv.set(KEY(p.id), JSON.stringify(p))) return false;
      const i = index();
      if (!i.ids.includes(p.id)) return putIndex({ ...i, ids: [...i.ids, p.id] });
      return true;
    },
    remove(id) {
      app.kv.del(KEY(id));
      const i = index();
      putIndex({ ids: i.ids.filter(x => x !== id), current: i.current === id ? null : i.current });
    },
    current: () => index().current,
    setCurrent(id) {
      const i = index();
      if (i.current !== id) putIndex({ ...i, current: id });
    },
    newId: () => 'w' + now().toString(36) + Math.random().toString(36).slice(2, 6),
  };
}
