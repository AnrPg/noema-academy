/**
 * GradesStore and PortfolioStore over cloud/sql/institutions/055_grades_reports.sql (plan S1-GRD, docs/adr/091), in the
 * tenancy transaction: row-level security names the person; the guardians a report goes to are answered by the
 * security-definer function inst.report_recipients; the triggers keep a sent report, an AI draft's mark, a run's marks
 * (copies of their entries' raw scores, only reverted) and a comment's piece. Changes are compare-and-swaps on the
 * revision. Statements are parameterised; JSON travels as text cast to jsonb.
 */
import type {
  GradeRules,
  NormalisationRun,
  NormalisedMark,
  NormMethod,
  NormParams,
  PieceKind,
  PieceVisibility,
  PortfolioComment,
  PortfolioPiece,
  ProgressReport,
  ReportFacts,
  ReportStatus,
  RunStatus,
  RunSummary,
  Signal,
  WarningAction,
  WarningDecision,
  WarningReview,
  WarningThresholds,
  Normalisers,
} from '../../contracts/grades.ts';
import type { GradesStore } from '../../ports/grades.ts';
import type { PortfolioStore } from '../../ports/portfolio.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface RulesRow {
  tenant_id: string;
  unit_id: string | null;
  warnings: WarningThresholds;
  normalisers: Normalisers;
  set_by: string;
  set_at: Num;
  revision: Num;
}
const RULES = 'tenant_id, unit_id, warnings, normalisers, set_by, set_at, revision';
const rulesOf = (r: RulesRow): GradeRules =>
  Object.freeze({
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    warnings: r.warnings,
    normalisers: r.normalisers,
    setBy: r.set_by,
    setAt: Number(r.set_at),
    revision: Number(r.revision),
  });

interface ReviewRow {
  id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  signals: Signal[];
  decision: WarningDecision;
  action: WarningAction | null;
  note: string;
  reviewed_by: string;
  reviewed_at: Num;
}
const REVIEW = 'id, tenant_id, class_id, learner_id, signals, decision, action, note, reviewed_by, reviewed_at';
const reviewOf = (r: ReviewRow): WarningReview =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    signals: r.signals,
    decision: r.decision,
    action: r.action,
    note: r.note,
    reviewedBy: r.reviewed_by,
    reviewedAt: Number(r.reviewed_at),
  });

interface ReportRow {
  id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  period_label: string;
  period_from: Num;
  period_to: Num;
  facts: ReportFacts;
  comment: string;
  ai_drafted: boolean;
  status: ReportStatus;
  recipients: string[];
  created_by: string;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
  approved_by: string | null;
  approved_at: Num | null;
  sent_by: string | null;
  sent_at: Num | null;
  revision: Num;
}
const REPORT =
  'id, tenant_id, class_id, learner_id, period_label, period_from, period_to, facts, comment, ai_drafted, status, recipients, created_by, created_at, updated_by, updated_at, approved_by, approved_at, sent_by, sent_at, revision';
const reportOf = (r: ReportRow): ProgressReport =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    periodLabel: r.period_label,
    periodFrom: Number(r.period_from),
    periodTo: Number(r.period_to),
    facts: r.facts,
    comment: r.comment,
    aiDrafted: r.ai_drafted,
    status: r.status,
    recipients: r.recipients,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    approvedBy: r.approved_by,
    approvedAt: num(r.approved_at),
    sentBy: r.sent_by,
    sentAt: num(r.sent_at),
    revision: Number(r.revision),
  });

interface RunRow {
  id: string;
  tenant_id: string;
  class_ids: string[];
  scope: { category: string; assignmentId: string | null; from: number | null; to: number | null };
  method: NormMethod;
  params: NormParams;
  summary: RunSummary;
  status: RunStatus;
  applied_by: string;
  applied_at: Num;
  reverted_by: string | null;
  reverted_at: Num | null;
  revert_reason: string;
}
const RUN =
  'id, tenant_id, class_ids, scope, method, params, summary, status, applied_by, applied_at, reverted_by, reverted_at, revert_reason';
const runOf = (r: RunRow): NormalisationRun =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    scope: { classIds: r.class_ids, category: r.scope.category, assignmentId: r.scope.assignmentId, from: r.scope.from, to: r.scope.to },
    method: r.method,
    params: r.params,
    summary: r.summary,
    status: r.status,
    appliedBy: r.applied_by,
    appliedAt: Number(r.applied_at),
    revertedBy: r.reverted_by,
    revertedAt: num(r.reverted_at),
    revertReason: r.revert_reason,
  });

