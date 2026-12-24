/**
 * The world of the Roadmaps' services (src/ports/roadmap-world.ts) over the older scripts' globals and the bridge's other
 * features: engine/cloud.js (NoemaCloud), engine/srcfiles.js (NoemaSrcFiles), the library's `Noema`, engine/llm.js
 * (NoemaLLM), NoemaCore.viewer / content / engines / bridges / learning / errors, and the page. Every global is read at the
 * call (the scripts load after the core, and the connector runs them in a scope of its own: `root` is window there, the
 * connector's scope or a test's window). A part that is not in this runtime is null (cloud, files, viewer, content,
 * bridges) or fails when it is used (library, learning, page: only the app's screens reach them).
 */
import { NoemaError } from '../../kernel/errors.ts';
import type {
  CloudKvRow,
  CloudUser,
  CurApi,
  FileExtract,
  JsonObject,
  LlmJsonRequest,
  RoadmapBridges,
  RoadmapCloud,
  RoadmapContent,
  RoadmapLearning,
  RoadmapLibrary,
  RoadmapLlm,
  RoadmapPage,
  RoadmapSourceFiles,
  RoadmapViewer,
  RoadmapWorld,
  ShareFile,
  SourceFileMeta,
  StoredFile,
  ZipEntry,
  ZipWriter,
} from '../../ports/roadmap-world.ts';

/* ---------- what the adapter uses of each global ---------- */
interface CloudGlobal {
  session?(): { user?: CloudUser } | null;
  api: CurApi;
  kvRows(prefix: string): Promise<CloudKvRow[]>;
  kvDelete(key: string): Promise<unknown>;
  pull(account: string): Promise<unknown>;
  push(account: string): Promise<unknown>;
  putFile(bucket: string, path: string, blob: Blob, type: string): Promise<{ chunks?: number }>;
  getFile(bucket: string, path: string, chunks: number, o: { type?: string }): Promise<Blob>;
  partPaths(path: string, chunks: number): string[];
  deleteObjects(bucket: string, paths: readonly string[]): Promise<unknown>;
  uploadShareFiles(
    bucket: string,
    pathOf: (f: { safe: string; ext: string }) => string,
    files: readonly ShareFile[],
  ): Promise<{ map: JsonObject; paths: string[] }>;
}
interface SrcFilesGlobal {
  get(account: string, store: string, src: string): Promise<StoredFile | null>;
  put(account: string, store: string, src: string, file: Blob, o: { name?: string }): Promise<unknown>;
  index(account: string, store: string): Record<string, SourceFileMeta> | null | undefined;
  link(account: string, store: string, src: string, ref: { subj: string; src: string }, meta: JsonObject): unknown;
  shareable?(src: string): boolean | undefined;
  activityFilesForSharing?(account: string, pack: JsonObject): Promise<{ files: ShareFile[] }>;
  attachShared(account: string, pack: JsonObject, bucket: string): Promise<unknown>;
  isZip(file: Blob): Promise<boolean>;
  readBundle(file: Blob): Promise<{ pack: unknown }>;
  bundleFiles(bundle: { pack: unknown }, pack: unknown): Promise<Record<string, Blob>>;
}
interface LibraryGlobal {
  getPackById(account: string, id: string): Promise<JsonObject | null>;
  inlineTranslations(account: string, pack: JsonObject): Promise<JsonObject>;
  importPack(account: string, pack: JsonObject, o: JsonObject): Promise<unknown>;
  subjectsFor(account: string): Promise<JsonObject[]>;
  deleteSubject(subject: JsonObject): Promise<unknown>;
  getAccount?(account: string): { name?: string } | null | undefined;
  toast?(text: string, ms?: number): void;
  notice?(text: string, ms?: number): void;
}
interface LlmGlobal {
  check(schema: unknown, data: unknown): string[];
  parseJSON(text: string): unknown;
  pick(account: string, provider: string): unknown;
  json<T>(o: LlmJsonRequest<T>): Promise<{ data: T }>;
  replyLang?(): { code: string; name: string; address?: string } | null;
}
interface JsZipFile {
  name: string;
  dir: boolean;
  async(kind: 'blob'): Promise<Blob>;
}
interface JsZip {
  files: Record<string, JsZipFile>;
  file(name: string, data: Blob | string): unknown;
  generateAsync(o: { type: 'blob' }): Promise<Blob>;
}
interface ViewerGlobal {
  kindOf(name: string, type: string): string;
  extract(file: Blob, name: string, o: { maxPages: number }): Promise<FileExtract>;
  loadZip(bytes: ArrayBuffer): Promise<JsZip>;
  jszip(): Promise<unknown>;
}
interface CoreGlobal {
  viewer?: ViewerGlobal;
  content?: {
    checkPack(pack: unknown): { errors: string[] };
    enginesNamed?(pack: unknown): unknown;
    requiredLocales(
      language: string,
      scope: unknown,
    ): { translations: string[]; bridges: string[]; bridgePairs: { source: string; native: string }[] };
  };
  engines?: { load?(names: unknown): Promise<unknown> };
  bridges?: Partial<RoadmapBridges>;
  learning?: RoadmapLearning;
  errors?: { report?(e: unknown, o?: JsonObject): void };
}
type Root = Record<string, unknown>;

