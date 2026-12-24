/**
 * THE LANGUAGE COURSES THROUGH CLAUDE as the rest of the app sees them (docs/LANGUAGES.md §7.4, §10.1, §10.2): the shapes of
 * a course's Claude work (records, tasks, the content, the learner's refills and language packages), the course rules that
 * write and check it (engine/langcore.js P8 today: LangJobsCore), the ports the course jobs store and fetch through, and the
 * course jobs themselves (CourseJobs: src/features/languages/application/course-jobs.ts, NoemaCore.languages.courseJobs).
 */
import type { Unsubscribe } from './common.ts';

/* ---------- the shapes the course rules use (opaque beyond what this service reads) ---------- */

export interface LangTaskError {
  readonly code: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

/** A task of a record's queue. */
export interface LangTask {
  readonly id: string;
  readonly kind: string;
  status: string;
  /** the English text (the connector, older apps) */
  error?: string | null;
  /** the learner's words: an error code and its parameters */
  errorInfo?: LangTaskError | null;
  readonly night?: boolean;
  readonly claimedAt?: unknown;
  readonly fn?: string;
  readonly lang?: string;
  readonly [key: string]: unknown;
}

/** One line of what Claude wrote: l.m English (the connector, older entries); l.k, l.p the learner's words. */
export interface LangLogLine {
  readonly t: number;
  readonly m?: string;
  readonly k?: string;
  readonly p?: Readonly<Record<string, unknown>>;
}

/** The record of a course written through Claude (a:langcourse:<id>). */
export interface LangRecord {
  readonly id: string;
  readonly format?: string;
  readonly origin?: string;
  readonly title?: string;
  readonly languages?: readonly string[];
  rev?: number;
  readonly updated?: string;
  tasks?: LangTask[];
  log?: LangLogLine[];
  readonly [key: string]: unknown;
}

/** A course's content (the built library pack, or an account course). */
export interface LangCourseData {
  rev?: number;
  readonly course: { readonly id: string; readonly [key: string]: unknown };
  readonly [key: string]: unknown;
}

/** The learner's private refills of a library course. */
export interface LangPatch {
  readonly course: string;
  rev?: number;
  readonly [key: string]: unknown;
}

/** The record of a language package (a:langpack:<course>:<code>). */
export interface LangPackRecord {
  readonly code: string;
  readonly at?: string;
  readonly path?: string;
  readonly [key: string]: unknown;
}

/** A language package (noema.langpack/v1). */
export interface LangPackage {
  readonly code: string;
  readonly [key: string]: unknown;
}

/** What a task asks the model (the course rules write it). */
export interface LangTaskSpec {
  readonly title: string;
  readonly system: string;
  readonly prompt: string;
  readonly schema: unknown;
}

/** The new course the ✨ dialog asks for. */
export interface NewCourseOptions {
  readonly title: string;
  readonly languages: readonly string[];
  readonly explainLang: string;
  readonly depth: Readonly<Record<string, number>>;
  readonly knownLanguages: readonly string[];
  /** who writes it: claudeapp | claude (the key on this device) */
  readonly provider: string;
}

/** The course rules this service runs (engine/langcore.js P8 today; the languages domain later). */
export interface LangJobsCore {
  readonly LANGJOBS: {
    readonly KIND: {
      readonly core: string;
      readonly node: string;
      readonly function: string;
      readonly compare: string;
      readonly refill: string;
    };
    readonly FORMAT: string;
    /** the inbox's key prefix (a:langin:) */
    readonly IN: string;
  };
  langEmptyPatch(courseId: string): LangPatch;
  langApplyPatch(data: LangCourseData, patch: LangPatch): LangCourseData;
  langPackPath(courseId: string, code: string): string;
  langApplyPackage(data: LangCourseData, pkg: LangPackage): LangCourseData;
  /** merges a checked answer into the content (or the patch) and the record → the log line */
  applyLangAnswer(
    rec: LangRecord,
    data: LangCourseData,
    task: LangTask,
    answer: unknown,
    o?: { readonly patch?: LangPatch | null },
  ): string;
  langTaskById(rec: LangRecord, id: string): LangTask | null | undefined;
  langTaskSpec(rec: LangRecord, data: LangCourseData, task: LangTask, o: { readonly peers: readonly LangCourseData[] }): LangTaskSpec;
  checkLangAnswer(
    rec: LangRecord,
    data: LangCourseData,
    task: LangTask,
    answer: unknown,
    o?: { readonly peers: readonly LangCourseData[] },
  ): string[];
  /** the next task to work on (or { error } when every open one is claimed by another run) */
  langNext(rec: LangRecord): (LangTask & { readonly error?: unknown }) | null;
  langTaskText(
    rec: LangRecord,
    data: LangCourseData,
    task: LangTask,
    o: { readonly mode: string; readonly peers: readonly LangCourseData[] },
  ): string;
  langWork(rec: LangRecord): {
    readonly queued: readonly LangTask[];
    readonly claimed: readonly LangTask[];
    readonly done: number;
    readonly refused: number;
  };
  langNewCourse(o: NewCourseOptions & { readonly library: readonly LangCourseData[] }): { record: LangRecord; data: LangCourseData };
  langQueue(rec: LangRecord, kind: string, request: unknown): LangTask;
  /** the refill record of a library course (built course) */
  langLibraryRecord(course: unknown): LangRecord;
  langRefillRequest(course: unknown, learner: unknown, code: string, fn: string): unknown;
  /** the message for the Claude app (the next `count` tasks) */
  langMessage(rec: LangRecord, o?: { readonly count?: number }): string;
}

/* ---------- the ports ---------- */

/** The learner's private cloud storage and synced keys (signed in to a cloud account). */
export interface CourseCloud {
  /** the profile is the cloud account that is signed in */
  signedIn(acc: string): boolean;
  /** a JSON file of the private storage (null: none, or it could not be read) */
  get(path: string): Promise<unknown>;
  put(path: string, value: unknown): Promise<void>;
  /** removes files of the private storage (paths inside it) */
  remove(paths: readonly string[]): Promise<void>;
  /** sends the synced keys */
  push(acc: string): Promise<void>;
}

/** What this device keeps of courses (IndexedDB's packs). */
export interface CourseDevice {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
}

/** The Claude key on this device. */
export interface CourseLlm {
  /** the learner has a Claude key on this device */
  hasKey(acc: string): boolean;
}

/** An answer pasted by the learner, checked: accepted, or why not. */
export type CheckedPaste =
  | { readonly ok: true; readonly answer: unknown }
  | { readonly ok: false; readonly reason: 'closed' | 'not-json' }
  | { readonly ok: false; readonly reason: 'refused'; readonly errors: readonly string[] };

/** Where the course's records and content live, for the inbox's merges (the course jobs answer it). */
export interface CourseInboxStore<Ctx extends { readonly data: LangCourseData }> {
  record(courseId: string): LangRecord | null;
  putRecord(rec: LangRecord): void;
  content(rec: LangRecord): Promise<Ctx>;
  peers(): Promise<LangCourseData[]>;
  apply(rec: LangRecord, ctx: Ctx, task: LangTask, answer: unknown): Promise<unknown>;
}

/** What asks the model, checks a pasted answer and polls the connector's inbox (the in-lesson Claude,
    NoemaCore.languages.claude: src/features/languages/application/claude.ts over src/ports/lang-claude.ts). */
export interface CourseAi {
  /** one task answered with the key on this device (repaired until the course's check accepts it) → the answer */
  runTask(
    acc: string,
    rec: LangRecord,
    data: LangCourseData,
    task: LangTask,
    o?: { readonly peers?: LangCourseData[]; readonly signal?: AbortSignal; readonly onRepair?: (problems: number) => void },
  ): Promise<unknown>;
  /** what the learner copies for a task */
  taskText(rec: LangRecord, data: LangCourseData, task: LangTask, peers?: LangCourseData[]): string;
  checkPasted(rec: LangRecord | null, data: LangCourseData, taskId: string, text: string, peers?: LangCourseData[]): CheckedPaste;
  /** the connector's answers: each checked again, merged through the store, the inbox emptied → how many were merged */
  pollInbox<Ctx extends { readonly data: LangCourseData }>(
    acc: string,
    store: CourseInboxStore<Ctx>,
    o?: { readonly only?: string | null },
  ): Promise<number>;
}

export interface RunOptions {
  readonly onLog?: (line: string) => void;
  readonly signal?: AbortSignal;
}

export type PasteResult = { readonly errors: readonly string[] } | { readonly ok: true; readonly line: string };

/** An account course was merged into (its content changed): the open course is rebuilt from it. */
export type MergedListener = (acc: string, courseId: string, data: LangCourseData) => void;

export interface CourseJobs {
  records(acc: string): LangRecord[];
  getRec(acc: string, courseId: string): LangRecord | null;
  putRec(acc: string, rec: LangRecord): void;
  loadContent(acc: string, courseId: string): Promise<LangCourseData>;
  saveContent(acc: string, rec: LangRecord, data: LangCourseData): Promise<void>;
  loadPatch(acc: string, courseId: string): Promise<LangPatch>;
  savePatch(acc: string, patch: LangPatch): Promise<void>;
  libraryData(): Promise<readonly LangCourseData[]>;
  packRecords(acc: string, courseId: string): LangPackRecord[];
  /** the course with the learner's packages laid over it (a new object: the library pack stays as the website sent it) */
  withPackages(acc: string, courseId: string, data: LangCourseData): Promise<LangCourseData>;
  /** the packages laid over the course last time, laid over `data` again (after a merge rebuilt it) */
  withLoadedPackages(acc: string, courseId: string, data: LangCourseData): LangCourseData;
  /** removes a language a package added: the record (synced: every device drops it), the device copy, the file;
      `beforePush` runs before the keys are sent (the open course forgets the language there) */
  removePackage(acc: string, courseId: string, code: string, beforePush?: () => void): Promise<void>;
  /** ▶ one task with the key on this device → the log line */
  runTask(acc: string, courseId: string, taskId: string, o?: RunOptions): Promise<string>;
  /** ▶ the whole queue (🌙 a night with the device left open) → how many were tried */
  runQueue(acc: string, courseId: string, o?: RunOptions & { readonly max?: number }): Promise<number>;
  /** 📋 the task to copy into any Claude chat */
  copyTask(acc: string, courseId: string, taskId: string): Promise<string>;
  /** 📥 a pasted answer: checked, merged */
  paste(acc: string, courseId: string, taskId: string, text: string): Promise<PasteResult>;
  /** 💬 the connector's answers: fetched, checked again, merged, the inbox emptied → how many were merged */
  poll(acc: string, o?: { readonly only?: string | null }): Promise<number>;
  /** polls while the page is in front and work waits */
  startPolling(acc: string): void;
  /** an account course to open (its answers merged first, its packages laid over it) */
  loadCourse(acc: string, courseId: string): Promise<LangCourseData>;
  /** a library course with the learner's packages and private refills */
  withPatch(acc: string, courseId: string, data: LangCourseData): Promise<LangCourseData>;
  /** ✨ a new account course (stored on the device and in the cloud) */
  create(acc: string, o: NewCourseOptions): Promise<{ record: LangRecord; data: LangCourseData }>;
  /** ✨ more sentences with what the learner knows (§7.4) → the queued task */
  queueRefill(acc: string, course: { readonly id: string }, learner: unknown, code: string, fn: string): LangTask;
  /** the message for the Claude app */
  message(rec: LangRecord, count?: number): string;
  hasKey(acc: string): boolean;
  signedIn(acc: string): boolean;
  onMerged(listener: MergedListener): Unsubscribe;
}
