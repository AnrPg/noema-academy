/**
 * A subject's ⋮ › Export learning record (xAPI) and Course package for an LMS (cmi5): this subject's activity attempts and
 * answers as an xAPI 1.0.3 file, and its chapters as a cmi5 course structure in a .zip whose AUs open the chapters on the
 * site, with the same ids as the record (docs/INTERACTIVE_XAPI.md). Nothing is sent anywhere; the actor is the account id,
 * never an e-mail. The pack's own subject (title, language) goes with the pack's own chapters, never the name translated
 * for the interface.
 */

/** The writer of the files (NoemaXAPI, engine/src/43_xapi.js). */
export interface XapiWriter {
  subjectRecord(o: {
    attempts: unknown;
    answers: unknown;
    pack: unknown;
    chapters: unknown;
    accountId: string;
    site: string | undefined;
    now: number;
  }): { name: string; file: unknown } | null;
  subjectCmi5(o: { pack: unknown; chapters: unknown; site: string | undefined }): { name: string; files: unknown };
  zip(files: unknown): Promise<Blob>;
}
export interface RecordDeps {
  /** null: the page has no writer (the ⋮ does not offer the exports) */
  writer(): XapiWriter | null;
  /** the subject's attempts and answers in the learning log */
  attempts(subject: string): Promise<{ attempts: unknown; answers: unknown }>;
  readonly site: string | undefined;
  now(): number;
}
/** What to export: the pack's subject and chapters. */
export interface RecordSubject {
  readonly id: string;
  readonly pack: unknown;
  readonly chapters: unknown;
  readonly account: string;
}
export type RecordFile = { readonly name: string; readonly blob: Blob } | null;

/** The xAPI record of a subject (null: nothing to export yet). Rejects when the log cannot be read. */
export async function xapiRecord(d: RecordDeps, s: RecordSubject): Promise<RecordFile> {
  const W = d.writer();
  if (!W) return null;
  const { attempts, answers } = await d.attempts(s.id);
  const r = W.subjectRecord({ attempts, answers, pack: s.pack, chapters: s.chapters, accountId: s.account, site: d.site, now: d.now() });
  return r ? { name: r.name, blob: new Blob([JSON.stringify(r.file, null, 1)], { type: 'application/json' }) } : null;
}
/** The cmi5 course package of a subject. */
export async function cmi5Package(d: RecordDeps, s: Omit<RecordSubject, 'account'>): Promise<RecordFile> {
  const W = d.writer();
  if (!W) return null;
  const r = W.subjectCmi5({ pack: s.pack, chapters: s.chapters, site: d.site });
  return { name: r.name, blob: await W.zip(r.files) };
}
