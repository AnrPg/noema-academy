/**
 * NoemaCore.xapi — the learning record of a subject as xAPI 1.0.3 statements and its course as a cmi5 package (ADR 021,
 * docs/INTERACTIVE_XAPI.md). The code is the lazy piece build/xapi.js (src/composition/xapi-root.ts), made with the app's
 * learning log, clock and the viewer's loader of JSZip:
 *
 *   NoemaCore.xapi.record({ id, pack, chapters, accountId, site }) → Promise<{ name, blob } | null>   (null: nothing recorded)
 *   NoemaCore.xapi.course({ id, pack, chapters, site }) → Promise<{ name, blob }>
 *   NoemaCore.xapi.load() → Promise<the piece> (statements, exportFile, cmi5Package, validate, validateAll, subjectRecord,
 *     subjectCmi5, zip, …: src/composition/xapi-root.ts); the subject menus (src/composition/study-area.ts, library-area.ts)
 *     call record and course
 */
import type { RecordSubject } from '../features/study/application/learning-record.ts';
import type { BridgeExtension } from './bridge.ts';
import { token } from './container.ts';
import { CLOCK, LEARNING } from './tokens.ts';
import { VIEWER_PIECE } from './viewer-door.ts';
import type { XapiPiece, XapiPieceDeps } from './xapi-root.ts';

/** Where build/xapi.js leaves its module (src/composition/xapi-piece.ts): the piece's factory. */
export const XAPI_PIECE_KEY = '__noemaXapiPiece';
/** the load of build/xapi.js (registered by the browser root, next to build/app.js) */
export const XAPI_PIECE = token<() => Promise<(d: XapiPieceDeps) => XapiPiece>>('xapi.piece', 'the load of build/xapi.js');

/** NoemaCore.xapi as the subject menus use it (src/composition/study-area.ts, library-area.ts) */
export interface XapiExport {
  record(s: RecordSubject): Promise<{ name: string; blob: Blob } | null>;
  course(s: RecordSubject): Promise<{ name: string; blob: Blob }>;
}

export const xapiBridge: BridgeExtension = {
  name: 'xapi',
  build: r => {
    let made: Promise<XapiPiece> | null = null;
    const load = (): Promise<XapiPiece> =>
      (made ??= r
        .get(XAPI_PIECE)()
        .then(make =>
          make({
            log: { xapi: subject => r.get(LEARNING).xapi(subject) },
            clock: r.get(CLOCK),
            jszip: async () => (await r.get(VIEWER_PIECE)()).jszip(),
          }),
        )
        .catch((e: unknown) => {
          made = null; // the next call tries again (offline before the piece was kept)
          throw e;
        }));
    return Object.freeze({
      load,
      record: async (s: RecordSubject) => (await load()).record(s),
      course: async (s: RecordSubject) => (await load()).course(s),
    });
  },
};
