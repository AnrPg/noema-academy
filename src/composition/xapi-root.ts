/**
 * The root of the lazy piece build/xapi.js (src/composition/xapi-piece.ts is its entry): the learning record of a subject as
 * xAPI 1.0.3 statements and its course as a cmi5 package (ADR 021, docs/INTERACTIVE_XAPI.md) — the xAPI / cmi5 adapter
 * (src/adapters/xapi), the archive writer over JSZip and the use case (src/features/study/application/learning-record.ts).
 * The app hands it the learning log, the clock and the loader of JSZip (src/composition/xapi-door.ts).
 * Old-code style (the subject menus call it through NoemaCore.xapi): values and exceptions.
 *
 *   record({ id, pack, chapters, accountId, site }) → Promise<{ name: '<id>.xapi.json', blob } | null>   (null: nothing recorded)
 *   course({ id, pack, chapters, site }) → Promise<{ name: '<id>.cmi5.zip', blob }>
 *   subjectRecord({ attempts, answers, pack, chapters, accountId, site, now }) → { name, file } | null
 *   subjectCmi5({ pack, chapters, site }) → { name, files: { 'cmi5.xml': xml } }   ·   zip(files) → Promise<Blob>
 *   statements(input, opts) → [statement] · exportFile(input, opts) → file · cmi5Package(course, opts) → { files, aus }
 *   validate(statement) → [problem] · validateAll(list) → [problem] · duration(ms) · uuid5(name, ns?) · sha1(bytes) → hex
 *   VERSION · VERBS · CMI5_CAT · MOVEON_CAT · CMI5_SESSION · EXT_BASE
 */
import { jszipArchive } from '../adapters/browser/jszip-archive.ts';
import { cmi5Package } from '../adapters/xapi/cmi5.ts';
import { CMI5_CAT, CMI5_SESSION, duration, EXT_BASE, MOVEON_CAT, VERBS, VERSION } from '../adapters/xapi/common.ts';
import { exportFile, statements } from '../adapters/xapi/statements.ts';
import { subjectCmi5, subjectRecord, xapiRecordFormat } from '../adapters/xapi/subject.ts';
import { hex, sha1, uuid5 } from '../adapters/xapi/uuid.ts';
import { validate, validateAll } from '../adapters/xapi/validate.ts';
import {
  learningRecordExport,
  type DownloadFile,
  type LearningRecordDeps,
  type RecordSubject,
} from '../features/study/application/learning-record.ts';
import type { Result } from '../kernel/result.ts';

export interface XapiPieceDeps {
  readonly log: LearningRecordDeps['log'];
  readonly clock: LearningRecordDeps['clock'];
  /** puts JSZip on the page (the file viewer's loader) */
  readonly jszip: () => Promise<void>;
}

const value = <T>(r: Result<T>): T => {
  if (r.ok) return r.value;
  throw r.error;
};
const blobOf = (f: DownloadFile): { name: string; blob: Blob } => ({
  name: f.name,
  blob: new Blob([f.bytes as BlobPart], { type: f.type }),
});

export function xapiPiece(d: XapiPieceDeps) {
  const archive = jszipArchive(d.jszip);
  const files = learningRecordExport({ log: d.log, format: xapiRecordFormat(), archive, clock: d.clock });
  return Object.freeze({
    VERSION,
    VERBS,
    CMI5_CAT,
    MOVEON_CAT,
    CMI5_SESSION,
    EXT_BASE,
    async record(s: RecordSubject) {
      const f = value(await files.record(s));
      return f && blobOf(f);
    },
    course: async (s: RecordSubject) => blobOf(value(await files.course(s))),
    statements: (...a: Parameters<typeof statements>) => value(statements(...a)),
    exportFile: (...a: Parameters<typeof exportFile>) => value(exportFile(...a)),
    cmi5Package,
    validate,
    validateAll,
    duration,
    uuid5,
    sha1: (b: Uint8Array) => hex(sha1(b)),
    subjectRecord: (...a: Parameters<typeof subjectRecord>) => value(subjectRecord(...a)),
    subjectCmi5,
    async zip(fs: Readonly<Record<string, string>>): Promise<Blob> {
      return new Blob([value(await archive.zip(fs)) as BlobPart], { type: 'application/zip' });
    },
  });
}
export type XapiPiece = ReturnType<typeof xapiPiece>;
