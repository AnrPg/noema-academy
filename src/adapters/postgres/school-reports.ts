/**
 * SchoolReportsStore over cloud/sql/institutions/058_school_reports.sql (plan S1-REP, docs/adr/095), in the tenancy
 * transaction: row-level security names the person; the answers and the approved texts are given by the security-definer
 * functions inst.evaluation_answer_rows and evaluation_comment_rows (only once shown), how many answered by
 * inst.evaluation_answer_count; the triggers keep one answer per learner who answered, while the evaluation is open, and
 * review a text once. Changes are compare-and-swaps on the revision. Statements are parameterised; JSON travels as text
 * cast to jsonb.
 */
import type {
  CommentStatus,
  Evaluation,
  EvaluationComment,
  EvaluationForm,
  EvaluationStatus,
  ExportKind,
  ExportReceipt,
  FormStatus,
  Question,
  ReportKind,
  ReportSnapshot,
  ReportTable,
} from '../../contracts/school-reports.ts';
import { snapshotAudience } from '../../contracts/school-reports.ts';
import type { SchoolReportsStore } from '../../ports/school-reports.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface SnapshotRow {
  id: string;
  tenant_id: string;
  kind: ReportKind;
  unit_id: string | null;
  term_id: string;
  report: ReportTable;
  refreshed_by: string;
  refreshed_at: Num;
}
const SNAPSHOT = 'id, tenant_id, kind, unit_id, term_id, report, refreshed_by, refreshed_at';
const snapshotOf = (r: SnapshotRow): ReportSnapshot =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    kind: r.kind,
    unitId: r.unit_id,
    termId: r.term_id,
    table: r.report,
    refreshedBy: r.refreshed_by,
    refreshedAt: Number(r.refreshed_at),
  });

interface FormRow {
  id: string;
  tenant_id: string;
  unit_id: string | null;
  title: string;
  questions: Question[];
  status: FormStatus;
  created_by: string;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const FORM = 'id, tenant_id, unit_id, title, questions, status, created_by, created_at, updated_by, updated_at, revision';
const formOf = (r: FormRow): EvaluationForm =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    title: r.title,
    questions: r.questions,
    status: r.status,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface EvaluationRow {
  id: string;
  tenant_id: string;
  form_id: string;
  form_revision: Num;
  title: string;
  questions: Question[];
  class_id: string;
  unit_id: string | null;
  teacher_ids: string[];
  opens_at: Num;
  closes_at: Num;
  status: EvaluationStatus;
  opened_by: string;
  opened_at: Num;
  closed_by: string | null;
  closed_at: Num | null;
  revision: Num;
}
const EVALUATION =
  'id, tenant_id, form_id, form_revision, title, questions, class_id, unit_id, teacher_ids, opens_at, closes_at, status, opened_by, opened_at, closed_by, closed_at, revision';
const evaluationOf = (r: EvaluationRow): Evaluation =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    formId: r.form_id,
    formRevision: Number(r.form_revision),
    title: r.title,
    questions: r.questions,
    classId: r.class_id,
    unitId: r.unit_id,
    teacherIds: r.teacher_ids,
    opensAt: Number(r.opens_at),
    closesAt: Number(r.closes_at),
    status: r.status,
    openedBy: r.opened_by,
    openedAt: Number(r.opened_at),
    closedBy: r.closed_by,
    closedAt: num(r.closed_at),
    revision: Number(r.revision),
  });

interface CommentRow {
  id: string;
  tenant_id: string;
  evaluation_id: string;
  class_id: string;
  unit_id: string | null;
  question_id: string;
  body: string;
  status: CommentStatus;
  reviewed_by: string | null;
  reviewed_at: Num | null;
}
const COMMENT = 'id, tenant_id, evaluation_id, class_id, unit_id, question_id, body, status, reviewed_by, reviewed_at';
const commentOf = (r: CommentRow): EvaluationComment =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    evaluationId: r.evaluation_id,
    classId: r.class_id,
    unitId: r.unit_id,
    questionId: r.question_id,
    body: r.body,
    status: r.status,
    reviewedBy: r.reviewed_by,
    reviewedAt: num(r.reviewed_at),
  });

interface ExportRow {
  id: string;
  tenant_id: string;
  kind: ExportKind;
  params: Record<string, string>;
  snapshot_id: string | null;
  rows: Num;
  sha256: string;
  requested_by: string;
  requested_at: Num;
}
const EXPORT = 'id, tenant_id, kind, params, snapshot_id, rows, sha256, requested_by, requested_at';
const exportOf = (r: ExportRow): ExportReceipt =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    kind: r.kind,
    params: r.params,
    snapshotId: r.snapshot_id,
    rows: Number(r.rows),
    sha256: r.sha256,
    requestedBy: r.requested_by,
    requestedAt: Number(r.requested_at),
  });

