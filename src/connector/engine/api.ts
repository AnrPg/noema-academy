/* The app's own code the connector runs (one copy, shared with the app): the parts of it the connector calls, typed.
   engine/legacy.ts loads the files; these interfaces are their contract as the connector uses it. */
import type { ContentChecks } from '../../features/content/application/index.ts';
import type { Roadmap, SharedFile, Step } from '../../features/roadmaps/domain/model.ts';
import type { Download } from '../../features/roadmaps/domain/work.ts';
import type { Task } from '../../features/roadmaps/domain/jobs.ts';
import type { CurriculumApi } from '../../features/roadmaps/application/curriculum.ts';
import type { createJobs } from '../../features/roadmaps/application/jobs.ts';
import type { shareBasics } from '../../features/roadmaps/application/roadmap-services.ts';
import type { createImport } from '../../features/roadmaps/application/import.ts';
import type { createSourcePlan } from '../../features/roadmaps/application/source-plan.ts';

export interface CheckResult {
  errors: string[];
  warnings: string[];
  counts?: Record<string, number>;
}
/** checkPack's answer: its counts (chapters, sections, exercises, visual, media) are there when the pack is an object */
export interface PackCheckResult extends CheckResult {
  counts: Readonly<Record<string, number>>;
}

/** A pack as the connector reads it (the full format: src/contracts/schemas, tools/CONTENT_SPEC.md). */
export interface Pack {
  subject: {
    id: string;
    title: string;
    language?: string;
    description?: string;
    i18n?: Record<string, { title?: string } & Record<string, unknown>>;
    authoring?: { rules?: number } & Record<string, unknown>;
  } & Record<string, unknown>;
  chapters?: { sections?: { id: string }[]; exercises?: unknown[] }[];
  sources?: { sources?: PackSource[] } & Record<string, unknown>;
  translations?: Record<string, { file?: boolean; chapters?: unknown } & Record<string, unknown>>;
  activities?: { items?: PackActivity[] } & Record<string, unknown>;
  counts?: Record<string, number>;
  version?: string | null;
  [k: string]: unknown;
}
export interface PackSource {
  id: string;
  file?: string;
  fileName?: string;
  size: number;
  sha256?: string;
  mime?: string;
  [k: string]: unknown;
}
export interface PackActivity {
  id: string;
  runtime?: string;
  entry?: string;
  h5p?: unknown;
  bytes?: number;
  sha256?: string;
  [k: string]: unknown;
}
export interface Translation {
  format?: string;
  locale?: string;
  pack?: string;
  chapters: unknown[];
  subject?: Record<string, unknown>;
  [k: string]: unknown;
}
export interface Bridge {
  format?: string;
  pack: string;
  source?: string;
  native: string;
  status?: string;
  coverage?: number;
  everyday?: number;
  chapters?: unknown[];
  of?: number;
  entries?: unknown[];
  sections?: Record<string, { preview?: string }>;
  anchors?: unknown[];
  [k: string]: unknown;
}

/* ---------- Roadmaps: typed code the connector imports (src/features/roadmaps); these are its own types ---------- */
/** A Roadmap and its steps (src/features/roadmaps/domain/model.ts). */
export type CurNode = Step;
export type Curriculum = Roadmap;
export type { SharedFile };
/** A file a task hands Claude to read (src/features/roadmaps/domain/work.ts). */
export type { Download };
/** A task for the Claude app: the map's stages, a plan, a step (src/features/roadmaps/domain/jobs.ts). */
export type { Task };
/** The Roadmap builder, here detached: it only computes (src/features/roadmaps/application/curriculum.ts). */
export type NoemaCurriculum = CurriculumApi;
/** The Claude app's tasks and inbox (jobs.ts), the rules of a shared step (shareBasics), importing a map (import.ts) and
    From your sources (source-plan.ts). */
export type NoemaCurJobs = ReturnType<typeof createJobs>;
export type NoemaCurShare = ReturnType<typeof shareBasics>;
export type NoemaCurImport = ReturnType<typeof createImport>;
export type NoemaSourcePlan = ReturnType<typeof createSourcePlan>;
/** A row of the account's key-value store (the inbox, the claims). */
export interface KvRowLike {
  key: string;
  value: string;
  updated_at?: string;
}
export interface NoemaLLM {
  parseJSON(raw: string): unknown;
}

