/**
 * The world of the Roadmaps' services (src/ports/roadmap-world.ts) over the older scripts' globals and the bridge's other
 * features: engine/cloud.js (NoemaCloud), engine/srcfiles.js (NoemaCore.sourceFiles), the library's `Noema`, engine/llm.js
 * (NoemaCore.ai.llm), NoemaCore.viewer / content / engines / bridges / learning / errors, and the page. Every global is read at the
 * call (the scripts load after the core, and the connector runs them in a scope of its own: `root` is window there, the
 * connector's scope or a test's window). A part that is not in this runtime is null (cloud, files, viewer, content,
 * bridges) or fails when it is used (library, learning, page: only the app's screens reach them).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { fromThrowable, type AsyncResult, type Result } from '../../kernel/result.ts';
import type {
  CloudKvRow,
  CloudUser,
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
  api(path: string, o?: JsonObject): Promise<unknown>;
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
  bridges?: {
    available?: RoadmapBridges['available'];
    load?: (account: string, pack: string, native: string, source: string | null, own: string) => Promise<unknown>;
    attach?: (account: string, bridge: unknown) => Promise<unknown>;
  };
  learning?: {
    progressOf(account: string, subject: string): JsonObject | null;
    adoptProgress(account: string, subject: string, state: JsonObject): Promise<unknown>;
  };
  errors?: { report?(e: unknown, o?: JsonObject): void };
}
type Root = Record<string, unknown>;

const missing = (what: string): NoemaError => new NoemaError('dependency.unavailable', `${what} is not in this runtime`);

/** The older scripts throw: here, at the adapter's edge, what they throw becomes the Result's NoemaError (ADR 004). */
const attempt = async <T>(f: () => T | PromiseLike<T>): AsyncResult<T> => {
  try {
    return { ok: true, value: await f() };
  } catch (e) {
    return { ok: false, error: NoemaError.from(e) };
  }
};
const now = <T>(f: () => T): Result<T> => fromThrowable(f, e => NoemaError.from(e));
const done = (): void => undefined;

/** A file with a name (and the path it had in a dropped folder or a zip). */
function namedFile(blob: Blob, name: string, type: string, hint?: string): Blob & { name: string } {
  const f = new File([blob], name, { type });
  if (hint !== undefined) Object.assign(f, { hint });
  return f;
}

