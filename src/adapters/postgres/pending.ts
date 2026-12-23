/**
 * PendingWorkStore over cloud/sql/institutions/023_pending.sql (plan A1-BOARD, docs/adr/046), in the tenancy
 * transaction: inst.pending_work runs as the person (row-level security decides), inst.pending_ward_work answers a
 * guardian about their ward. Statements are parameterised; lists travel as text[].
 */
import type { LatePolicy } from '../../contracts/assignments.ts';
import type { WorkFact, WorkStatus } from '../../contracts/pending.ts';
import type { PendingWorkStore } from '../../ports/pending.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface WorkRow {
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  title: string;
  learner_id: string;
  due_at: number | string | null;
  late_policy: LatePolicy;
  submission_id: string | null;
  group_id: string | null;
  status: WorkStatus;
  version: number | string;
  submitted_at: number | string | null;
  late: boolean;
  graded_version: number | string | null;
}
const workOf = (r: WorkRow): WorkFact => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  title: r.title,
  learnerId: r.learner_id,
  dueAt: r.due_at === null ? null : Number(r.due_at),
  latePolicy: r.late_policy,
  submissionId: r.submission_id,
  groupId: r.group_id,
  status: r.status,
  version: Number(r.version),
  submittedAt: r.submitted_at === null ? null : Number(r.submitted_at),
  late: r.late,
  gradedVersion: r.graded_version === null ? null : Number(r.graded_version),
});

interface ReviewRow {
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  title: string;
  id: string;
  assigned_at: number | string;
}

export function pgPendingStore(tx: SqlClient): PendingWorkStore {
  return {
    async work(scope) {
      const rows = await tx.query<WorkRow>('select * from inst.pending_work($1, $2::text[], $3)', [
        scope.tenantId,
        scope.classIds === null ? null : [...scope.classIds],
        scope.learnerId,
      ]);
      return rows.map(workOf);
    },
    async wardWork(tenantId, learnerId) {
      const rows = await tx.query<WorkRow>('select * from inst.pending_ward_work($1, $2)', [tenantId, learnerId]);
      return rows.map(workOf);
    },
    async reviewsToWrite(tenantId) {
      const rows = await tx.query<ReviewRow>(
        // the assignment's title, when the reviewer may read the assignment (a review may come from work they were not given)
        `select r.tenant_id, r.class_id, r.assignment_id, coalesce(a.title, '') as title, r.id, r.assigned_at
           from inst.peer_reviews r left join inst.assignments a on a.id = r.assignment_id
          where r.tenant_id = $1 and r.reviewer_id = inst.current_person() and r.status = 'assigned'
          order by r.assigned_at, r.id`,
        [tenantId],
      );
      return rows.map(r => ({
        tenantId: r.tenant_id,
        classId: r.class_id,
        assignmentId: r.assignment_id,
        title: r.title,
        reviewId: r.id,
        assignedAt: Number(r.assigned_at),
      }));
    },
  };
}
