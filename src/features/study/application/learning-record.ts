/**
 * The learning record of a subject as files to download (ADR 021, docs/INTERACTIVE_XAPI.md): the record of its attempts and
 * answers from the learning log, in the format of the LearningRecordFormat port (xAPI 1.0.3), and its course as an LMS
 * package (cmi5) zipped by the ArchiveWriter port. Nothing is sent anywhere; the actor is the account id, never an e-mail.
 */
import { ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { ArchiveWriter, LearningRecordFormat, RecordChapter, RecordPack } from '../../../ports/learning-record.ts';
import type { XapiInput } from '../domain/events/xapi.ts';

export interface LearningRecordDeps {
  /** what the record of a subject reads from the learning log (LearningLog.xapi) */
  readonly log: { xapi(subject: string): AsyncResult<XapiInput> };
  readonly format: LearningRecordFormat;
  readonly archive: ArchiveWriter;
  readonly clock: Clock;
}
/** the subject: its id in the log, the pack's own subject (title, language) and chapters, the account, the site */
export interface RecordSubject {
  readonly id: string;
  readonly pack?: RecordPack | undefined;
  readonly chapters?: readonly RecordChapter[] | undefined;
  readonly accountId: string;
  readonly site?: string | undefined;
}
/** a file to download */
export interface DownloadFile {
  readonly name: string;
  readonly type: string;
  readonly bytes: Uint8Array;
}

export interface LearningRecordExport {
  /** the record (<id>.xapi.json); null: nothing recorded yet */
  record(s: RecordSubject): AsyncResult<DownloadFile | null>;
  /** the course package (<id>.cmi5.zip) */
  course(s: RecordSubject): AsyncResult<DownloadFile>;
}

const packOf = (s: RecordSubject): RecordPack => ({ ...s.pack, id: s.pack?.id ?? s.id });

export function learningRecordExport(d: LearningRecordDeps): LearningRecordExport {
  return Object.freeze({
    async record(s: RecordSubject): AsyncResult<DownloadFile | null> {
      const input = await d.log.xapi(s.id);
      if (!input.ok) return input;
      const r: Result<{ name: string; file: unknown } | null> = d.format.record({
        ...input.value,
        pack: packOf(s),
        chapters: s.chapters ?? [],
        accountId: s.accountId,
        site: s.site,
        now: d.clock.now(),
      });
      if (!r.ok || !r.value) return r.ok ? ok(null) : r;
      return ok({ name: r.value.name, type: 'application/json', bytes: new TextEncoder().encode(JSON.stringify(r.value.file, null, 1)) });
    },
    async course(s: RecordSubject): AsyncResult<DownloadFile> {
      const p = d.format.course({ pack: packOf(s), chapters: s.chapters ?? [], site: s.site });
      const z = await d.archive.zip(p.files);
      return z.ok ? ok({ name: p.name, type: 'application/zip', bytes: z.value }) : z;
    },
  });
}