export function legacyWorld(root: () => Root): RoadmapWorld {
  const g = (name: string): unknown => root()[name];
  const core = (): CoreGlobal => (g('NoemaCore') as CoreGlobal | undefined) ?? {};
  /** NoemaCore's older surfaces: the cloud, the subject's files and the AI (src/composition/page-core.ts) */
  const fromCore = (name: 'cloud' | 'sourceFiles'): unknown => (core() as Record<string, unknown>)[name];
  const llmOf = (): unknown => ((core() as { ai?: { llm?: unknown } }).ai ?? {}).llm;

  function cloud(): RoadmapCloud | null {
    const CL = fromCore('cloud') as CloudGlobal | undefined;
    if (!CL) return null;
    return {
      user: () => CL.session?.()?.user ?? null,
      api: (p, o) => attempt(() => CL.api(p, o ? { ...o } : undefined)),
      kvRows: p => attempt(() => CL.kvRows(p)),
      kvDelete: k => attempt(() => CL.kvDelete(k).then(done)),
      pull: a => attempt(() => CL.pull(a).then(done)),
      push: a => attempt(() => CL.push(a).then(done)),
      putFile: (b, p, blob, type) => attempt(() => CL.putFile(b, p, blob, type)),
      getFile: (b, p, n, o) => attempt(() => CL.getFile(b, p, n, o)),
      partPaths: (p, n) => CL.partPaths(p, n),
      deleteObjects: (b, ps) => attempt(() => CL.deleteObjects(b, ps).then(done)),
      uploadShareFiles: (b, pathOf, files) => attempt(() => CL.uploadShareFiles(b, pathOf, files)),
    };
  }
  function sourceFiles(): RoadmapSourceFiles | null {
    const SF = fromCore('sourceFiles') as SrcFilesGlobal | undefined;
    if (!SF) return null;
    return {
      get: (a, s, src) => attempt(() => SF.get(a, s, src)),
      put: (a, s, src, f, o) => attempt(() => SF.put(a, s, src, f, o).then(done)),
      index: (a, s) => SF.index(a, s) ?? {},
      link: (a, s, src, ref, meta) =>
        now(() => {
          SF.link(a, s, src, ref, meta);
        }),
      shareable: src => SF.shareable?.(src),
      activityFilesForSharing: (a, p) => attempt(() => (SF.activityFilesForSharing ? SF.activityFilesForSharing(a, p) : { files: [] })),
      attachShared: (a, p, b) => attempt(() => SF.attachShared(a, p, b)),
      isZip: f => attempt(() => SF.isZip(f)),
      readPackage: f =>
        attempt(async () => {
          const b = await SF.readBundle(f);
          return { pack: b.pack, files: await SF.bundleFiles(b, b.pack) };
        }),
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
      getPackById: (a, id) => attempt(() => N().getPackById(a, id)),
      inlineTranslations: (a, p) => attempt(() => N().inlineTranslations(a, p)),
      importPack: (a, p, o) => attempt(() => N().importPack(a, p, o)),
      subjects: a => attempt(() => N().subjectsFor(a)),
      deleteSubject: s => attempt(() => N().deleteSubject(s).then(done)),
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
      const l = llmOf() as LlmGlobal | undefined;
      if (!l) throw missing('the AI helpers (NoemaCore.ai.llm)');
      return l;
    };
    return {
      check: (s, d) => now(() => L().check(s, d)),
      parseJSON: t => now(() => L().parseJSON(t)),
      pick: (a, p) => (llmOf() as LlmGlobal | undefined)?.pick(a, p) ?? null,
      json: o => attempt(() => L().json(o)),
      replyLang: () => (llmOf() as LlmGlobal | undefined)?.replyLang?.() ?? null,
    };
  }
  function viewer(): RoadmapViewer | null {
    const V = core().viewer;
    if (!V) return null;
    return {
      kindOf: (n, t) => V.kindOf(n, t),
      extract: (f, n, o) => attempt(() => V.extract(f, n, o)),
      readZip: bytes =>
        attempt(async () => {
          const z = await V.loadZip(bytes);
          return Object.values(z.files).map((e): ZipEntry => ({ name: e.name, dir: e.dir, blob: () => attempt(() => e.async('blob')) }));
        }),
      newZip: () =>
        attempt(async () => {
          if (!g('JSZip')) await V.jszip();
          const Z = g('JSZip') as (new () => JsZip) | undefined;
          if (!Z) return null;
          const z = new Z();
          const w: ZipWriter = {
            file(name, data) {
              z.file(name, data);
            },
            generate: () => attempt(() => z.generateAsync({ type: 'blob' })),
          };
          return w;
        }),
    };
  }
  function content(): RoadmapContent | null {
    const K = core().content;
    if (!K) return null;
    return {
      checkPack: pack =>
        attempt(async () => {
          const E = core().engines;
          if (E?.load && K.enginesNamed) await E.load(K.enginesNamed(pack)); // the engines its activities name check their models
          return K.checkPack(pack);
        }),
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
    return {
      available: (...a) => available(...a),
      load: (...a) => attempt(() => load(...a)),
      attach: (...a) => attempt(() => attach(...a).then(done)),
    };
  }
  function learning(): RoadmapLearning {
    const L = core().learning;
    if (!L) throw missing('the learning log (NoemaCore.learning)');
    return {
      progressOf: (a, s) => L.progressOf(a, s),
      adoptProgress: (a, s, st) => attempt(() => L.adoptProgress(a, s, st).then(done)),
    };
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
      fetchJson: url =>
        attempt(async () => {
          const r = await fetch(url, { cache: 'no-store' });
          return r.ok ? ((await r.json()) as unknown) : null;
        }),
      fetchBlob: url =>
        attempt(async () => {
          const r = await fetch(url);
          return r.ok ? r.blob() : null;
        }),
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
      download: (blob, name) =>
        now(() => {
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
        }),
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
