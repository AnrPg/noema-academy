/**
 * PeerStore over cloud/sql/institutions/017_peer.sql (plan A1-ASG, part 6), in the tenancy transaction (row-level
 * security and the triggers decide; the reviewer reads the work through inst.peer_work). Statements are parameterised.
 */
import type { Choice } from '../../contracts/feedback.ts';
import type { PeerReview } from '../../contracts/peer.ts';
import type { ItemResult, PartKind, Submission, SubmissionPart } from '../../contracts/submissions.ts';
import type { PeerStore } from '../../ports/peer.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface ReviewRow {
  id: string;
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  submission_id: string;
  reviewer_id: string;
  authors: string[];
  anonymous: boolean;
  status: PeerReview['status'];
  choices: Choice[];
  comment: string;
  assigned_by: string;
  assigned_at: number | string;
  submitted_at: number | string | null;
  version: number;
}
const REVIEW =
  'id, tenant_id, class_id, assignment_id, submission_id, reviewer_id, authors, anonymous, status, choices, comment, assigned_by, assigned_at, submitted_at, version';
const reviewOf = (r: ReviewRow): PeerReview => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  submissionId: r.submission_id,
  reviewerId: r.reviewer_id,
  authors: r.authors,
  anonymous: r.anonymous,
  status: r.status,
  choices: r.choices,
  comment: r.comment,
  assignedBy: r.assigned_by,
  assignedAt: Number(r.assigned_at),
  submittedAt: r.submitted_at === null ? null : Number(r.submitted_at),
  version: r.version,
});

/** inst.peer_work's rows, as to_jsonb gives them (bigints as numbers) */
interface WorkJson {
  submission: {
    id: string;
    tenant_id: string;
    class_id: string;
    assignment_id: string;
    status: Submission['status'];
    started_at: number;
    text: string;
    results: ItemResult[];
    received_at: number | null;
    device_at: number | null;
    submitted_at: number | null;
    time_source: Submission['timeSource'];
    offline: boolean;
    late: boolean;
    penalty: number;
    version: number;
    due_at: number | null;
    group_id: string | null;
  };
  parts: {
    id: string;
    tenant_id: string;
    class_id: string;
    submission_id: string;
    kind: PartKind;
    name: string;
    mime: string;
    size: number;
    path: string;
    status: SubmissionPart['status'];
    created_at: number;
    uploaded_at: number | null;
    version: number;
  }[];
}

export function pgPeerStore(tx: SqlClient): PeerStore {
  return {
    async assign(reviews) {
      for (const r of reviews)
        await tx.query(
          `insert into inst.peer_reviews (id, tenant_id, class_id, assignment_id, submission_id, reviewer_id, anonymous, assigned_by, assigned_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [r.id, r.tenantId, r.classId, r.assignmentId, r.submissionId, r.reviewerId, r.anonymous, r.assignedBy, r.assignedAt],
        );
    },
    async reviews(assignmentId) {
      const rows = await tx.query<ReviewRow>(
        `select ${REVIEW} from inst.peer_reviews where assignment_id = $1 order by submission_id, reviewer_id`,
        [assignmentId],
      );
      return rows.map(reviewOf);
    },
    async submit(x) {
      const rows = await tx.query<{ id: string }>(
        `update inst.peer_reviews set status = 'submitted', choices = ($2::text)::jsonb, comment = $3, submitted_at = $4
          where id = $1 and status = 'assigned' returning id`,
        [x.id, JSON.stringify(x.choices), x.comment, x.at],
      );
      return rows.length === 1;
    },
    async feedbackOn(assignmentId) {
      const rows = await tx.query<ReviewRow>(`select ${REVIEW} from inst.peer_feedback($1)`, [assignmentId]);
      return rows.map(reviewOf);
    },
    async work(reviewId) {
      const rows = await tx.query<{ w: WorkJson | null }>('select inst.peer_work($1) as w', [reviewId]);
      const w = rows[0]?.w;
      if (!w) return null;
      const s = w.submission;
      return {
        submission: {
          id: s.id,
          tenantId: s.tenant_id,
          classId: s.class_id,
          assignmentId: s.assignment_id,
          learnerId: '',
          status: s.status,
          startedAt: s.started_at,
          clientKey: null,
          text: s.text,
          results: s.results,
          receivedAt: s.received_at === null ? null : s.received_at,
          deviceAt: s.device_at === null ? null : s.device_at,
          submittedAt: s.submitted_at === null ? null : s.submitted_at,
          timeSource: s.time_source,
          offline: s.offline,
          late: s.late,
          penalty: s.penalty,
          version: s.version,
          dueAt: s.due_at === null ? null : s.due_at,
          groupId: s.group_id,
          members: null,
        },
        parts: w.parts.map(p => ({
          id: p.id,
          tenantId: p.tenant_id,
          classId: p.class_id,
          submissionId: p.submission_id,
          learnerId: '',
          kind: p.kind,
          name: p.name,
          mime: p.mime,
          size: p.size,
          path: p.path,
          status: p.status,
          createdAt: p.created_at,
          uploadedAt: p.uploaded_at === null ? null : p.uploaded_at,
          version: p.version,
        })),
      };
    },
  };
}
