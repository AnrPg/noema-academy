/**
 * SchoolReportsStore (plan S1-REP, docs/adr/095): report snapshots (the read model of the school's reports), the school's
 * questionnaires, evaluations opened for classes, who answered (the ledger), the anonymous answers and free text, and
 * the receipts of exports. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there;
 * row-level security (TABLE_POLICIES in src/contracts/authz.ts) and cloud/sql/institutions/058_school_reports.sql decide:
 *  · a snapshot about learners is read and kept by whoever may see the unit's learners, the staff's workload by whoever
 *    may manage the unit, the whole school's by a manager;
 *  · a questionnaire is read by the staff and written by a manager (a unit's: also whoever may manage the unit);
 *  · an evaluation is read by its class and its staff, opened and closed by a manager or whoever may manage its unit;
 *  · the ledger is read by the person alone; the answers by no one from the table: `shownAnswers` gives them once the
 *    evaluation is closed, at least MIN_GROUP learners answered and the reader is a teacher of the course, a manager or
 *    whoever may manage its unit; approved texts the same way; pending texts are read and reviewed by the managers;
 *  · an export's receipt is read by who asked for it and the managers.
 * A write the rules refuse throws. Memory: src/adapters/memory/school-reports.ts; Postgres:
 * src/adapters/postgres/school-reports.ts. Contract: src/ports/contract/school-reports.contract.ts.
 */
import type {
  CommentStatus,
  Evaluation,
  EvaluationAnswer,
  EvaluationComment,
  EvaluationForm,
  ExportKind,
  ExportReceipt,
  ReportKind,
  ReportSnapshot,
} from '../contracts/school-reports.ts';

export interface EvaluationQuery {
  readonly classIds?: readonly string[];
  readonly formId?: string;
}

export interface CommentQuery {
  readonly evaluationId?: string;
  readonly status?: CommentStatus;
}

/** What submitting answers: kept; the person answered already; the evaluation is not open. */
export type SubmitOutcome = 'ok' | 'answered' | 'closed';

export interface SchoolReportsStore {
  /* ── snapshots ── */
  /** Keep a snapshot, replacing the one of the same kind, unit and term. */
  saveSnapshot(s: ReportSnapshot): Promise<void>;
  snapshot(tenantId: string, kind: ReportKind, unitId: string | null, termId: string): Promise<ReportSnapshot | null>;
  snapshotById(tenantId: string, id: string): Promise<ReportSnapshot | null>;

  /* ── questionnaires ── */
  /** Keep a form at revision `expected` (0: new); false: moved on or not allowed. */
  saveForm(f: EvaluationForm, expected: number): Promise<boolean>;
  form(tenantId: string, id: string): Promise<EvaluationForm | null>;
  forms(tenantId: string): Promise<readonly EvaluationForm[]>;

  /* ── evaluations ── */
  addEvaluation(e: Evaluation): Promise<void>;
  evaluation(tenantId: string, id: string): Promise<Evaluation | null>;
  /** The evaluations the person may read, newest opening first. */
  evaluations(tenantId: string, q: EvaluationQuery): Promise<readonly Evaluation[]>;
  /** Save a changed evaluation (closing it) at revision `expected`; false: moved on, closed already or not allowed. */
  saveEvaluation(e: Evaluation, expected: number): Promise<boolean>;

  /* ── answering ── */
  /** Whether the person of the unit of work answered the evaluation (their own line of the ledger). */
  answered(tenantId: string, evaluationId: string): Promise<boolean>;
  /**
   * Record that the person answered (the ledger) and keep the answer and the texts, which name no one, at once; `answered`
   * when their line exists, `closed` when the evaluation is not open.
   */
  submit(tenantId: string, evaluationId: string, answer: EvaluationAnswer, comments: readonly EvaluationComment[]): Promise<SubmitOutcome>;
  /** How many answered (the class's teachers, its overseers, its unit's managers; null: not theirs to know). */
  answerCount(tenantId: string, evaluationId: string): Promise<number | null>;
  /** The answers once shown at `now` (closed, at least MIN_GROUP, a reader); else none. */
  shownAnswers(tenantId: string, evaluationId: string, now: number): Promise<readonly EvaluationAnswer[]>;
  /** The approved texts once shown at `now`; else none. */
  shownComments(tenantId: string, evaluationId: string, now: number): Promise<readonly EvaluationComment[]>;
  /** The texts the person may moderate (a manager, whoever may manage the unit). */
  comments(tenantId: string, q: CommentQuery): Promise<readonly EvaluationComment[]>;
  /** Review a pending text; false: reviewed already or not allowed. */
  reviewComment(tenantId: string, id: string, status: 'approved' | 'rejected', by: string, at: number): Promise<boolean>;

  /* ── exports ── */
  addExport(r: ExportReceipt): Promise<void>;
  exportReceipt(tenantId: string, id: string): Promise<ExportReceipt | null>;
  /** The receipts the person may read (theirs; a manager: all), newest first; of one kind when given (U1-QA's history). */
  exports(tenantId: string, limit: number, kind?: ExportKind): Promise<readonly ExportReceipt[]>;
}
