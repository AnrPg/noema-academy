/**
 * The course jobs' ports over what the page has today (src/features/languages/application/course-jobs.ts): the synced
 * writer of the frame (window.Noema.kv: it marks the key for the sync), the private cloud storage and synced keys of
 * engine/cloud.js (window.NoemaCloud), the Claude key of engine/claude.js and the built library courses (the registry's
 * scripts). Each is looked up at every call: the scripts load after the core. The model calls and the connector's inbox
 * are the in-lesson Claude's ports (src/adapters/browser/lang-claude.ts); the course rules are the language runtime
 * (window.NoemaLang, read by src/composition/languages.ts pageLangCore). When those engines move into src (phase P4),
 * these adapters are replaced and the service does not change.
 */
import type { CourseCloud, CourseDevice, CourseLlm, LangCourseData } from '../../ports/lang-courses.ts';
import type { DocumentStore, KeyValueStore } from '../../ports/storage.ts';

interface CloudGlobal {
  session?(): { readonly user: { readonly id: string } } | null;
  downloadObject(path: string): Promise<{ json(): Promise<unknown> }>;
  uploadObject(path: string, blob: Blob, type: string): Promise<unknown>;
  deleteObjects(bucket: string, paths: readonly string[]): Promise<unknown>;
  push?(acc: string): Promise<unknown>;
}
interface PageGlobals {
  NoemaCloud?: CloudGlobal;
  Noema?: { kv?: { set(key: string, value: string): unknown; del(key: string): void } };
  NoemaCore?: { ai?: { claude?: { Key?: { get(acc: string): string | null | undefined } } } };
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
    async push(acc) {
      await CL().push?.(acc);
    },
  };
}

/** The Claude key on this device (NoemaCore.ai.claude, src/composition/ai.ts). */
export function pageCourseLlm(win: Window): CourseLlm {
  return { hasKey: acc => !!G(win).NoemaCore?.ai?.claude?.Key?.get(acc) };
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
