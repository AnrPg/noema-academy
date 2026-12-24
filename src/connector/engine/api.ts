/* The app's own code the connector runs (one copy, shared with the app): the parts of it the connector calls, typed.
   engine/legacy.ts loads the files; these interfaces are their contract as the connector uses it. */
import type { Json } from '../util.ts';
import type { RequestOptions } from '../services/supabase.ts';
import type { ContentChecks } from '../../features/content/application/index.ts';
import type { Level, LevelRef } from '../../contracts/rules/levels.ts';
import type { Proposal } from '../../features/roadmaps/domain/model.ts';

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

/* ---------- curricula (engine/curriculum.js, curjobs.js, curshare.js, curimport.js, sourceplan.js) ---------- */
export interface CurNode {
  title: string;
  summary?: string;
  role?: string;
  addedIn?: string;
  learningGoals?: unknown;
  domains?: unknown;
  chapters?: { ref: string; title?: string; goals?: unknown[]; coverage?: unknown[]; level?: string }[];
  pack?: { id?: string; status?: string; assigned?: boolean; title?: string; claimedAt?: string; [k: string]: unknown } | null;
  chatFiles?: unknown;
  reviewed?: string;
  /** 🪜 the step's level (docs/CURRICULUM.md §11): a level id, or a range */
  level?: LevelRef;
  [k: string]: unknown;
}
export interface Curriculum {
  format?: string;
  id: string;
  title?: string;
  goal?: string;
  language?: string;
  provider?: string;
  stage?: string;
  updated?: string;
  summary?: string;
  nodes: Record<string, CurNode>;
  edges: { from: string; to: string }[];
  parts?: { id: string; title: string; at?: string; steps?: string[] }[];
  shared?: { role?: string; ended?: boolean; ownerName?: string; files?: Record<string, SharedFile> } | null;
  files?: Record<string, { sha256?: string }>;
  fromSources?: unknown;
  /** 🪜 the level ladder; levelTest: a level test before moving up; proposals: restructurings waiting for the learner */
  levels?: Level[];
  levelTest?: boolean;
  proposals?: Proposal[];
  [k: string]: unknown;
}
export interface SharedFile {
  path: string;
  chunks?: number;
  size?: number;
}
export interface KvRowLike {
  key: string;
  value: string;
  updated_at?: string;
}
export interface Work {
  graph: string | null | false | undefined;
  toPlan: string[];
  steps: string[];
  claimed: string[];
  done: boolean;
}
export interface Download {
  store: string;
  src: string;
  name: string;
  size?: number;
  pages?: number;
}
export interface Task {
  id: string;
  kind: string;
  title?: string;
  error?: string;
  nid: string;
  packId: string;
  stepTitle?: string;
  downloads?: Download[];
  [k: string]: unknown;
}
export interface NoemaCurJobs {
  IN: string;
  CLAIM: string;
  WAIT: number;
  inboxKey(cid: string, seq?: string): string;
  claimKey(cid: string, nid: string): string;
  claimExpired(row: KvRowLike): boolean;
  merged(c: Curriculum, inbox: KvRowLike[]): Curriculum;
  settle(c: Curriculum, o: { claims: KvRowLike[]; packs: KvRowLike[]; remote: unknown; me: string | null }): Curriculum;
  work(c: Curriculum, o?: { level?: string }): Work;
  next(c: Curriculum, o: { want: string; step: string; force: boolean; level?: string }): Task | null;
  byId(c: Curriculum, id: string): Task | null;
  check(c: Curriculum, t: Task, data: unknown): string[];
  taskText(c: Curriculum, t: Task, mode: string, o: { fileLines: string[] }): string;
  stepText(c: Curriculum, t: Task, o: { mode: string; fileLines: string[] }): string;
  isApp(c: Curriculum): boolean;
}
export interface NoemaCurriculum {
  packId(c: Curriculum, nid: string): string;
  curStore(cid: string): string;
  Edit?: { cannotAssign?(c: Curriculum, n: CurNode): string | null };
  outlineOf(p: Pack): unknown;
  order(c: Curriculum): string[];
  i18nTodo(c: Curriculum, loc: string): { title: boolean; nodes: string[]; goals: string[]; domains?: string[]; chapters: string[] };
  checkI18n(c: Curriculum, loc: string, d: unknown): string[];
  setI18n(c: Curriculum, loc: string, d: unknown): void;
  LANG: Record<string, unknown>;
}
export type CurApi = (path: string, o?: RequestOptions) => Promise<unknown>;
export interface SharedStepRow {
  author?: string;
  author_name?: string;
  status?: string;
  claimed_until?: string;
}
export interface NoemaCurShare {
  BUCKET: string;
  core: {
    row(api: CurApi, cid: string, nid: string): Promise<SharedStepRow | null>;
    rows(api: CurApi, cid: string): Promise<unknown>;
    claim(
      api: CurApi,
      o: { cid: string; nid: string; me: string; name: string; packId: string; lease?: number },
    ): Promise<{ ok: boolean; row?: SharedStepRow }>;
    ready(
      api: CurApi,
      o: {
        cid: string;
        nid: string;
        me: string;
        name: string;
        packId: string;
        version: string | null;
        path: string;
        meta: Record<string, unknown>;
      },
    ): Promise<{ ok: boolean; row?: SharedStepRow }>;
    stepPath(cid: string, uid: string, nid: string): string;
  };
}
export interface InboxEntry {
  nodes: Record<string, CurNode>;
  edges: { from: string; to: string }[];
  part: { title: string };
  levels?: Level[];
  [k: string]: Json | Record<string, CurNode> | { from: string; to: string }[] | { title: string } | Level[] | undefined;
}
export interface LinkEntry {
  links: { from: string; to: string }[];
  remove: { from: string; to: string }[];
  [k: string]: unknown;
}
export interface NoemaSourcePlan {
  fromClaude(
    d: unknown,
    o?: { lang?: string },
  ): { errors?: string[]; parsed: unknown; chat: Record<string, unknown>; plan: { summary?: string }; levels: Level[] };
  extendFromClaude(c: Curriculum, d: unknown, o: { independent: boolean; prepare: boolean }): { errors?: string[]; entry: InboxEntry };
  linkFromClaude(c: Curriculum, d: unknown): { errors?: string[]; entry: LinkEntry | null; already: { from: string; to: string }[] };
}
export interface NoemaCurImport {
  record(parsed: unknown, o: { title: string; language: string; learner: string; provider: string }): Curriculum;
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