interface MarkRow {
  run_id: string;
  tenant_id: string;
  class_id: string;
  entry_id: string;
  learner_id: string;
  raw: Num;
  adjusted: Num;
  value: Num;
  status: 'active' | 'reverted';
  applied_by: string;
}
const MARK = 'run_id, tenant_id, class_id, entry_id, learner_id, raw, adjusted, value, status, applied_by';
const markOf = (r: MarkRow): NormalisedMark =>
  Object.freeze({
    runId: r.run_id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    entryId: r.entry_id,
    learnerId: r.learner_id,
    raw: Number(r.raw),
    adjusted: Number(r.adjusted),
    value: Number(r.value),
    status: r.status,
    appliedBy: r.applied_by,
  });

export function pgGradesStore(tx: SqlClient): GradesStore {
  return {
    async rules(tenantId) {
      const rows = await tx.query<RulesRow>(`select ${RULES} from inst.grade_rules where tenant_id = $1 order by coalesce(unit_id, '')`, [
        tenantId,
      ]);
      return rows.map(rulesOf);
    },
    async saveRules(r, expected) {
      if (expected === 0) {
        const rows = await tx.query<{ tenant_id: string }>(
          `insert into inst.grade_rules (tenant_id, unit_id, scope, warnings, normalisers, set_by, set_at, revision)
           values ($1, $2, $3, ($4::text)::jsonb, $5, $6, $7, 1)
           on conflict (tenant_id, coalesce(unit_id, '')) do nothing returning tenant_id`,
          [r.tenantId, r.unitId, r.unitId === null ? 'school' : 'unit', JSON.stringify(r.warnings), r.normalisers, r.setBy, r.setAt],
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ tenant_id: string }>(
        `update inst.grade_rules set warnings = ($3::text)::jsonb, normalisers = $4, set_by = $5, set_at = $6, revision = revision + 1
          where tenant_id = $1 and coalesce(unit_id, '') = coalesce($2::text, '') and revision = $7 returning tenant_id`,
        [r.tenantId, r.unitId, JSON.stringify(r.warnings), r.normalisers, r.setBy, r.setAt, expected],
      );
      return rows.length === 1;
    },

    async addReview(r) {
      await tx.query(`insert into inst.warning_reviews (${REVIEW}) values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8, $9, $10)`, [
        r.id,
        r.tenantId,
        r.classId,
        r.learnerId,
        JSON.stringify(r.signals),
        r.decision,
        r.action,
        r.note,
        r.reviewedBy,
        r.reviewedAt,
      ]);
    },
    async reviews(tenantId, classId, learnerId) {
      const rows = await tx.query<ReviewRow>(
        `select ${REVIEW} from inst.warning_reviews
          where tenant_id = $1 and class_id = $2 and ($3::text is null or learner_id = $3)
          order by reviewed_at desc, id desc`,
        [tenantId, classId, learnerId],
      );
      return rows.map(reviewOf);
    },

    async addReports(rs) {
      for (const r of rs)
        await tx.query(
          `insert into inst.progress_reports (${REPORT})
           values ($1, $2, $3, $4, $5, $6, $7, ($8::text)::jsonb, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 1)`,
          [
            r.id,
            r.tenantId,
            r.classId,
            r.learnerId,
            r.periodLabel,
            r.periodFrom,
            r.periodTo,
            JSON.stringify(r.facts),
            r.comment,
            r.aiDrafted,
            r.status,
            [...r.recipients],
            r.createdBy,
            r.createdAt,
            r.updatedBy,
            r.updatedAt,
            r.approvedBy,
            r.approvedAt,
            r.sentBy,
            r.sentAt,
          ],
        );
    },
    async report(tenantId, id) {
      const rows = await tx.query<ReportRow>(`select ${REPORT} from inst.progress_reports where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? reportOf(rows[0]) : null;
    },
    async reports(tenantId, q) {
      const params: unknown[] = [tenantId];
      let where = 'tenant_id = $1';
      const add = (col: string, v: unknown): void => {
        params.push(v);
        where += ` and ${col} = $${String(params.length)}`;
      };
      if (q.classId !== undefined) add('class_id', q.classId);
      if (q.learnerId !== undefined) add('learner_id', q.learnerId);
      if (q.periodFrom !== undefined) add('period_from', q.periodFrom);
      if (q.periodTo !== undefined) add('period_to', q.periodTo);
      if (q.status !== undefined) add('status', q.status);
      const rows = await tx.query<ReportRow>(
        `select ${REPORT} from inst.progress_reports where ${where} order by class_id, period_from, learner_id`,
        params,
      );
      return rows.map(reportOf);
    },
    async saveReport(r, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.progress_reports
            set period_label = $3, facts = ($4::text)::jsonb, comment = $5, ai_drafted = $6, status = $7, recipients = $8,
                updated_by = $9, updated_at = $10, approved_by = $11, approved_at = $12, sent_by = $13, sent_at = $14,
                revision = revision + 1
          where tenant_id = $1 and id = $2 and revision = $15 and status <> 'sent' returning id`,
        [
          r.tenantId,
          r.id,
          r.periodLabel,
          JSON.stringify(r.facts),
          r.comment,
          r.aiDrafted,
          r.status,
          [...r.recipients],
          r.updatedBy,
          r.updatedAt,
          r.approvedBy,
          r.approvedAt,
          r.sentBy,
          r.sentAt,
          expected,
        ],
      );
      return rows.length === 1;
    },
    async reportRecipients(tenantId, learnerId) {
      const rows = await tx.query<{ id: string }>('select x as id from inst.report_recipients($1, $2) as x', [tenantId, learnerId]);
      return rows.map(r => r.id);
    },

    async addRun(run, marks) {
      await tx.query(
        `insert into inst.normalisation_runs (${RUN})
         values ($1, $2, $3, ($4::text)::jsonb, $5, ($6::text)::jsonb, ($7::text)::jsonb, $8, $9, $10, $11, $12, $13)`,
        [
          run.id,
          run.tenantId,
          [...run.scope.classIds],
          JSON.stringify({ category: run.scope.category, assignmentId: run.scope.assignmentId, from: run.scope.from, to: run.scope.to }),
          run.method,
          JSON.stringify(run.params),
          JSON.stringify(run.summary),
          run.status,
          run.appliedBy,
          run.appliedAt,
          run.revertedBy,
          run.revertedAt,
          run.revertReason,
        ],
      );
      for (const m of marks)
        await tx.query(`insert into inst.normalised_marks (${MARK}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
          m.runId,
          m.tenantId,
          m.classId,
          m.entryId,
          m.learnerId,
          m.raw,
          m.adjusted,
          m.value,
          m.status,
          m.appliedBy,
        ]);
    },
    async run(tenantId, id) {
      const rows = await tx.query<RunRow>(`select ${RUN} from inst.normalisation_runs where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? runOf(rows[0]) : null;
    },
    async runs(tenantId, classId) {
      const rows = await tx.query<RunRow>(
        `select ${RUN} from inst.normalisation_runs where tenant_id = $1 and ($2::text is null or class_ids @> array[$2::text])
          order by applied_at desc, id desc`,
        [tenantId, classId ?? null],
      );
      return rows.map(runOf);
    },
    async revertRun(tenantId, id, by, at, reason) {
      const rows = await tx.query<{ id: string }>(
        `update inst.normalisation_runs set status = 'reverted', reverted_by = $3, reverted_at = $4, revert_reason = $5
          where tenant_id = $1 and id = $2 and status = 'active' returning id`,
        [tenantId, id, by, at, reason],
      );
      if (rows.length !== 1) return false;
      await tx.query(`update inst.normalised_marks set status = 'reverted' where run_id = $1 and status = 'active'`, [id]);
      return true;
    },
    async marks(tenantId, q) {
      const params: unknown[] = [tenantId];
      let where = 'm.tenant_id = $1';
      const add = (col: string, v: unknown): void => {
        params.push(v);
        where += ` and m.${col} = $${String(params.length)}`;
      };
      if (q.runId !== undefined) add('run_id', q.runId);
      if (q.classId !== undefined) add('class_id', q.classId);
      if (q.learnerId !== undefined) add('learner_id', q.learnerId);
      if (q.active) where += " and m.status = 'active'";
      const rows = await tx.query<MarkRow>(
        `select ${MARK.split(', ')
          .map(c => `m.${c}`)
          .join(', ')} from inst.normalised_marks m where ${where} order by m.class_id, m.learner_id, m.entry_id`,
        params,
      );
      return rows.map(markOf);
    },
  };
}

interface PieceRow {
  id: string;
  tenant_id: string;
  learner_id: string;
  kind: PieceKind;
  class_id: string | null;
  ref_id: string | null;
  title: string;
  note: string;
  url: string | null;
  outcomes: string[];
  taken_at: Num;
  visibility: PieceVisibility;
  starred: boolean;
  created_at: Num;
  updated_at: Num;
  revision: Num;
}
const PIECE =
  'id, tenant_id, learner_id, kind, class_id, ref_id, title, note, url, outcomes, taken_at, visibility, starred, created_at, updated_at, revision';
const pieceOf = (r: PieceRow): PortfolioPiece =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    learnerId: r.learner_id,
    kind: r.kind,
    classId: r.class_id,
    refId: r.ref_id,
    title: r.title,
    note: r.note,
    url: r.url,
    outcomes: r.outcomes,
    takenAt: Number(r.taken_at),
    visibility: r.visibility,
    starred: r.starred,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });
