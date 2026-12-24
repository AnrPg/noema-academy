/**
 * One subject as the app exports it (the subject's ⋮ and the shell's "My subjects" ⋮): its learning record as xAPI statements
 * and its course as a cmi5 package, the same ids and AUs either way. The LearningRecordFormat adapter of xAPI / cmi5 (ADR 021).
 */
/* i18n-ignore-start */ // file names and IRIs, not text for learners
import { ok, type Result } from '../../kernel/result.ts';
import type {
  CoursePackage,
  LearningRecordFormat,
  RecordFile,
  SubjectCourseInput,
  SubjectRecordInput,
} from '../../ports/learning-record.ts';
import { cmi5Package } from './cmi5.ts';
import { list, SITE } from './common.ts';
import { exportFile } from './statements.ts';

const siteOf = (s: unknown): string => (typeof s === 'string' && s ? s : SITE).replace(/\/+$/, '') + '/';
const baseOf = (site: string, id: unknown): string => site + 'xapi/' + encodeURIComponent(String(id)) + '/';

/** the learner's record of one subject: its activity attempts and answers; the actor is the account id, never an e-mail; null: nothing recorded */
export function subjectRecord(input: SubjectRecordInput = {}): Result<RecordFile | null> {
  const attempts = list(input.attempts),
    answers = list(input.answers);
  if (!attempts.length && !answers.length) return ok(null);
  const S = siteOf(input.site),
    p = input.pack ?? {};
  const file = exportFile(
    { attempts, answers, pack: { id: p.id, title: p.title, language: p.language }, chapters: input.chapters ?? [] },
    {
      actor: { account: { homePage: S, name: String(input.accountId) } },
      activityBase: baseOf(S, p.id),
      registrationSeed: [String(input.accountId), p.id],
      now: input.now,
    },
  );
  return file.ok ? ok({ name: String(p.id) + '.xapi.json', file: file.value }) : file;
}

/** the subject as a cmi5 course for an LMS: cmi5.xml (one AU per chapter; the AUs open the chapters on the site), zipped by the caller */
export function subjectCmi5(input: SubjectCourseInput = {}): CoursePackage {
  const S = siteOf(input.site),
    p = input.pack ?? {};
  const course = {
    id: p.id,
    subject: { id: p.id, title: p.title, description: p.description, language: p.language },
    chapters: input.chapters ?? [],
  };
  return {
    name: String(p.id) + '.cmi5.zip',
    files: cmi5Package(course, { activityBase: baseOf(S, p.id), launchBase: S, locale: p.language }).files,
  };
}

/** the LearningRecordFormat of xAPI 1.0.3 (the record) and cmi5 (the course) */
export function xapiRecordFormat(): LearningRecordFormat {
  return Object.freeze({ record: subjectRecord, course: subjectCmi5 });
}
/* i18n-ignore-end */
