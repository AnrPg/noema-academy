/* noema-academy — what the Roadmap builder, the step generator and the map editor (curriculum.ts, generation.ts, editing.ts)
   need from the world: the account's key-value store, the learner's words, the AI (one JSON answer at a time), the Claude
   skill jobs, the learner's stored files, the file viewer, the subject library, the cloud, the in-browser pack generator,
   the sharing of a Roadmap, the page's visibility and the clock. Narrow on purpose: src/adapters/roadmaps-legacy implements
   them over the older engine scripts of today (read at call time), and a later phase swaps that adapter, never this code.
   What comes from outside as data (a pack, a job) is typed as far as this code reads it. */
import type { Severity } from '../../../kernel/errors.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { Roadmap } from '../domain/model.ts';

/** The account's key-value store: full keys (noema1:<account>:a:<name>); a write syncs like every account key. */
export interface RoadmapKv {
  /** the full key of an account's record (noema1:<account>:a:<name>) */
  accountKey(acc: string, name: string): string;
  get(key: string): string | null;
  set(key: string, text: string): void;
  delete(key: string): void;
  keys(prefix: string): readonly string[];
}

/** This device's own store (noema-device:… keys): never synced, never an account's. */
export interface DeviceStore {
  get(key: string): string | null;
  set(key: string, text: string): void;
}

export type WordParams = Readonly<Record<string, string | number | boolean | null | undefined>>;
/** The learner's words: a key of i18n/roadmaps in the UI language; an error's words (its code's message, else its text). */
export interface RoadmapWords {
  t(key: string, params?: WordParams): string;
  err(e: unknown): string;
}

/** Where a failure that the flow survives is reported (the ErrorReporter, the console outside the app). */
export interface RoadmapReporter {
  report(where: string, e: unknown, severity?: Severity): void;
}

export interface LlmUsage {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}
/** One structured answer of the AI, checked by its schema and then by `validate` (repaired up to the provider's rounds). */
export interface LlmJsonRequest<T> {
  acc: string | null;
  provider: string | null;
  model?: string | undefined;
  system: string;
  prompt: string;
  schema: unknown;
  name: string;
  maxTokens: number;
  validate?: (d: T) => string[];
  onRepair?: (errors: readonly string[]) => void;
  signal?: AbortSignal | undefined;
  onProgress?: (n: number) => void;
}
export interface RoadmapLlm {
  /** The provider that runs for this choice ('claude', 'gemini' …), null when none is set up. */
  pick(acc: string | null, provider: string | undefined): string | null;
  json<T>(req: LlmJsonRequest<T>): Promise<{ data: T; usage?: LlmUsage | undefined }>;
  /** The language the learner wants answers in (null: the Roadmap's own). */
  replyLang(acc: string | null): { code: string; name: string; address?: string } | null;
  sameLang(a: string, b: string | undefined): boolean;
}

/** A job of the noema-pack-builder skill on the learner's Claude API key. */
export interface ClaudeJob {
  id: string;
  kind?: string;
  subjectId?: string;
  status?: string;
  pack?: unknown;
  bundleFiles?: Readonly<Record<string, Blob>>;
  error?: string;
  errorInfo?: unknown;
  usage?: unknown;
  model?: string;
  budget: number;
  [k: string]: unknown;
}
export interface NamedFile {
  blob: Blob;
  name: string;
  type: string;
}
export interface RoadmapClaude {
  available(): boolean;
  key(acc: string | null): string;
  models(key: string): Promise<readonly { id: string }[]>;
  defaultModel(models: readonly { id: string }[]): string;
  jobs(acc: string | null): Promise<ClaudeJob[]>;
  create(o: {
    acc: string | null;
    key: string;
    model: string;
    kind: string;
    title: string;
    subjectId: string;
    language: string | undefined;
    brief: string;
    budget: number;
    meta: Record<string, unknown>;
    files: readonly NamedFile[];
    onLog: (m: string) => void;
  }): Promise<ClaudeJob>;
  run(job: ClaudeJob, key: string, o: { onLog: (m: string) => void; signal: AbortSignal | undefined }): Promise<ClaudeJob>;
  answer(job: ClaudeJob, key: string, text: string, o: { onLog: (m: string) => void; signal: AbortSignal | undefined }): Promise<ClaudeJob>;
  deleteJob(id: string): Promise<unknown>;
  saveJob(job: ClaudeJob): unknown;
  cost(usage: unknown, model: string | undefined): unknown;
}

