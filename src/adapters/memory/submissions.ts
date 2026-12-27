/**
 * SubmissionStore and FileGarbage in memory, as cloud/sql/institutions/014_submissions.sql: the generated row rules
 * (policyOf), the triggers (a submission only for an assignment published to the learner; handed in once; a part only
 * on the learner's open submission; a removed part's file waits in the garbage) and the worker's functions. Its tables
 * live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  handInProblem,
  SUBMISSIONS_BUCKET,
  type Submission,
  type SubmissionPart,
  type SubmissionVersion,
} from '../../contracts/submissions.ts';
import type { Assignment, AssignmentVariant, Extension } from '../../contracts/assignments.ts';
import type { Group } from '../../contracts/groups.ts';
import type { FileGarbage, SubmissionStore } from '../../ports/submissions.ts';

export interface SubmissionTables {
  assignments: Map<string, Assignment>;
  submissions: Map<string, Submission>;
  parts: SubmissionPart[];
  groups: Group[];
  versions: SubmissionVersion[];
  variants: AssignmentVariant[];
  extensions: Extension[];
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
  const pv = policyOf('submission_versions');
  /** the members of a submission's group (null: a learner's own), as the triggers copy them onto its rows */
  const membersOf = (submissionId: string) => db.t.submissions.get(submissionId)?.members ?? null;
  const vrow = (v: { tenantId: string; classId: string; learnerId: string; reopenedBy: string; members: readonly string[] | null }) => ({
    tenant_id: v.tenantId,
    class_id: v.classId,
    learner_id: v.learnerId,
    reopened_by: v.reopenedBy,
    members: v.members,
  });
  const row = (s: Submission) => ({
    tenant_id: s.tenantId,
    class_id: s.classId,
    learner_id: s.learnerId,
    status: s.status,
    members: s.members,
  });
  const prow = (p: SubmissionPart) => ({
    tenant_id: p.tenantId,
    class_id: p.classId,
    learner_id: p.learnerId,
    members: membersOf(p.submissionId),
  });
  const isOf = (x: Submission, learnerId: string) => x.learnerId === learnerId || (x.members?.includes(learnerId) ?? false);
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
      // the trigger: in a group of the assignment, only as the group's
      const g = db.t.groups.find(x => x.assignmentId === s.assignmentId && x.members.includes(s.learnerId));
      const asGroup = g
        ? s.groupId === g.id && JSON.stringify(s.members) === JSON.stringify(g.members)
        : s.groupId === null && s.members === null;
      if (!asGroup) return refused('a submission outside its group');
      if (
        [...db.t.submissions.values()].some(
          x => x.assignmentId === s.assignmentId && (isOf(x, s.learnerId) || (s.groupId !== null && x.groupId === s.groupId)),
        )
      )
        return Promise.resolve(false);
      if (db.t.submissions.has(s.id)) return Promise.reject(new Error(`submission ${s.id} exists`));
      db.t.submissions.set(s.id, s);
      return Promise.resolve(true);
    },
    of(assignmentId, learnerId) {
      const s = [...db.t.submissions.values()].find(x => x.assignmentId === assignmentId && isOf(x, learnerId));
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
      // only the version that is open (the trigger: version and due time change only when a teacher asks again)
      if (s.version !== was.version) return Promise.resolve(false);
      const next: Submission = {
        ...was,
        ...s,
        id: was.id,
        tenantId: was.tenantId,
        classId: was.classId,
        learnerId: was.learnerId,
        version: was.version,
        dueAt: was.dueAt,
        startedAt: was.startedAt,
        members: was.members,
      };
      // the trigger inst.submission_handin_check: believable times, lateness at least the policy's
      const a = db.t.assignments.get(was.assignmentId);
      const problem =
        a &&
        handInProblem(
          next,
          a,
          db.t.extensions.filter(x => x.assignmentId === a.id),
          db.t.variants.filter(v => v.assignmentId === a.id),
        );
      if (problem) return Promise.reject(new Error(`a hand-in's ${problem} does not hold`));
      db.t.submissions.set(s.id, next);
      return Promise.resolve(true);
    },
    addPart(p) {
      if (!rowAllowed(pp.insert, prow(p), f)) return refused('this part');
      const s = db.t.submissions.get(p.submissionId);
      if (
        !s ||
        s.tenantId !== p.tenantId ||
        s.classId !== p.classId ||
        !isOf(s, p.learnerId) ||
        s.status !== 'started' ||
        s.version !== p.version
      )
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
    partsOf(submissionIds) {
      const ids = new Set(submissionIds);
      return Promise.resolve(
        db.t.parts
          .filter(p => ids.has(p.submissionId) && rowAllowed(pp.select, prow(p), f))
          .sort((a, b) =>
            a.submissionId < b.submissionId
              ? -1
              : a.submissionId > b.submissionId
                ? 1
                : a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1),
          ),
      );
    },
    markUploaded(partId, at) {
      const i = db.t.parts.findIndex(p => p.id === partId);
      const p = db.t.parts[i];
      if (!p || pp.update === undefined || !rowAllowed(pp.update, prow(p), f)) return refused('this part');
      db.t.parts[i] = { ...p, status: 'uploaded', uploadedAt: at };
      return Promise.resolve();
    },
    reopen(r) {
      const s = r.submission;
      const was = db.t.submissions.get(s.id);
      // a submission the person does not see, or no longer at the version handed in, is not found
      if (!seen(was) || was.status !== 'submitted' || was.version !== s.version) return Promise.resolve(null);
      if (!rowAllowed(pv.insert, vrow({ ...was, reopenedBy: r.by }), f)) return refused('asking for this work again');
      db.t.versions.push({
        submissionId: was.id,
        version: was.version,
        clientKey: was.clientKey,
        text: was.text,
        results: was.results,
        receivedAt: was.receivedAt,
        deviceAt: was.deviceAt,
        submittedAt: was.submittedAt,
        timeSource: was.timeSource,
        offline: was.offline,
        late: was.late,
        penalty: was.penalty,
        dueAt: was.dueAt,
        reopenedBy: r.by,
        reopenedAt: r.at,
        reason: r.reason,
        nextDueAt: r.nextDueAt,
      });
      db.t.submissions.set(was.id, {
        ...was,
        status: 'started',
        version: was.version + 1,
        dueAt: r.nextDueAt,
        clientKey: null,
        text: '',
        results: [],
        receivedAt: null,
        deviceAt: null,
        submittedAt: null,
        timeSource: null,
        offline: false,
        late: false,
        penalty: 0,
      });
      return Promise.resolve(was.version + 1);
    },
    versions(submissionId) {
      const s = db.t.submissions.get(submissionId);
      if (!s) return Promise.resolve([]);
      return Promise.resolve(
        db.t.versions
          .filter(v => v.submissionId === submissionId && rowAllowed(pv.select, vrow({ ...s, reopenedBy: v.reopenedBy }), f))
          .sort((a, b) => a.version - b.version),
      );
    },
  };
}

/** The worker's side of the garbage (refused inside a person's unit of work, as the SQL functions). */
export function memoryFileGarbage(db: { t: SubmissionTables & { branding?: Map<string, { readonly logo: string | null }> } }): FileGarbage {
  return {
    take(limit) {
      // as inst.take_file_garbage: a logo a branding shows is struck off; a file waits until its time
      const shown = new Set([...(db.t.branding?.values() ?? [])].map(b => b.logo));
      db.t.garbage = db.t.garbage.filter(g => g.bucket !== 'branding' || !shown.has(`vault:branding/${g.path}`));
      const now = Date.now();
      return Promise.resolve(
        db.t.garbage
          .filter(g => g.bucket !== 'branding' || g.at <= now)
          .slice(0, Math.max(1, limit))
          .map(g => ({ id: g.id, bucket: g.bucket, path: g.path })),
      );
    },
    done(ids) {
      db.t.garbage = db.t.garbage.filter(g => !ids.includes(g.id));
      return Promise.resolve();
    },
  };
}