/* ---------- pictures (engine/imglib.js) ---------- */
export interface Picture {
  bytes: Uint8Array;
  w: number;
  h: number;
  mime: string;
  url: string;
  page?: string;
}
export interface ImageHit {
  title?: string;
  w?: number;
  h?: number;
  source: string;
  license?: string;
  credit?: string;
  url: string;
  page?: string;
}
export interface NoemaImgLib {
  searchImages(q: string, o: { n: number; sources: string[] | null }): Promise<{ results: ImageHit[]; errors: Record<string, string> }>;
  fetchPicture(url: string): Promise<Picture>;
  previewUrl(url: string): string | null;
}

/* ---------- language courses (src/features/languages/domain: what the connector uses of NoemaLang) ---------- */
export interface LangRecord {
  format?: string;
  id: string;
  title: string;
  origin?: string;
  languages: string[];
  updated?: string;
  [k: string]: unknown;
}
export interface LangTask {
  id: string;
  kind: string;
  error?: string;
  claimedAt?: string;
  [k: string]: unknown;
}
export interface LangCourseData {
  course: { id?: string; languages?: string[] };
  world?: { languages?: { code: string; name?: string; typology?: unknown }[] };
  [k: string]: unknown;
}
export interface LangPackage {
  code?: string;
  name?: string;
  built?: unknown;
  checks?: unknown;
  lexicon?: Record<string, { lexemes?: unknown[]; absent?: unknown[] }>;
  grammar?: Record<string, unknown>;
  bank?: unknown[];
  phenomena?: { phenomena?: unknown[] };
  [k: string]: unknown;
}
export interface NoemaLang {
  LANGJOBS: { FORMAT: string; IN: string; CLAIM: string; LEASE: number; KIND: { core: string } };
  langMerged(
    rec: LangRecord,
    data: LangCourseData,
    inbox: KvRowLike[],
    o?: { peers: LangCourseData[] },
  ): { rec: LangRecord; data: LangCourseData };
  langSettle(rec: LangRecord, o: { claims: KvRowLike[] }): LangRecord;
  langClaimKey(cid: string, tid: string): string;
  langInboxKey(cid: string, seq?: string): string;
  langWork(rec: LangRecord): { queued: LangTask[]; claimed: LangTask[]; done: number };
  langNext(rec: LangRecord, o: { want: string; task: string; force: boolean }): LangTask | null;
  langTaskById(rec: LangRecord, id: string): LangTask | null;
  langTaskText(
    rec: LangRecord,
    data: LangCourseData,
    t: LangTask,
    o: { mode: string; files: { url: string; name: string }[]; peers: LangCourseData[]; libraryUrl: string },
  ): string;
  checkLangAnswer(rec: LangRecord, data: LangCourseData, t: LangTask, answer: unknown, o: { peers: LangCourseData[] }): string[];
  langApplyPatch(d: LangCourseData, patch: unknown): LangCourseData;
  langPackageGuide(
    data: LangCourseData,
    code: string,
    o: { name: string; typ: unknown; toolkitUrl: string; files: { url: string; name: string }[] },
  ): string;
  langPackKey(cid: string, code: string): string;
  langPackPath(cid: string, code: string): string;
  checkLangPackage(data: LangCourseData, pkg: LangPackage, o: { peers: LangCourseData[] }): string[];
}

/* ---------- the catalogue of the engine library (src/engines/catalog.ts) ---------- */
export interface NoemaEngineCatalog {
  byId(id: string): { layer?: string } | null | undefined;
  /** the engines that may already do what a text describes, best first */
  suggest(text: string): { id: string }[];
}

export interface EngineApi {
  /** the content checks (src/features/content: NoemaCore.content of the app) */
  content: ContentChecks;
  curJobs: NoemaCurJobs;
  curriculum: NoemaCurriculum;
  curShare: NoemaCurShare | null;
  curImport: NoemaCurImport;
  sourcePlan: NoemaSourcePlan;
  llm: NoemaLLM;
  imgLib: NoemaImgLib;
  lang: NoemaLang;
  engineCatalog: NoemaEngineCatalog | null;
}
