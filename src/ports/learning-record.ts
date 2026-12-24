/**
 * The learning record's ports (ADR 021): a subject's record as a file in an interoperability standard (the xAPI statements of
 * its attempts and answers, src/adapters/xapi) and its course as an LMS package (cmi5), and the archive writer that zips a
 * package. The inputs are the learning log's own words (src/features/study/domain/events/xapi.ts); the formats stop at
 * the adapter.
 */
import type { AsyncResult, Result } from '../kernel/result.ts';

/** one attempt at an interactive exercise, in its last version (the learning log's activity.attempted) */
export interface RecordAttempt {
  readonly exercise: string;
  readonly id?: string | undefined;
  readonly seed?: unknown;
  readonly t?: number | undefined;
  readonly t0?: number | undefined;
  readonly hints?: number | undefined;
  /** what the exercise reported: { score (0–1), passed, detail?, checks?: [{label, ok}], t? } (an attempt without a score has no outcome) */
  readonly result?: { readonly [k: string]: unknown } | null | undefined;
  /** what happened during the attempt: [{ t, name, data? }] (an entry without a name is left out) */
  readonly events?: readonly { readonly [k: string]: unknown }[] | undefined;
}
/** one answer to an ordinary exercise (n / okCount: one entry that stands for several, counted before the learning log) */
export interface RecordAnswer {
  readonly id: string;
  readonly exercise: string;
  readonly ok: boolean;
  readonly t?: number | undefined;
  readonly conf?: string | undefined;
  readonly n?: number | undefined;
  readonly okCount?: number | undefined;
  readonly ms?: number | undefined;
  readonly hints?: number | undefined;
}
/** what the record says of the subject: its id, title, description and language */
export interface RecordPack {
  readonly id?: string | undefined;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly language?: string | undefined;
}
export interface RecordExercise {
  readonly id: string;
  readonly type?: string | undefined;
  readonly q?: string | undefined;
}
export interface RecordChapter {
  readonly id: string;
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly mantra?: string | undefined;
  readonly exercises?: readonly RecordExercise[] | undefined;
}

export interface SubjectRecordInput {
  readonly attempts?: readonly RecordAttempt[] | undefined;
  readonly answers?: readonly RecordAnswer[] | undefined;
  readonly pack?: RecordPack | undefined;
  readonly chapters?: readonly RecordChapter[] | undefined;
  /** the actor: the account id at the site, never an e-mail */
  readonly accountId?: string | number | undefined;
  /** the site the activities live on (https://noema-academy.com when left out) */
  readonly site?: string | undefined;
  readonly now?: number | undefined;
}
export interface SubjectCourseInput {
  readonly pack?: RecordPack | undefined;
  readonly chapters?: readonly RecordChapter[] | undefined;
  readonly site?: string | undefined;
}

/** a file of the record: its name and its JSON value */
export interface RecordFile {
  readonly name: string;
  readonly file: unknown;
}
/** a package: its name and its files {path: text}, zipped by an ArchiveWriter */
export interface CoursePackage {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
}

export interface LearningRecordFormat {
  /** the subject's record; null when nothing is recorded */
  record(input: SubjectRecordInput): Result<RecordFile | null>;
  /** the subject's course as a package for an LMS */
  course(input: SubjectCourseInput): CoursePackage;
}

export interface ArchiveWriter {
  /** files {path: text} → the bytes of a .zip; err files.no_writer when no writer can be loaded */
  zip(files: Readonly<Record<string, string>>): AsyncResult<Uint8Array>;
}
