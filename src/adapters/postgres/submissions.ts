/**
 * SubmissionStore over cloud/sql/institutions/014_submissions.sql (plan A1-ASG, part 2), in the tenancy transaction
 * (row-level security and the triggers decide), and the worker's FileGarbage over its definer functions. Statements are
 * parameterised.
 */
import type { ItemResult, PartKind, Submission, SubmissionPart, SubmissionVersion } from '../../contracts/submissions.ts';
import type { FileGarbage, SubmissionStore } from '../../ports/submissions.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface SubmissionRow {
  id: string;
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  learner_id: string;
  status: Submission['status'];
  started_at: number | string;
  client_key: string | null;
  text: string;
  results: ItemResult[];
  received_at: number | string | null;
  device_at: number | string | null;
  submitted_at: number | string | null;
  time_source: Submission['timeSource'];
  offline: boolean;
  late: boolean;
  penalty: number;
  version: number;
  due_at: number | string | null;
  group_id: string | null;
  members: string[] | null;
}
const n = (v: number | string | null): number | null => (v === null ? null : Number(v));
const submissionOf = (r: SubmissionRow): Submission => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  learnerId: r.learner_id,
  status: r.status,
  startedAt: Number(r.started_at),
  clientKey: r.client_key,
  text: r.text,
  results: r.results,
  receivedAt: n(r.received_at),
  deviceAt: n(r.device_at),
  submittedAt: n(r.submitted_at),
  timeSource: r.time_source,
  offline: r.offline,
  late: r.late,
  penalty: r.penalty,
  version: r.version,
  dueAt: n(r.due_at),
  groupId: r.group_id,
  members: r.members,
});
const SUBMISSION =
  'id, tenant_id, class_id, assignment_id, learner_id, status, started_at, client_key, text, results, received_at, device_at, submitted_at, time_source, offline, late, penalty, version, due_at, group_id, members';

interface VersionRow {
  submission_id: string;
  version: number;
  client_key: string | null;
  text: string;
  results: ItemResult[];
  received_at: number | string | null;
  device_at: number | string | null;
  submitted_at: number | string | null;
  time_source: Submission['timeSource'];
  offline: boolean;
  late: boolean;
  penalty: number;
  due_at: number | string | null;
  reopened_by: string;
  reopened_at: number | string;
  reason: string;
  next_due_at: number | string | null;
}
const versionOf = (r: VersionRow): SubmissionVersion => ({
  submissionId: r.submission_id,
  version: r.version,
  clientKey: r.client_key,
  text: r.text,
  results: r.results,
  receivedAt: n(r.received_at),
  deviceAt: n(r.device_at),
  submittedAt: n(r.submitted_at),
  timeSource: r.time_source,
  offline: r.offline,
  late: r.late,
  penalty: r.penalty,
  dueAt: n(r.due_at),
  reopenedBy: r.reopened_by,
  reopenedAt: Number(r.reopened_at),
  reason: r.reason,
  nextDueAt: n(r.next_due_at),
});
const VERSION =
  'submission_id, version, client_key, text, results, received_at, device_at, submitted_at, time_source, offline, late, penalty, due_at, reopened_by, reopened_at, reason, next_due_at';

interface PartRow {
  id: string;
  tenant_id: string;
  class_id: string;
  submission_id: string;
  learner_id: string;
  kind: PartKind;
  name: string;
  mime: string;
  size: number | string;
  path: string;
  status: SubmissionPart['status'];
  created_at: number | string;
  uploaded_at: number | string | null;
  version: number;
}
const partOf = (r: PartRow): SubmissionPart => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  submissionId: r.submission_id,
  learnerId: r.learner_id,
  kind: r.kind,
  name: r.name,
  mime: r.mime,
  size: Number(r.size),
  path: r.path,
  status: r.status,
  createdAt: Number(r.created_at),
  uploadedAt: n(r.uploaded_at),
  version: r.version,
});
const PART = 'id, tenant_id, class_id, submission_id, learner_id, kind, name, mime, size, path, status, created_at, uploaded_at, version';