interface CommentRow {
  id: string;
  tenant_id: string;
  piece_id: string;
  learner_id: string;
  author_id: string;
  body: string;
  created_at: Num;
}
const COMMENT = 'id, tenant_id, piece_id, learner_id, author_id, body, created_at';
const commentOf = (r: CommentRow): PortfolioComment =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    pieceId: r.piece_id,
    learnerId: r.learner_id,
    authorId: r.author_id,
    body: r.body,
    createdAt: Number(r.created_at),
  });

export function pgPortfolioStore(tx: SqlClient): PortfolioStore {
  return {
    async addPiece(p) {
      await tx.query(
        `insert into inst.portfolio_pieces (${PIECE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 1)`,
        [
          p.id,
          p.tenantId,
          p.learnerId,
          p.kind,
          p.classId,
          p.refId,
          p.title,
          p.note,
          p.url,
          [...p.outcomes],
          p.takenAt,
          p.visibility,
          p.starred,
          p.createdAt,
          p.updatedAt,
        ],
      );
    },
    async piece(tenantId, id) {
      const rows = await tx.query<PieceRow>(`select ${PIECE} from inst.portfolio_pieces where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? pieceOf(rows[0]) : null;
    },
    async pieces(tenantId, learnerId) {
      const rows = await tx.query<PieceRow>(
        `select ${PIECE} from inst.portfolio_pieces where tenant_id = $1 and learner_id = $2 order by taken_at desc, id`,
        [tenantId, learnerId],
      );
      return rows.map(pieceOf);
    },
    async savePiece(p, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.portfolio_pieces
            set kind = $3, class_id = $4, ref_id = $5, title = $6, note = $7, url = $8, outcomes = $9, taken_at = $10,
                visibility = $11, starred = $12, updated_at = $13, revision = revision + 1
          where tenant_id = $1 and id = $2 and revision = $14 returning id`,
        [
          p.tenantId,
          p.id,
          p.kind,
          p.classId,
          p.refId,
          p.title,
          p.note,
          p.url,
          [...p.outcomes],
          p.takenAt,
          p.visibility,
          p.starred,
          p.updatedAt,
          expected,
        ],
      );
      return rows.length === 1;
    },
    async removePiece(tenantId, id) {
      const rows = await tx.query<{ id: string }>('delete from inst.portfolio_pieces where tenant_id = $1 and id = $2 returning id', [
        tenantId,
        id,
      ]);
      return rows.length === 1;
    },
    async addComment(c) {
      await tx.query(`insert into inst.portfolio_comments (${COMMENT}) values ($1, $2, $3, $4, $5, $6, $7)`, [
        c.id,
        c.tenantId,
        c.pieceId,
        c.learnerId,
        c.authorId,
        c.body,
        c.createdAt,
      ]);
    },
    async comments(tenantId, learnerId) {
      const rows = await tx.query<CommentRow>(
        `select ${COMMENT} from inst.portfolio_comments where tenant_id = $1 and learner_id = $2 order by created_at, id`,
        [tenantId, learnerId],
      );
      return rows.map(commentOf);
    },
  };
}
