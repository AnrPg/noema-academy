/**
 * The course jobs' ports over what the page has today (src/features/languages/application/course-jobs.ts): the synced
 * writer of the frame (window.Noema.kv: it marks the key for the sync), the private cloud storage and synced keys of
 * engine/cloud.js (window.NoemaCloud), the Claude key and the JSON calls of engine/claude.js / engine/llm.js, the built
 * library courses (the registry's scripts) and the course rules of engine/langcore.js (window.NoemaLang). Each is looked
 * up at every call: the scripts load after the core, the course rules only with a course. When those engines move into
 * src (phases P1 and P4), these adapters are replaced and the service does not change.
 */
import type { CourseCloud, CourseDevice, CourseLlm, InboxRow, LangCourseData, LangJobsCore } from '../../ports/lang-courses.ts';
import type { DocumentStore, KeyValueStore } from '../../ports/storage.ts';

interface CloudGlobal {
  session?(): { readonly user: { readonly id: string } } | null;
  downloadObject(path: string): Promise<{ json(): Promise<unknown> }>;
  uploadObject(path: string, blob: Blob, type: string): Promise<unknown>;
  deleteObjects(bucket: string, paths: readonly string[]): Promise<unknown>;
  kvRows?(prefix: string): Promise<InboxRow[]>;
  kvDelete(key: string): Promise<unknown>;
  pull?(acc: string): Promise<unknown>;
  push?(acc: string): Promise<unknown>;
}
interface PageGlobals {
  NoemaCloud?: CloudGlobal;
  Noema?: { kv?: { set(key: string, value: string): unknown; del(key: string): void } };
  NoemaClaude?: { Key?: { get(acc: string): string | null | undefined } };
  NoemaLLM?: {
    json(o: Record<string, unknown>): Promise<{ data: unknown }>;
    parseJSON(text: string): unknown;
  };
  NoemaLang?: LangJobsCore;
  NOEMA_REGISTRY?: { languages?: readonly { readonly id: string; readonly path?: string }[] };
  NOEMA_LANGPACKS?: Record<string, LangCourseData>;
}
const G = (win: Window): Window & PageGlobals => win;

/** Writes that the sync sends (the frame's Noema.kv), else this device's store (a page without the frame). */
export function pageSyncedKv(win: Window, kv: KeyValueStore): { set(key: string, value: string): void; delete(key: string): void } {
  return {
    set(key, value) {
      const n = G(win).Noema?.kv;
      if (n) n.set(key, value);
      else kv.set(key, value);
    },
    delete(key) {
      const n = G(win).Noema?.kv;
      if (n) n.del(key);
      else kv.delete(key);
    },
  };
}

/** The packs collection of the app's IndexedDB (the same database the frame and the older course runtime open). */
export function docsDevice(docs: DocumentStore): CourseDevice {
  return {
    async get(key) {
      const r = await docs.get('packs', key);
      if (!r.ok) throw r.error;
      return r.value;
    },
    async put(key, value) {
      const r = await docs.put('packs', key, value);
      if (!r.ok) throw r.error;
    },
  };
}

/** The learner's private cloud storage and synced keys (engine/cloud.js). */
export function pageCourseCloud(win: Window): CourseCloud {
  const CL = (): CloudGlobal => {
    const c = G(win).NoemaCloud;
    if (!c) throw new Error('the cloud is not loaded');
    return c;
  };
  const uid = (): string | null => G(win).NoemaCloud?.session?.()?.user.id ?? null;
  return {
    signedIn: acc => {
      const u = uid();
      return !!u && acc === 'u_' + u;
    },
    async get(path) {
      const r = await CL().downloadObject(path);
      return r.json();
    },
    async put(path, value) {
      await CL().uploadObject(path, new Blob([JSON.stringify(value)], { type: 'application/json' }), 'application/json');
    },
    async remove(paths) {
      const u = uid();
      if (!u) return;
      await CL().deleteObjects(
        'noema-private',
        paths.map(p => `${u}/${p}`),
      );
    },
    rows: prefix => {
      const c = G(win).NoemaCloud;
      return c?.kvRows ? c.kvRows(prefix) : null;
    },
    async drop(key) {
      await CL().kvDelete(key);
    },
    async pull(acc) {
      await CL().pull?.(acc);
    },
    async push(acc) {
      await CL().push?.(acc);
    },
  };
}

/** The Claude key on this device and the JSON calls with a check (engine/claude.js, engine/llm.js). */
export function pageCourseLlm(win: Window): CourseLlm {
  const llm = (): NonNullable<PageGlobals['NoemaLLM']> => {
    const l = G(win).NoemaLLM;
    if (!l) throw new Error('the model calls are not loaded');
    return l;
  };
  return {
    hasKey: acc => !!G(win).NoemaClaude?.Key?.get(acc),
    async json(o) {
      const r = await llm().json({ ...o, provider: 'claude', name: 'answer', maxTokens: 32000, repairs: 2 });
      return r.data;
    },
    parseJSON: text => llm().parseJSON(text),
  };
}

/** The course rules of engine/langcore.js (loaded with the course runtime). */
export function pageLangCore(win: Window): LangJobsCore {
  const N = G(win).NoemaLang;
  if (!N) throw new Error('the language course runtime is not loaded (engine/langcore.js)');
  return N;
}

/** The built library courses: the registry's course scripts, each loaded once (a course that fails to load is left out). */
export function pageLibrary(win: Window): () => Promise<readonly LangCourseData[]> {
  const doc = win.document;
  const load = (src: string): Promise<void> =>
    new Promise(res => {
      const s = doc.createElement('script');
      s.src = src;
      s.onload = () => {
        res();
      };
      s.onerror = () => {
        res(); // a course whose file is missing is left out of the peers (its check runs without it)
      };
      doc.head.append(s);
    });
  return async () => {
    const out: LangCourseData[] = [];
    for (const m of G(win).NOEMA_REGISTRY?.languages ?? []) {
      if (!G(win).NOEMA_LANGPACKS?.[m.id] && m.path) await load(m.path);
      const d = G(win).NOEMA_LANGPACKS?.[m.id];
      if (d) out.push(d);
    }
    return out;
  };
}