const missing = (what: string): NoemaError => new NoemaError('dependency.unavailable', `${what} is not in this runtime`);

/** A file with a name (and the path it had in a dropped folder or a zip). */
function namedFile(blob: Blob, name: string, type: string, hint?: string): Blob & { name: string } {
  const f = new File([blob], name, { type });
  if (hint !== undefined) Object.assign(f, { hint });
  return f;
}

export function legacyWorld(root: () => Root): RoadmapWorld {
  const g = (name: string): unknown => root()[name];
  const core = (): CoreGlobal => (g('NoemaCore') as CoreGlobal | undefined) ?? {};

  function cloud(): RoadmapCloud | null {
    const CL = g('NoemaCloud') as CloudGlobal | undefined;
    if (!CL) return null;
    return {
      user: () => CL.session?.()?.user ?? null,
      api: (p, o) => CL.api(p, o),
      kvRows: p => CL.kvRows(p),
      kvDelete: k => CL.kvDelete(k),
      pull: a => CL.pull(a),
      push: a => CL.push(a),
      putFile: (b, p, blob, type) => CL.putFile(b, p, blob, type),
      getFile: (b, p, n, o) => CL.getFile(b, p, n, o),
      partPaths: (p, n) => CL.partPaths(p, n),
      deleteObjects: (b, ps) => CL.deleteObjects(b, ps),
      uploadShareFiles: (b, pathOf, files) => CL.uploadShareFiles(b, pathOf, files),
    };
  }
  function sourceFiles(): RoadmapSourceFiles | null {
    const SF = g('NoemaSrcFiles') as SrcFilesGlobal | undefined;
    if (!SF) return null;
    return {
      get: (a, s, src) => SF.get(a, s, src),
      put: (a, s, src, f, o) => SF.put(a, s, src, f, o),
      index: (a, s) => SF.index(a, s) ?? {},
      link: (a, s, src, ref, meta) => SF.link(a, s, src, ref, meta),
      shareable: src => SF.shareable?.(src),
      activityFilesForSharing: async (a, p) => (SF.activityFilesForSharing ? SF.activityFilesForSharing(a, p) : { files: [] }),
      attachShared: (a, p, b) => SF.attachShared(a, p, b),
      isZip: f => SF.isZip(f),
      async readPackage(f) {
        const b = await SF.readBundle(f);
        return { pack: b.pack, files: await SF.bundleFiles(b, b.pack) };
      },
    };
  }
  function library(): RoadmapLibrary {
    const N = (): LibraryGlobal => {
      const n = g('Noema') as LibraryGlobal | undefined;
      if (!n) throw missing('the library (Noema)');
      return n;
    };
    const toast = (m: string, ms?: number): void => {
      (g('Noema') as LibraryGlobal | undefined)?.toast?.(m, ms);
    };
    return {
      getPackById: (a, id) => N().getPackById(a, id),
      inlineTranslations: (a, p) => N().inlineTranslations(a, p),
      importPack: (a, p, o) => N().importPack(a, p, o),
      subjects: a => N().subjectsFor(a),
      deleteSubject: s => N().deleteSubject(s),
      accountName: a => (g('Noema') as LibraryGlobal | undefined)?.getAccount?.(a)?.name ?? '',
      toast,
      notice(m, ms) {
        const n = g('Noema') as LibraryGlobal | undefined;
        if (n?.notice) n.notice(m, ms);
        else toast(m, ms);
      },
    };
  }
  function llm(): RoadmapLlm {
    const L = (): LlmGlobal => {
      const l = g('NoemaLLM') as LlmGlobal | undefined;
      if (!l) throw missing('the AI helpers (NoemaLLM)');
      return l;
    };
    return {
      check: (s, d) => L().check(s, d),
      parseJSON: t => L().parseJSON(t),
      pick: (a, p) => L().pick(a, p),
      json: o => L().json(o),
      replyLang: () => (g('NoemaLLM') as LlmGlobal | undefined)?.replyLang?.() ?? null,
    };
  }
  function viewer(): RoadmapViewer | null {
    const V = core().viewer;
    if (!V) return null;
    return {
      kindOf: (n, t) => V.kindOf(n, t),
      extract: (f, n, o) => V.extract(f, n, o),
      async readZip(bytes) {
        const z = await V.loadZip(bytes);
        return Object.values(z.files).map((e): ZipEntry => ({ name: e.name, dir: e.dir, blob: () => e.async('blob') }));
      },
      async newZip() {
        if (!g('JSZip')) await V.jszip();
        const Z = g('JSZip') as (new () => JsZip) | undefined;
        if (!Z) return null;
        const z = new Z();
        const w: ZipWriter = {
          file(name, data) {
            z.file(name, data);
          },
          generate: () => z.generateAsync({ type: 'blob' }),
        };
        return w;
      },
    };
  }
  function content(): RoadmapContent | null {
    const K = core().content;
    if (!K) return null;
    return {
      async checkPack(pack) {
        const E = core().engines;
        if (E?.load && K.enginesNamed) await E.load(K.enginesNamed(pack)); // the engines its activities name check their models
        return K.checkPack(pack);
      },
      requiredLocales(language, scope) {
        try {
          return K.requiredLocales(language, scope);
        } catch (e) {
          warn('roadmaps.requiredLocales', e); // a scope the rules refuse: the default languages
          return null;
        }
      },
    };
  }
  function bridges(): RoadmapBridges | null {
    const B = core().bridges;
    // the app's 文A service (src/composition/bridges.ts); the connector's NoemaCore.bridges is the lookup alone
    if (!B?.load || !B.available || !B.attach) return null;
    const { available, load, attach } = B;
    return { available: (...a) => available(...a), load: (...a) => load(...a), attach: (...a) => attach(...a) };
  }
  function learning(): RoadmapLearning {
    const L = core().learning;
    if (!L) throw missing('the learning log (NoemaCore.learning)');
    return L;
  }
  function page(): RoadmapPage {
    const doc = (): Document | undefined => g('document') as Document | undefined;
    const win = (): Window | undefined => (g('window') as Window | undefined) ?? (root() as unknown as Window);
    return {
      build() {
        const b = g('NOEMA_BUILD') as { commit?: string } | undefined,
          cfg = g('NOEMA_CONFIG') as { siteUrl?: string } | undefined;
        const loc = g('location') as Location | undefined;
        return {
          commit: b?.commit ?? null,
          http: /^https?:/.test(loc?.protocol ?? ''),
          siteUrl: cfg?.siteUrl ?? '',
        };
      },
      async fetchJson(url) {
        const r = await fetch(url, { cache: 'no-store' });
        return r.ok ? ((await r.json()) as unknown) : null;
      },
      async fetchBlob(url) {
        const r = await fetch(url);
        return r.ok ? r.blob() : null;
      },
      visible: () => doc()?.visibilityState === 'visible',
      onVisible(f) {
        const d = doc(),
          h = (): void => {
            if (d?.visibilityState === 'visible') f();
          };
        d?.addEventListener('visibilitychange', h);
        return () => {
          d?.removeEventListener('visibilitychange', h);
        };
      },
      onFocus(f) {
        const w = win(),
          h = (): void => {
            f();
          };
        w?.addEventListener('focus', h);
        return () => {
          w?.removeEventListener('focus', h);
        };
      },
      reload() {
        (g('location') as Location | undefined)?.reload();
      },
      download(blob, name) {
        const d = doc();
        if (!d) throw missing('the page');
        const a = d.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        d.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => {
          URL.revokeObjectURL(a.href);
        }, 15000);
      },
      file: namedFile,
    };
  }
  function warn(where: string, e: unknown): void {
    const R = core().errors;
    if (R?.report) R.report(e, { where });
    else console.warn(`[${where}]`, e);
  }
  return { cloud, sourceFiles, library, llm, viewer, content, bridges, learning, page, warn };
}