export function pgSchoolReportsStore(tx: SqlClient): SchoolReportsStore {
  return {
    async saveSnapshot(s) {
      await tx.query(
        `insert into inst.report_snapshots (${SNAPSHOT}, audience) values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, $8, $9)
         on conflict (tenant_id, kind, coalesce(unit_id, ''), term_id)
         do update set id = excluded.id, report = excluded.report, refreshed_by = excluded.refreshed_by, refreshed_at = excluded.refreshed_at`,
        [s.id, s.tenantId, s.kind, s.unitId, s.termId, JSON.stringify(s.table), s.refreshedBy, s.refreshedAt, snapshotAudience(s.kind)],
      );
    },
    async snapshot(tenantId, kind, unitId, termId) {
      const rows = await tx.query<SnapshotRow>(
        `select ${SNAPSHOT} from inst.report_snapshots
          where tenant_id = $1 and kind = $2 and coalesce(unit_id, '') = coalesce($3::text, '') and term_id = $4`,
        [tenantId, kind, unitId, termId],
      );
      return rows[0] ? snapshotOf(rows[0]) : null;
    },
    async snapshotById(tenantId, id) {
      const rows = await tx.query<SnapshotRow>(`select ${SNAPSHOT} from inst.report_snapshots where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? snapshotOf(rows[0]) : null;
    },

    async saveForm(f, expected) {
      if (expected === 0) {
        const rows = await tx.query<{ id: string }>(
          `insert into inst.evaluation_forms (${FORM}, scope) values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8, $9, $10, 1, $11)
           on conflict (id) do nothing returning id`,
          [
            f.id,
            f.tenantId,
            f.unitId,
            f.title,
            JSON.stringify(f.questions),
            f.status,
            f.createdBy,
            f.createdAt,
            f.updatedBy,
            f.updatedAt,
            f.unitId === null ? 'school' : 'unit',
          ],
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ id: string }>(
        `update inst.evaluation_forms set title = $3, questions = ($4::text)::jsonb, status = $5, updated_by = $6, updated_at = $7,
                revision = revision + 1
          where tenant_id = $1 and id = $2 and revision = $8 returning id`,
        [f.tenantId, f.id, f.title, JSON.stringify(f.questions), f.status, f.updatedBy, f.updatedAt, expected],
      );
      return rows.length === 1;
    },
    async form(tenantId, id) {
      const rows = await tx.query<FormRow>(`select ${FORM} from inst.evaluation_forms where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? formOf(rows[0]) : null;
    },
    async forms(tenantId) {
      const rows = await tx.query<FormRow>(`select ${FORM} from inst.evaluation_forms where tenant_id = $1 order by title, id`, [tenantId]);
      return rows.map(formOf);
    },

    async addEvaluation(e) {
      await tx.query(
        `insert into inst.evaluations (${EVALUATION})
         values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, $8, $9::text[], $10, $11, $12, $13, $14, $15, $16, 1)`,
        [
          e.id,
          e.tenantId,
          e.formId,
          e.formRevision,
          e.title,
          JSON.stringify(e.questions),
          e.classId,
          e.unitId,
          [...e.teacherIds],
          e.opensAt,
          e.closesAt,
          e.status,
          e.openedBy,
          e.openedAt,
          e.closedBy,
          e.closedAt,
        ],
      );
    },
    async evaluation(tenantId, id) {
      const rows = await tx.query<EvaluationRow>(`select ${EVALUATION} from inst.evaluations where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? evaluationOf(rows[0]) : null;
    },
    async evaluations(tenantId, q) {
      const rows = await tx.query<EvaluationRow>(
        `select ${EVALUATION} from inst.evaluations
          where tenant_id = $1 and ($2::text[] is null or class_id = any ($2::text[])) and ($3::text is null or form_id = $3)
          order by opens_at desc, id`,
        [tenantId, q.classIds === undefined ? null : [...q.classIds], q.formId ?? null],
      );
      return rows.map(evaluationOf);
    },
    async saveEvaluation(e, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.evaluations set closes_at = $3, status = $4, closed_by = $5, closed_at = $6, revision = revision + 1
          where tenant_id = $1 and id = $2 and revision = $7 and status = 'open' returning id`,
        [e.tenantId, e.id, e.closesAt, e.status, e.closedBy, e.closedAt, expected],
      );
      return rows.length === 1;
    },

    async answered(tenantId, evaluationId) {
      const rows = await tx.query<{ n: Num }>(
        `select count(*) as n from inst.evaluation_ledger where tenant_id = $1 and evaluation_id = $2 and person_id = inst.current_person()`,
        [tenantId, evaluationId],
      );
      return Number(rows[0]?.n ?? 0) > 0;
    },
    async submit(tenantId, evaluationId, answer, comments) {
      const ev = await tx.query<{ status: EvaluationStatus; class_id: string }>(
        `select status, class_id from inst.evaluations where tenant_id = $1 and id = $2`,
        [tenantId, evaluationId],
      );
      const e = ev[0];
      if (!e) throw new Error('row-level security refuses this answer');
      if (e.status !== 'open') return 'closed';
      const line = await tx.query<{ person_id: string }>(
        `insert into inst.evaluation_ledger (evaluation_id, tenant_id, class_id, person_id) values ($1, $2, $3, inst.current_person())
         on conflict do nothing returning person_id`,
        [evaluationId, tenantId, e.class_id],
      );
      if (line.length === 0) return 'answered';
      await tx.query(
        `insert into inst.evaluation_answers (id, evaluation_id, tenant_id, class_id, answer) values ($1, $2, $3, $4, ($5::text)::jsonb)`,
        [answer.id, evaluationId, tenantId, answer.classId, JSON.stringify(answer.values)],
      );
      for (const c of comments)
        await tx.query(
          `insert into inst.evaluation_comments (id, evaluation_id, tenant_id, class_id, unit_id, question_id, body, status)
           values ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
          [c.id, evaluationId, tenantId, c.classId, c.unitId, c.questionId, c.body],
        );
      return 'ok';
    },
    async answerCount(tenantId, evaluationId) {
      const rows = await tx.query<{ n: Num | null }>(`select inst.evaluation_answer_count($1, $2) as n`, [tenantId, evaluationId]);
      return num(rows[0]?.n ?? null);
    },
    async shownAnswers(tenantId, evaluationId, now) {
      const ev = await tx.query<{ class_id: string }>(`select class_id from inst.evaluations where tenant_id = $1 and id = $2`, [
        tenantId,
        evaluationId,
      ]);
      const classId = ev[0]?.class_id ?? '';
      const rows = await tx.query<{ answer: Record<string, number | number[]> }>(
        `select a as answer from inst.evaluation_answer_rows($1, $2, $3) as a`,
        [tenantId, evaluationId, now],
      );
      // the rows carry no id on the way out: a reader sees values only
      return rows.map((r, i) =>
        Object.freeze({ id: `eva_row${String(i).padStart(6, '0')}`, tenantId, evaluationId, classId, values: r.answer }),
      );
    },
    async shownComments(tenantId, evaluationId, now) {
      const rows = await tx.query<{ id: string; question_id: string; body: string }>(
        `select id, question_id, body from inst.evaluation_comment_rows($1, $2, $3)`,
        [tenantId, evaluationId, now],
      );
      return rows.map(r =>
        Object.freeze({
          id: r.id,
          tenantId,
          evaluationId,
          classId: '',
          unitId: null,
          questionId: r.question_id,
          body: r.body,
          status: 'approved' as const,
          reviewedBy: null,
          reviewedAt: null,
        }),
      );
    },
    async comments(tenantId, q) {
      const rows = await tx.query<CommentRow>(
        `select ${COMMENT} from inst.evaluation_comments
          where tenant_id = $1 and ($2::text is null or evaluation_id = $2) and ($3::text is null or status = $3)
          order by evaluation_id, question_id, id`,
        [tenantId, q.evaluationId ?? null, q.status ?? null],
      );
      return rows.map(commentOf);
    },
    async reviewComment(tenantId, id, status, by, at) {
      const rows = await tx.query<{ id: string }>(
        `update inst.evaluation_comments set status = $3, reviewed_by = $4, reviewed_at = $5
          where tenant_id = $1 and id = $2 and status = 'pending' returning id`,
        [tenantId, id, status, by, at],
      );
      return rows.length === 1;
    },

    async addExport(r) {
      await tx.query(`insert into inst.report_exports (${EXPORT}) values ($1, $2, $3, ($4::text)::jsonb, $5, $6, $7, $8, $9)`, [
        r.id,
        r.tenantId,
        r.kind,
        JSON.stringify(r.params),
        r.snapshotId,
        r.rows,
        r.sha256,
        r.requestedBy,
        r.requestedAt,
      ]);
    },
    async exportReceipt(tenantId, id) {
      const rows = await tx.query<ExportRow>(`select ${EXPORT} from inst.report_exports where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? exportOf(rows[0]) : null;
    },
    async exports(tenantId, limit, kind) {
      const rows = await tx.query<ExportRow>(
        `select ${EXPORT} from inst.report_exports where tenant_id = $1 and ($3::text is null or kind = $3)
          order by requested_at desc, id desc limit $2`,
        [tenantId, limit, kind ?? null],
      );
      return rows.map(exportOf);
    },
  };
}
