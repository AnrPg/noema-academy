/**
 * The ArchiveWriter over JSZip (src/ports/learning-record.ts): the library the file viewer loads on demand
 * (engine/vendor/viewer/jszip.min.js, src/adapters/browser/viewer-libs.ts), which the package export uses too.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import type { ArchiveWriter } from '../../ports/learning-record.ts';

interface JSZipWriter {
  file(path: string, text: string): unknown;
  generateAsync(o: { type: 'uint8array'; mimeType: string }): Promise<Uint8Array>;
}
type JSZipCtor = new () => JSZipWriter;
const lib = (): JSZipCtor | undefined => (globalThis as { JSZip?: JSZipCtor }).JSZip;
// English .message of err.files.no_writer (the catalog's text is what the learner reads)
const NO_WRITER = 'The package writer is not available.'; // i18n-ignore

/** load: puts JSZip on the page (the viewer's loader) */
export function jszipArchive(load: () => Promise<void>): ArchiveWriter {
  return Object.freeze({
    async zip(files: Readonly<Record<string, string>>) {
      let cause: unknown;
      if (!lib())
        await load().catch((e: unknown) => {
          cause = e; // the library did not load: the error below carries why
        });
      const Z = lib();
      if (!Z) return err(new NoemaError('files.no_writer', NO_WRITER, cause === undefined ? {} : { cause }));
      try {
        const z = new Z();
        for (const [p, t] of Object.entries(files)) z.file(p, t);
        return ok(await z.generateAsync({ type: 'uint8array', mimeType: 'application/zip' }));
      } catch (e) {
        return err(NoemaError.from(e));
      }
    },
  });
}
