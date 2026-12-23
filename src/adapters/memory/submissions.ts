/**
 * SubmissionStore and FileGarbage in memory, as cloud/sql/institutions/014_submissions.sql: the generated row rules
 * (policyOf), the triggers (a submission only for an assignment published to the learner; handed in once; a part only
 * on the learner's open submission; a removed part's file waits in the garbage) and the worker's functions. Its tables
 * live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { SUBMISSIONS_BUCKET, type Submission, type SubmissionPart } from '../../contracts/submissions.ts';
import type { Assignment } from '../../contracts/assignments.ts';
import type { FileGarbage, SubmissionStore } from '../../ports/submissions.ts';

export interface SubmissionTables {
  assignments: Map<string, Assignment>;
  submissions: Map<string, Submission>;
  parts: SubmissionPart[];
  garbage: { id: number; bucket: string; path: string; at: number }[];
  garbageSeq: number;
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

/** Parts' rows that go: their files wait for the worker (the trigger inst.submission_part_gone). */
export function dropParts(t: SubmissionTables, gone: (p: SubmissionPart) => boolean, at: number): number {
  const out = t.parts.filter(gone);
  for (const p of out) t.garbage.push({ id: ++t.garbageSeq, bucket: SUBMISSIONS_BUCKET, path: p.path, at });
  t.parts = t.parts.filter(p => !gone(p));
  return out.length;
}

export function submissionsFor(db: { t: SubmissionTables }, f: RowFacts): SubmissionStore {
  const ps = policyOf('submissions');
  const pp = policyOf('submission_parts');
  const pa = policyOf('assignments');
  const row = (s: Submission) => ({ tenant_id: s.tenantId, class_id: s.classId, learner_id: s.learnerId, status: s.status });
  const prow = (p: SubmissionPart) => ({ tenant_id: p.tenantId, class_id: p.classId, learner_id: p.learnerId });
  const seen = (s: Submission | undefined): s is Submission => !!s && rowAllowed(ps.select, row(s), f);
  return {
    start(s) {
      if (!rowAllowed(ps.insert, row(s), f)) return refused('this submission');
      const a = db.t.assignments.get(s.assignmentId);
      const visible =
        !!a &&
        a.tenantId === s.tenantId &&
        a.classId === s.classId &&
        a.status === 'published' &&
        (a.learners === null || a.learners.includes(s.learnerId)) &&
        rowAllowed(
          pa.select,
          { tenant_id: a.tenantId, class_id: a.classId, status: a.status, learners: a.learners, created_by: a.createdBy },
          f,
        );
      if (!visible) return refused('a submission to this assignment');
      if ([...db.t.submissions.values()].some(x => x.assignmentId === s.assignmentId && x.learnerId === s.learnerId))
        return Promise.resolve(false);
      if (db.t.submissions.has(s.id)) return Promise.reject(new Error(`submission ${s.id} exists`));
      db.t.submissions.set(s.id, s);
      return Promise.resolve(true);
    },
    of(assignmentId, learnerId) {
      const s = [...db.t.submissions.values()].find(x => x.assignmentId === assignmentId && x.learnerId === learnerId);
      return Promise.resolve(seen(s) ? s : null);
    },
    get(id) {
      const s = db.t.submissions.get(id);
      return Promise.resolve(seen(s) ? s : null);
    },
    forAssignment(assignmentId) {
      return Promise.resolve(
        [...db.t.submissions.values()]
          .filter(x => x.assignmentId === assignmentId && seen(x))
          .sort((a, b) => (a.learnerId < b.learnerId ? -1 : 1)),
      );
    },
    handIn(s) {
      const was = db.t.submissions.get(s.id);
      // as row-level security: a row the person may not change is not found
      if (!seen(was) || ps.update === undefined || !rowAllowed(ps.update, row(was), f)) return Promise.resolve(false);
      if (!rowAllowed(ps.updateCheck ?? ps.update, row(s), f)) return refused('this hand-in');
      if (was.status === 'submitted') return Promise.resolve(false);
      db.t.submissions.set(s.id, { ...was, ...s, id: was.id, tenantId: was.tenantId, classId: was.classId, learnerId: was.learnerId });
      return Promise.resolve(true);
    },
    addPart(p) {
      if (!rowAllowed(pp.insert, prow(p), f)) return refused('this part');
      const s = db.t.submissions.get(p.submissionId);
      if (!s || s.tenantId !== p.tenantId || s.classId !== p.classId || s.learnerId !== p.learnerId || s.status !== 'started')
        return refused('a part of this submission');
      if (db.t.parts.some(x => x.id === p.id || x.path === p.path)) return Promise.reject(new Error(`part ${p.id} exists`));
      db.t.parts.push(p);
      return Promise.resolve();
    },
    parts(submissionId) {
      return Promise.resolve(
        db.t.parts
          .filter(p => p.submissionId === submissionId && rowAllowed(pp.select, prow(p), f))
          .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
      );
    },
    markUploaded(partId, at) {
      const i = db.t.parts.findIndex(p => p.id === partId);
      const p = db.t.parts[i];
      if (!p || pp.update === undefined || !rowAllowed(pp.update, prow(p), f)) return refused('this part');
      db.t.parts[i] = { ...p, status: 'uploaded', uploadedAt: at };
      return Promise.resolve();
    },
  };
}

/** The worker's side of the garbage (refused inside a person's unit of work, as the SQL functions). */
export function memoryFileGarbage(db: { t: SubmissionTables }): FileGarbage {
  return {
    take(limit) {
      return Promise.resolve(db.t.garbage.slice(0, Math.max(1, limit)).map(g => ({ id: g.id, path: g.path })));
    },
    done(ids) {
      db.t.garbage = db.t.garbage.filter(g => !ids.includes(g.id));
      return Promise.resolve();
    },
  };
}