/** A packaged source of a pack (Claude's bundle, a .noema.zip). */
export interface PackagedSource {
  file: string;
  sha256?: string;
  [k: string]: unknown;
}
/** Where a source's file is kept: another subject's (the Roadmap's store) copy. */
export interface FileRef {
  subj: string;
  src: string;
}
/** The learner's stored files (this device + the cloud), by subject store and file id. */
export interface RoadmapFiles {
  available(): boolean;
  get(acc: string | null, store: string, id: string): Promise<{ blob?: Blob; type?: string } | null>;
  put(acc: string | null, store: string, id: string, file: Blob, meta: { name: string }): Promise<unknown>;
  remove(acc: string | null, store: string, id: string): Promise<unknown>;
  removeAll(acc: string | null, store: string): Promise<unknown>;
  sha256(file: Blob): Promise<string | null>;
  packaged(pack: unknown): readonly PackagedSource[];
  attachPackaged(
    acc: string | null,
    pack: unknown,
    get: (path: string) => Blob | null,
    o: { refFor: (s: PackagedSource) => FileRef | null },
  ): Promise<unknown>;
  attachActivityFiles(acc: string | null, pack: unknown, get: (path: string) => Blob | null): Promise<unknown>;
  link(
    acc: string | null,
    packId: string,
    srcId: string,
    ref: FileRef,
    meta: { name: string; type?: string | undefined; size?: number | undefined },
  ): void;
}

export interface Extracted {
  kind?: string;
  pages?: readonly string[];
  first?: number;
  pageCount?: number;
  outline?: readonly unknown[];
}
/** The file viewer's text reader (NoemaCore.viewer). */
export interface RoadmapViewer {
  available(): boolean;
  extract(blob: Blob, name: string, o: { from?: number; maxPages?: number; outline?: boolean }): Promise<Extracted>;
}

/** A subject of the learner's library as the picker lists it. */
export interface SubjectMeta {
  id: string;
  kind?: string;
  title?: string;
  description?: string;
  version?: string | null;
  [k: string]: unknown;
}
/** The learner's progress of a subject (the learning log's fold): sections read, exercises' results. */
export interface ProgressFold {
  read?: Readonly<Record<string, unknown>>;
  res?: Readonly<Record<string, { ok?: number } | undefined>>;
}
/** The learner's subject library and the app around it (window.Noema of today). */
export interface RoadmapLibrary {
  available(): boolean;
  importPack(acc: string | null, pack: unknown, meta: Record<string, unknown>): Promise<unknown>;
  loadSubject(acc: string | null, id: string): Promise<unknown>;
  subjectsFor(acc: string | null): Promise<readonly SubjectMeta[]>;
  deleteSubject(o: { id: string; curriculum: null }): Promise<unknown>;
  /** 📚 the subject's card no longer names a Roadmap step (step: only when it names that one; node null: any of its steps) */
  unlinkFromStep(acc: string | null, subjectId: string, step?: { roadmap: string; node: string | null }): void;
  notice(text: string): void;
  toast(text: string, ms?: number): void;
  progressOf(acc: string | null, subjectId: string): ProgressFold | null;
}

/** The cloud: push this account's changes now (when signed in; the connector reads Roadmaps from there). */
export interface RoadmapCloud {
  push(acc: string | null): void;
}

/** The in-browser pack generator (Gemini). */
export interface RoadmapPackGen {
  generate(o: {
    acc: string | null;
    curriculum: Roadmap;
    nodeId: string;
    packId: string;
    onLog: (m: string) => void;
    signal: AbortSignal;
  }): Promise<unknown>;
}

/** 👥 A shared Roadmap (the step claims of the group). */
export interface RoadmapShare {
  available(): boolean;
  taken(c: Roadmap, nid: string): boolean;
  isMember(c: Roadmap): boolean;
  claim(acc: string | null, c: Roadmap, nid: string): Promise<boolean>;
  ensureNodeFiles(acc: string | null, c: Roadmap, nid: string): Promise<unknown>;
  renew(acc: string | null, c: Roadmap, nid: string): void;
  release(acc: string | null, c: Roadmap, nid: string): void;
  contribute(acc: string | null, cid: string, nid: string): Promise<unknown>;
  start(acc: string | null): void;
}

/** Everything the three services need. */
export interface CurriculumDeps {
  readonly kv: RoadmapKv;
  /** the step generator's ⏸ of "prepare ahead" (this device only) */
  readonly device: DeviceStore;
  readonly words: RoadmapWords;
  readonly reporter: RoadmapReporter;
  readonly clock: Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'>;
  readonly random: () => number;
  readonly llm: RoadmapLlm;
  readonly claude: RoadmapClaude;
  readonly files: RoadmapFiles;
  readonly viewer: RoadmapViewer;
  readonly library: RoadmapLibrary;
  readonly cloud: RoadmapCloud;
  readonly packGen: RoadmapPackGen;
  readonly share: RoadmapShare;
  /** The reader's UI locale and its fallback chain (null: no I18n port, the connector: the own words). */
  readonly locale: () => { ui: string; chain: readonly string[] } | null;
  /** Called when the page is shown again → stop listening. */
  readonly onVisible: (f: () => void) => () => void;
}
