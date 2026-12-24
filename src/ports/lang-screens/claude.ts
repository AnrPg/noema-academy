/**
 * ✨ THROUGH CLAUDE — what the course's Claude screens read and do (docs/LANGUAGES.md §7.4, §8, §10.1, §10.2): the task
 * queue of the open course (#/claude, and its home while an account course has no core yet), the refill card and the
 * comparison table under a grammar page, the languages a package added (the course settings), and the ✨ new language
 * course dialog. The storage and the runs are the languages feature's course jobs
 * (src/features/languages/application/course-jobs.ts); the models are built over the open course by the legacy adapter
 * (src/adapters/lang-legacy/claude.ts).
 */
import type { LangLogLine, LangTaskError, NewCourseOptions, PasteResult } from '../lang-courses.ts';
import type { ViewAct } from './views.ts';

export type { NewCourseOptions, PasteResult } from '../lang-courses.ts';

/** A language as the Claude screens name it. */
export interface ClaudeLang {
  readonly code: string;
  readonly flag: string;
  readonly label: string;
}

/** A task waiting in the queue. */
export interface ClaudeTaskRow {
  readonly id: string;
  /** core | node | function | compare | refill (other kinds: the kind as stored) */
  readonly kind: string;
  readonly night: boolean;
  /** a scheduled run of the Claude app is writing it */
  readonly claimed: boolean;
}

/** A task that left the queue (done or refused). */
export interface ClaudePastTask {
  readonly id: string;
  readonly status: string;
  readonly error: string | null;
  readonly errorInfo: LangTaskError | null;
}

/** The queue page of the open course (#/claude). */
export interface ClaudeQueueModel {
  readonly courseId: string;
  /** a course made through Claude (its content is the learner's own), else a library course with refills */
  readonly account: boolean;
  /** null: nothing was ever queued for this course */
  readonly work: {
    readonly queued: number;
    readonly claimed: number;
    readonly done: number;
    readonly refused: number;
  } | null;
  /** an account course: what is still to write (null: the core is not written yet) */
  readonly needs: { readonly nodes: number; readonly functions: number; readonly compare: number } | null;
  /** the core of an account course is still to write */
  readonly coreMissing: boolean;
  readonly hasKey: boolean;
  readonly signedIn: boolean;
  readonly open: readonly ClaudeTaskRow[];
  /** the last twelve that left the queue, newest first */
  readonly past: readonly ClaudePastTask[];
  /** what Claude wrote, newest first (fifteen) */
  readonly log: readonly LangLogLine[];
}

/** The refill card (and the comparison table) under a grammar page. */
export interface ClaudeRefillModel {
  /** ⇄ the comparison Claude wrote, in the languages studied (two at least) */
  readonly compare: {
    readonly title: string;
    readonly langs: readonly (ClaudeLang & { readonly dir: string })[];
    readonly rows: readonly { readonly aspect: string; readonly cells: Readonly<Record<string, string>> }[];
  } | null;
  /** how many sentences fit the learner's words, and ✨ more (null: a language a package added has no refills yet) */
  readonly card: {
    readonly state: 'ready' | 'thin' | 'locked' | 'absent';
    readonly sentences: number;
    /** the lessons that unlock it (titles, two at most) */
    readonly lockedBy: readonly string[];
    /** a refill of it waits in the queue (its task id) */
    readonly queued: string | null;
  } | null;
}

/** A language a package added to the course (§10.2). */
export interface ClaudeAddedLang extends ClaudeLang {
  /** its name as the package gives it */
  readonly name: string;
  /** the day the package was made (YYYY-MM-DD) or null */
  readonly built: string | null;
}

/** The screens' port of the open course's Claude work. */
export interface ClaudePort {
  /** an account course whose core is not written yet: nothing to learn, its home is the queue */
  waitsForCore(): boolean;
  queue(): ClaudeQueueModel;
  /** 🧱 one node per language, the next of each */
  queueNext(): void;
  /** 🌙 every unwritten node and realization → how many were queued */
  queueNight(): number;
  /** ⇄ every comparison still to write */
  queueCompare(): void;
  /** ▶ the queue with the key on this device, until it is empty or the signal stops it */
  runAll(onLog: (line: string) => void, signal: AbortSignal): Promise<void>;
  /** ▶ one task with the key → its log line */
  runTask(id: string, onLog: (line: string) => void): Promise<string>;
  copyTask(id: string): Promise<string>;
  paste(id: string, text: string): Promise<PasteResult>;
  /** 🔄 the Claude app's answers → how many were merged */
  fetch(): Promise<number>;
  /** 💬 the message for the Claude app (the next tasks, five at most) */
  message(): string;
  /** ⬇️ the account course as a file */
  courseFile(): { readonly name: string; readonly json: string };

  refill(fn: string, code: string | null): ClaudeRefillModel | null;
  /** a foreign run of a comparison cell, its words linked (45_grammar.js wordsIn: nodes another group still draws) */
  cellWords(code: string, text: string): readonly (string | Node)[];
  /** ✨ more sentences with the learner's words → the queued task's id */
  askMore(fn: string, code: string | null): string;

  added(): readonly ClaudeAddedLang[];
  /** asks, removes the language a package added, opens the course again without it */
  removeAdded(code: string): Promise<void>;
  /** a language a package added becomes active once (the course runtime calls it when a course opens) */
  activateAdded(): void;

  /** the course is drawn again (after a change) */
  redraw(): void;
  go(hash: string): void;
  /** a view's actions for the frame's ⋮ */
  menu(acts: readonly ViewAct[]): void;
  toast(message: string): void;
}

/** The ✨ new language course dialog (from the Languages tab, the 🌍 overlay): no course needs to be open. */
export interface NewCoursePort {
  /** the languages offered as chips */
  langs(): readonly ClaudeLang[];
  /** a language typed by its code (in the "more" field) */
  lang(code: string): ClaudeLang;
  /** a language's name in the interface language (for a label) */
  langName(code: string): string;
  /** the explanation languages (code, endonym) */
  explain(): readonly (readonly [string, string])[];
  hasKey(): boolean;
  /** creates the course and, with the key, writes its core → the record ({ id, title }) and its message for the Claude app */
  create(
    o: NewCourseOptions,
    onLog: (line: string) => void,
  ): Promise<{ readonly id: string; readonly title: string; readonly languages: readonly string[]; readonly message: string }>;
  /** the brief for Claude in Cowork (a course of the shared library) */
  coworkBrief(o: NewCourseOptions): string;
}
