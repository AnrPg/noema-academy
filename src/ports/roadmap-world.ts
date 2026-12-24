/**
 * The world of the Roadmaps' services (src/features/roadmaps/application: jobs, sharing, import, From your sources): what
 * they need of the parts of the app that are still older scripts (engine/cloud.js, llm.js, srcfiles.js, the library's
 * `Noema`, the page) and of the bridge's other features (NoemaCore.viewer, content, bridges, learning). Each is a narrow
 * interface of only what the services call; src/adapters/roadmaps-legacy/world.ts implements them over the globals, read at
 * call time, and a later phase swaps that adapter for typed ones without touching the services.
 *
 * Values are plain JSON (a pack, a Roadmap record) as the older code passes them: `Json` objects the services read by key.
 */

export type JsonObject = Record<string, unknown>;

/** A Supabase call (PostgREST, RPC) → its JSON; throws on a refused one (its message names the HTTP status). */
export type CurApi = (path: string, o?: CurApiOptions) => Promise<unknown>;
export interface CurApiOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** false: as a signed-out visitor */
  auth?: boolean;
}
export interface CloudUser {
  id: string;
  email?: string;
  user_metadata?: { name?: string };
}
/** A row of the account's key-value table (a:curin:… the inbox). */
export interface CloudKvRow {
  key: string;
  value: string;
  updated_at?: string;
}
/** A file to share with a step (its source files, its activities' files). */
export interface ShareFile {
  srcId?: string;
  blob: Blob;
  name: string;
  type: string;
  act?: boolean;
}
/** The learner's cloud account (engine/cloud.js NoemaCloud). */
export interface RoadmapCloud {
  /** null: signed out (or no cloud project) */
  user(): CloudUser | null;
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

/** A stored source file of a subject (engine/srcfiles.js). */
export interface StoredFile {
  blob?: Blob;
  name?: string;
  type?: string;
}
export interface SourceFileMeta {
  name?: string;
  type?: string;
  ref?: { subj?: string; src?: string };
}
/** The learner's source files on this device and in their account (engine/srcfiles.js NoemaSrcFiles). */
export interface RoadmapSourceFiles {
  get(account: string, store: string, src: string): Promise<StoredFile | null>;
  put(account: string, store: string, src: string, file: Blob, o: { name?: string }): Promise<unknown>;
  index(account: string, store: string): Record<string, SourceFileMeta>;
  link(
    account: string,
    store: string,
    src: string,
    ref: { subj: string; src: string },
    meta: { name?: string; type?: string; size?: number },
  ): unknown;
  /** false: not the learner's own media, never shared (docs/MULTIMEDIA.md §6) */
  shareable(src: string): boolean | undefined;
  /** h5p@1: the items' .h5p files of a pack */
  activityFilesForSharing(account: string, pack: JsonObject): Promise<{ files: ShareFile[] }>;
  attachShared(account: string, pack: JsonObject, bucket: string): Promise<unknown>;
  isZip(file: Blob): Promise<boolean>;
  /** a .noema.zip → its pack and its files */
  readPackage(file: Blob): Promise<{ pack: unknown; files: Readonly<Record<string, Blob>> | null }>;
}

/** The library of subjects and the older shell's helpers (engine/src, engine/app/library.js: `Noema`). */
export interface RoadmapLibrary {
  getPackById(account: string, id: string): Promise<JsonObject | null>;
  /** the pack with its translations inline (docs/i18n.md §10) */
  inlineTranslations(account: string, pack: JsonObject): Promise<JsonObject>;
  importPack(account: string, pack: JsonObject, o: JsonObject): Promise<unknown>;
  subjects(account: string): Promise<JsonObject[]>;
  deleteSubject(subject: JsonObject): Promise<unknown>;
  /** the learner's name on this account, '' when none */
  accountName(account: string): string;
  toast(text: string, ms?: number): void;
  /** 🔔 news: a toast, or the bell when more would stack up */
  notice(text: string, ms?: number): void;
}

/** The AI helpers of engine/llm.js (NoemaLLM). */
export interface LlmJsonRequest<T> {
  acc: string;
  provider: unknown;
  signal?: AbortSignal | undefined;
  name: string;
  schema: unknown;
  maxTokens: number;
  system: string;
  prompt: string;
  validate: (d: T) => string[];
  onRepair: (problems: string[]) => void;
}
export interface RoadmapLlm {
  /** the problems of a JSON value against a JSON Schema ([] when it fits) */
  check(schema: unknown, data: unknown): string[];
  /** the JSON object in an AI's answer (throws when there is none) */
  parseJSON(text: string): unknown;
  /** the provider to use for this account (falsy: none can be used) */
  pick(account: string, provider: string): unknown;
  /** a structured answer, checked by `validate` and sent back with its problems */
  json<T>(o: LlmJsonRequest<T>): Promise<{ data: T }>;
  /** the language the learner reads Claude's messages in (null: unknown) */
  replyLang(): { code: string; name: string; address?: string } | null;
}

/** A ZIP being written (JSZip). */
export interface ZipWriter {
  file(name: string, data: Blob | string): void;
  generate(): Promise<Blob>;
}
/** One file of a ZIP being read. */
export interface ZipEntry {
  name: string;
  dir: boolean;
  blob(): Promise<Blob>;
}
/** A page of a file the viewer read (its first pages, the outline). */
export interface FileExtract {
  pageCount?: number;
  pages?: string[];
  outline?: { title?: string; depth?: number; page?: number | null }[];
}
/** The file viewer (NoemaCore.viewer, src/features/viewer). */
export interface RoadmapViewer {
  kindOf(name: string, type: string): string;
  extract(file: Blob, name: string, o: { maxPages: number }): Promise<FileExtract>;
  readZip(bytes: ArrayBuffer): Promise<ZipEntry[]>;
  /** null: JSZip cannot be loaded */
  newZip(): Promise<ZipWriter | null>;
}

/** The content checks (NoemaCore.content) and the engines they need loaded (NoemaCore.engines). */
export interface RoadmapContent {
  /** null: the checks are not in this runtime */
  checkPack(pack: unknown): Promise<{ errors: string[] } | null>;
  /** The locales a pack must be translated into and its 文A pairs, for a language and a Roadmap's scope (null: unknown). */
  requiredLocales(
    language: string,
    scope: unknown,
  ): { translations: string[]; bridges: string[]; bridgePairs: { source: string; native: string }[] } | null;
}

/** 文A bridges of the learner's packs (NoemaCore.bridges, the app's service). */
export interface RoadmapBridges {
  /** null: only the lookup (the connector) */
  available(
    account: string,
    pack: string,
    subject: { language: string },
    source: string | null,
    own: string,
  ): Record<string, { own?: boolean }> | null;
  load(account: string, pack: string, native: string, source: string | null, own: string): Promise<unknown>;
  attach(account: string, bridge: unknown): Promise<unknown>;
}

/** The learning log's progress of subjects (NoemaCore.learning). */
export interface RoadmapLearning {
  progressOf(account: string, subject: string): JsonObject | null;
  adoptProgress(account: string, subject: string, state: JsonObject): Promise<unknown>;
}

/** The page the app runs in. */
export interface RoadmapPage {
  /** the build of this tab: its commit, whether it is the one-file bundle, whether it is served over http(s), the site's address */
  build(): { commit: string | null; bundle: boolean; http: boolean; siteUrl: string };
  /** a JSON file of the site (null: not there or not JSON) */
  fetchJson(url: string): Promise<unknown>;
  /** a file of the site (null: not there) */
  fetchBlob(url: string): Promise<Blob | null>;
  visible(): boolean;
  onVisible(f: () => void): void;
  onFocus(f: () => void): void;
  reload(): void;
  /** save a file on the learner's device */
  download(blob: Blob, name: string): void;
  /** timers (the handle is the platform's) */
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(f: () => void, ms: number): unknown;
  /** a file with a name (a path `hint` in a dropped folder or a zip) */
  file(blob: Blob, name: string, type: string, hint?: string): Blob & { name: string };
}

/** Everything above, as the composition root hands it to the services. */
export interface RoadmapWorld {
  cloud(): RoadmapCloud | null;
  sourceFiles(): RoadmapSourceFiles | null;
  library(): RoadmapLibrary;
  llm(): RoadmapLlm;
  viewer(): RoadmapViewer | null;
  content(): RoadmapContent | null;
  bridges(): RoadmapBridges | null;
  learning(): RoadmapLearning;
  page(): RoadmapPage;
  /** a failure that is only logged (where: a stable site name) */
  warn(where: string, error: unknown): void;
}