export function pgSubmissionStore(tx: SqlClient): SubmissionStore {
  return {
    async start(s) {
      // the learner may not see a submission someone else made, so a second start is told apart by the unique key
      // (a group's: by the group, which every member sees)
      const was = await tx.query<{ id: string }>(
        'select id from inst.submissions where assignment_id = $1 and (learner_id = $2 or $2 = any (members) or group_id = $3)',
        [s.assignmentId, s.learnerId, s.groupId],
      );
      if (was.length) return false;
      // two starts at once (a double tap, the outbox retrying while the screen calls): the later one meets the unique
      // key and starts nothing (phase-2 review S2-06), instead of failing
      const made = await tx.query<{ id: string }>(
        `insert into inst.submissions (id, tenant_id, class_id, assignment_id, learner_id, status, started_at, group_id, members)
         values ($1, $2, $3, $4, $5, 'started', $6, $7, (select array_agg(v) from jsonb_array_elements_text(($8::text)::jsonb) v))
         on conflict do nothing returning id`,
        [
          s.id,
          s.tenantId,
          s.classId,
          s.assignmentId,
          s.learnerId,
          s.startedAt,
          s.groupId,
          s.members === null ? null : JSON.stringify(s.members),
        ],
      );
      return made.length === 1;
    },
    async of(assignmentId, learnerId) {
      const rows = await tx.query<SubmissionRow>(
        `select ${SUBMISSION} from inst.submissions where assignment_id = $1 and (learner_id = $2 or $2 = any (members))`,
        [assignmentId, learnerId],
      );
      return rows[0] ? submissionOf(rows[0]) : null;
    },
    async get(id) {
      const rows = await tx.query<SubmissionRow>(`select ${SUBMISSION} from inst.submissions where id = $1`, [id]);
      return rows[0] ? submissionOf(rows[0]) : null;
    },
    async forAssignment(assignmentId) {
      const rows = await tx.query<SubmissionRow>(
        `select ${SUBMISSION} from inst.submissions where assignment_id = $1 order by learner_id`,
        [assignmentId],
      );
      return rows.map(submissionOf);
    },
    async handIn(s) {
      const rows = await tx.query<{ id: string }>(
        `update inst.submissions
            set status = 'submitted', client_key = $2, text = $3, results = ($4::text)::jsonb, received_at = $5, device_at = $6,
                submitted_at = $7, time_source = $8, offline = $9, late = $10, penalty = $11
          where id = $1 and status = 'started' and version = $12 returning id`,
        [
          s.id,
          s.clientKey,
          s.text,
          JSON.stringify(s.results),
          s.receivedAt,
          s.deviceAt,
          s.submittedAt,
          s.timeSource,
          s.offline,
          s.late,
          s.penalty,
          s.version,
        ],
      );
      return rows.length === 1;
    },
    async addPart(p) {
      await tx.query(`insert into inst.submission_parts (${PART}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`, [
        p.id,
        p.tenantId,
        p.classId,
        p.submissionId,
        p.learnerId,
        p.kind,
        p.name,
        p.mime,
        p.size,
        p.path,
        p.status,
        p.createdAt,
        p.uploadedAt,
        p.version,
      ]);
    },
    async parts(submissionId) {
      const rows = await tx.query<PartRow>(`select ${PART} from inst.submission_parts where submission_id = $1 order by created_at, id`, [
        submissionId,
      ]);
      return rows.map(partOf);
    },
    async partsOf(submissionIds) {
      if (!submissionIds.length) return [];
      const rows = await tx.query<PartRow>(
        `select ${PART} from inst.submission_parts where submission_id = any ($1::text[]) order by submission_id, created_at, id`,
        [[...submissionIds]],
      );
      return rows.map(partOf);
    },
    async markUploaded(partId, at) {
      const rows = await tx.query<{ id: string }>(
        "update inst.submission_parts set status = 'uploaded', uploaded_at = $2 where id = $1 returning id",
        [partId, at],
      );
      if (rows.length !== 1) throw new Error(`part ${partId} not changed`);
    },
    async reopen(r) {
      const s = r.submission;
      // the trigger copies the version handed in and opens the next; a version no longer handed in is refused there,
      // so it is looked for first (row-level security: the teacher reads the class's submissions)
      const now = await tx.query<{ version: number }>("select version from inst.submissions where id = $1 and status = 'submitted'", [
        s.id,
      ]);
      if (now[0]?.version !== s.version) return null;
      await tx.query(
        `insert into inst.submission_versions (submission_id, version, tenant_id, class_id, learner_id, reopened_by, reopened_at, reason, next_due_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [s.id, s.version, s.tenantId, s.classId, s.learnerId, r.by, r.at, r.reason, r.nextDueAt],
      );
      return s.version + 1;
    },
    async versions(submissionId) {
      const rows = await tx.query<VersionRow>(`select ${VERSION} from inst.submission_versions where submission_id = $1 order by version`, [
        submissionId,
      ]);
      return rows.map(versionOf);
    },
  };
}

export function pgFileGarbage(sql: SqlClient): FileGarbage {
  return {
    async take(limit) {
      const rows = await sql.query<{ id: number | string; bucket: string; path: string }>(
        'select id, bucket, path from inst.take_file_garbage($1)',
        [limit],
      );
      return rows.map(r => ({ id: Number(r.id), bucket: r.bucket, path: r.path }));
    },
    async done(ids) {
      if (ids.length) await sql.query('select inst.file_garbage_done(($1::text)::bigint[])', [`{${ids.map(String).join(',')}}`]);
    },
  };
}
