/**
 * The world of the Roadmaps' services (src/features/roadmaps/application: jobs, sharing, import, From your sources): what
 * they need of the parts of the app that are still older scripts (engine/cloud.js, llm.js, srcfiles.js, the library's
 * `Noema`, the page) and of the bridge's other features (NoemaCore.viewer, content, bridges, learning). Each is a narrow
 * interface of only what the services call; src/adapters/roadmaps-legacy/world.ts implements them over the globals, read at
 * call time, and a later phase swaps that adapter for typed ones without touching the services.
 *
 * Values are plain JSON (a pack, a Roadmap record) as the older code passes them: `Json` objects the services read by key.
 *
 * Every operation that can fail returns a Result (ADR 004, ARCHITECTURE §2): the adapters turn the older scripts' exceptions
 * into a NoemaError at their edge, and the services decide — most hand it on to their callers, who show its words.
 */
import type { AsyncResult, Result } from '../kernel/result.ts';

export type JsonObject = Record<string, unknown>;

/** A Supabase call (PostgREST, RPC) → its JSON; a refused one is an error (its message names the HTTP status). */
export type CurApi = (path: string, o?: CurApiOptions) => AsyncResult<unknown>;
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
  kvRows(prefix: string): AsyncResult<CloudKvRow[]>;
  kvDelete(key: string): AsyncResult<void>;
  pull(account: string): AsyncResult<void>;
  push(account: string): AsyncResult<void>;
  putFile(bucket: string, path: string, blob: Blob, type: string): AsyncResult<{ chunks?: number }>;
  getFile(bucket: string, path: string, chunks: number, o: { type?: string }): AsyncResult<Blob>;
  partPaths(path: string, chunks: number): string[];
  deleteObjects(bucket: string, paths: readonly string[]): AsyncResult<void>;
  uploadShareFiles(
    bucket: string,
    pathOf: (f: { safe: string; ext: string }) => string,
    files: readonly ShareFile[],
  ): AsyncResult<{ map: JsonObject; paths: string[] }>;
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
/** The learner's source files on this device and in their account (engine/srcfiles.js NoemaCore.sourceFiles). */
export interface RoadmapSourceFiles {
  get(account: string, store: string, src: string): AsyncResult<StoredFile | null>;
  put(account: string, store: string, src: string, file: Blob, o: { name?: string }): AsyncResult<void>;
  index(account: string, store: string): Record<string, SourceFileMeta>;
  link(
    account: string,
    store: string,
    src: string,
    ref: { subj: string; src: string },
    meta: { name?: string; type?: string; size?: number },
  ): Result<void>;
  /** false: not the learner's own media, never shared (docs/MULTIMEDIA.md §6) */
  shareable(src: string): boolean | undefined;
  /** h5p@1: the items' .h5p files of a pack */
  activityFilesForSharing(account: string, pack: JsonObject): AsyncResult<{ files: ShareFile[] }>;
  /** → the names of the files that failed (null: none came with the pack) */
  attachShared(account: string, pack: JsonObject, bucket: string): AsyncResult<unknown>;
  isZip(file: Blob): AsyncResult<boolean>;
  /** a .noema.zip → its pack and its files */
  readPackage(file: Blob): AsyncResult<{ pack: unknown; files: Readonly<Record<string, Blob>> | null }>;
}

/** The library of subjects and the older shell's helpers (engine/src, src/composition/library-area.ts: `Noema`). */
export interface RoadmapLibrary {
  getPackById(account: string, id: string): AsyncResult<JsonObject | null>;
  /** the pack with its translations inline (docs/i18n.md §10) */
  inlineTranslations(account: string, pack: JsonObject): AsyncResult<JsonObject>;
  /** → the subject's entry as the library made it */
  importPack(account: string, pack: JsonObject, o: JsonObject): AsyncResult<unknown>;
  subjects(account: string): AsyncResult<JsonObject[]>;
  deleteSubject(subject: JsonObject): AsyncResult<void>;
  /** the learner's name on this account, '' when none */
  accountName(account: string): string;
  toast(text: string, ms?: number): void;
  /** 🔔 news: a toast, or the bell when more would stack up */
  notice(text: string, ms?: number): void;
}

/** The AI helpers of engine/llm.js (NoemaCore.ai.llm). */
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
  check(schema: unknown, data: unknown): Result<string[]>;
  /** the JSON object in an AI's answer (an error when there is none) */
  parseJSON(text: string): Result<unknown>;
  /** the provider to use for this account (falsy: none can be used, or the AI helpers are not here) */
  pick(account: string, provider: string): unknown;
  /** a structured answer, checked by `validate` and sent back with its problems */
  json<T>(o: LlmJsonRequest<T>): AsyncResult<{ data: T }>;
  /** the language the learner reads Claude's messages in (null: unknown) */
  replyLang(): { code: string; name: string; address?: string } | null;
}

/** A ZIP being written (JSZip). */
export interface ZipWriter {
  file(name: string, data: Blob | string): void;
  generate(): AsyncResult<Blob>;
}
/** One file of a ZIP being read. */
export interface ZipEntry {
  name: string;
  dir: boolean;
  blob(): AsyncResult<Blob>;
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
  extract(file: Blob, name: string, o: { maxPages: number }): AsyncResult<FileExtract>;
  readZip(bytes: ArrayBuffer): AsyncResult<ZipEntry[]>;
  /** null: JSZip cannot be loaded */
  newZip(): AsyncResult<ZipWriter | null>;
}

/** The content checks (NoemaCore.content) and the engines they need loaded (NoemaCore.engines). */
export interface RoadmapContent {
  /** null: the checks are not in this runtime */
  checkPack(pack: unknown): AsyncResult<{ errors: string[] } | null>;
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
  load(account: string, pack: string, native: string, source: string | null, own: string): AsyncResult<unknown>;
  attach(account: string, bridge: unknown): AsyncResult<void>;
}

/** The learning log's progress of subjects (NoemaCore.learning). */
export interface RoadmapLearning {
  progressOf(account: string, subject: string): JsonObject | null;
  adoptProgress(account: string, subject: string, state: JsonObject): AsyncResult<void>;
}

/** The page the app runs in (time and timers are the Clock port's: ServiceDeps.clock). */
export interface RoadmapPage {
  /** the build of this tab: its commit, whether it is served over http(s), the site's address */
  build(): { commit: string | null; http: boolean; siteUrl: string };
  /** a JSON file of the site (null: not there or not JSON) */
  fetchJson(url: string): AsyncResult<unknown>;
  /** a file of the site (null: not there) */
  fetchBlob(url: string): AsyncResult<Blob | null>;
  visible(): boolean;
  /** f when the page is shown again → stop listening */
  onVisible(f: () => void): () => void;
  /** f when the page gets the focus → stop listening */
  onFocus(f: () => void): () => void;
  reload(): void;
  /** save a file on the learner's device (an error: no page here) */
  download(blob: Blob, name: string): Result<void>;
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
