/**
 * A school's reports, its staff's workload, the anonymous course evaluation and the exports (plan S1-REP, docs/adr/095),
 * shared by the operations' schemas, the SchoolReportsStore port, its adapters and the features of src/features/analytics
 * and src/features/integrations (exports.ts, export-formats.ts).
 *
 *  · A report is a table (ReportTable): rows of a unit's tree (the school, its units, its classes) or of its staff, each
 *    with cells. Any number about learners stands on at least MIN_GROUP of them: a smaller cell is suppressed (a null
 *    with its key in `suppressed`), a distribution's small bins are merged with their neighbours, and a second cell is
 *    suppressed beside a lone suppressed one so that it cannot be worked out from its parent's total.
 *  · The staff's workload is a fact sheet (hours taught, classes, marking waiting, office hours), listed by person, never
 *    ordered by a number and never next to their learners' results.
 *  · An evaluation's answer names no one: who answered is kept apart (the ledger), with no time and no key that joins it
 *    to an answer; results are shown once the evaluation is closed and at least MIN_GROUP learners answered; free text is
 *    shown to the teacher only after a person approved it.
 *  · An export keeps a receipt (who, what, when, how many rows, a hash), never the content: the content is worked out again
 *    when asked and compared with the hash.
 */

export const MIN_GROUP = 5;

export const SNAPSHOT_ID_PATTERN = '^sn_[A-Za-z0-9_-]{6,64}$';
export const FORM_ID_PATTERN = '^evf_[A-Za-z0-9_-]{6,64}$';
export const EVALUATION_ID_PATTERN = '^ev_[A-Za-z0-9_-]{6,64}$';
export const EVAL_COMMENT_ID_PATTERN = '^evc_[A-Za-z0-9_-]{6,64}$';
export const EXPORT_ID_PATTERN = '^xp_[A-Za-z0-9_-]{6,64}$';
export const QUESTION_ID_PATTERN = '^q[0-9]{1,3}$';

export const SCHOOL_REPORT_LIMITS = Object.freeze({
  /** classes one report reads */
  maxClasses: 400,
  /** staff one workload sheet lists */
  maxStaff: 500,
  /** rows an export holds */
  maxExportRows: 5000,
  /** questions of a form */
  maxQuestions: 30,
  maxTitle: 120,
  maxPrompt: 400,
  maxOption: 120,
  minOptions: 2,
  maxOptions: 10,
  /** a free-text answer */
  maxText: 2000,
  /** the longest window an evaluation is open */
  maxWindowDays: 60,
  /** forms of a tenant */
  maxForms: 200,
  /** evaluations one listing returns */
  maxList: 200,
  /** comments one moderation listing returns */
  maxComments: 200,
});

/* ── reports ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * The tabs of the school's reports. A report kind added later (LX-INST's programme learning) is added here, to the
 * sources of src/features/analytics/application/school-reports.ts and to the SQL check of 058_school_reports.sql.
 * `programme_learning` is LX-INST's (docs/adr/096): PROGRAMME_REPORT's tab, kept and exported as the others are, its check
 * extended by 059_programme_learning.sql.
 */
export const REPORT_KINDS = ['attendance', 'results', 'homework', 'exams', 'workload', 'programme_learning'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
/**
 * Who reads a kept report (inst.report_snapshots.audience): reports about learners whoever may see the unit's learners,
 * the staff's workload whoever may manage the unit, the school's learning aggregates whoever may overview its learning.
 */
export const SNAPSHOT_AUDIENCES = ['learners', 'staff', 'learning'] as const;
export type SnapshotAudience = (typeof SNAPSHOT_AUDIENCES)[number];
export const snapshotAudience = (kind: ReportKind): SnapshotAudience =>
  kind === 'workload' ? 'staff' : kind === 'programme_learning' ? 'learning' : 'learners';
/** the kinds about learners (report.get_institution_report); `workload` is report.get_teacher_workload's */
export const LEARNER_REPORT_KINDS = ['attendance', 'results', 'homework', 'exams'] as const satisfies readonly ReportKind[];
export type LearnerReportKind = (typeof LEARNER_REPORT_KINDS)[number];

export const ROW_LEVELS = ['school', 'unit', 'class', 'staff'] as const;
export type RowLevel = (typeof ROW_LEVELS)[number];

/** what a column's numbers are: counts, basis points (0–10 000), minutes, or a day (YYYY-MM-DD) */
export const CELL_UNITS = ['count', 'bp', 'minutes', 'day'] as const;
export type CellUnit = (typeof CELL_UNITS)[number];

export interface ReportColumn {
  readonly key: string;
  readonly unit: CellUnit;
  /** a number about learners: suppressed below MIN_GROUP */
  readonly learners: boolean;
}

/** A bin of a distribution, in basis points [from, to) (the last one includes 10 000). */
export interface Bin {
  readonly from: number;
  readonly to: number;
  readonly count: number;
}

export interface ReportRow {
  readonly level: RowLevel;
  /** a unit, a class or a person; null: the school */
  readonly id: string | null;
  /** the unit above (a class: its unit), so a reader can fold the rows into a tree */
  readonly parentId: string | null;
  readonly label: string;
  /** how many learners stand behind the row's numbers about learners (staff rows: 0) */
  readonly learners: number;
  readonly cells: Readonly<Record<string, number | string | null>>;
  /** the cells left out: too few learners (or beside one that was) */
  readonly suppressed: readonly string[];
  /**
   * why they are left out: fewer learners than the minimum group, one teacher's classes alone (their results would
   * compare that teacher), or a complement that keeps a hidden row from being worked out by differencing
   */
  readonly hidden?: 'few_learners' | 'one_teacher' | 'differencing';
  /** a distribution of the row (results: final grades), small bins merged */
  readonly distribution?: readonly Bin[];
}

export interface ReportTable {
  readonly kind: ReportKind;
  readonly unitId: string | null;
  readonly termId: string;
  /** the term's days, both included */
  readonly from: string;
  readonly to: string;
  readonly minGroup: number;
  /**
   * The top of the tree whose rows the suppression was worked out over (review S2-R2-02): a unit, or null for the whole
   * school. Reports about learners only; a kept table answers a reader whose widest tree is the same.
   */
  readonly over?: string | null;
  readonly columns: readonly ReportColumn[];
  readonly rows: readonly ReportRow[];
}

/** A report kept when refreshed (the read model), for its unit and term. */
export interface ReportSnapshot {
  readonly id: string;
  readonly tenantId: string;
  readonly kind: ReportKind;
  readonly unitId: string | null;
  readonly termId: string;
  readonly table: ReportTable;
  readonly refreshedBy: string;
  readonly refreshedAt: number;
}

/* ── the anonymous course evaluation ──────────────────────────────────────────────────────────────────────────────── */

export const QUESTION_KINDS = ['likert', 'choice', 'text'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
/** a Likert question's points: 1 (strongly disagree) to 5 (strongly agree) */
export const LIKERT_POINTS = 5;

export interface Question {
  readonly id: string;
  readonly kind: QuestionKind;
  /** the school's words */
  readonly prompt: string;
  /** a choice question's options */
  readonly options: readonly string[];
  /** a choice question allows several options */
  readonly multiple: boolean;
  readonly required: boolean;
}

export const FORM_STATUSES = ['active', 'retired'] as const;
export type FormStatus = (typeof FORM_STATUSES)[number];

/** A questionnaire of the school (unitId null) or of a unit. */
export interface EvaluationForm {
  readonly id: string;
  readonly tenantId: string;
  readonly unitId: string | null;
  readonly title: string;
  readonly questions: readonly Question[];
  readonly status: FormStatus;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

export const EVALUATION_STATUSES = ['open', 'closed'] as const;
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number];

/** A form opened for a class for a window. Its questions are copied when opened (a form's later change does not reach it). */
export interface Evaluation {
  readonly id: string;
  readonly tenantId: string;
  readonly formId: string;
  readonly formRevision: number;
  readonly title: string;
  readonly questions: readonly Question[];
  readonly classId: string;
  /** the class's unit (null: a class not placed in the tree) */
  readonly unitId: string | null;
  /** the class's teachers when it opened: whose course it evaluates and who reads its results */
  readonly teacherIds: readonly string[];
  readonly opensAt: number;
  readonly closesAt: number;
  readonly status: EvaluationStatus;
  readonly openedBy: string;
  readonly openedAt: number;
  readonly closedBy: string | null;
  readonly closedAt: number | null;
  readonly revision: number;
}

/** One learner's answers, with no person, time or key that names them. Values: a point (likert), option indexes (choice). */
export interface EvaluationAnswer {
  readonly id: string;
  readonly tenantId: string;
  readonly evaluationId: string;
  readonly classId: string;
  readonly values: Readonly<Record<string, number | readonly number[]>>;
}

export const COMMENT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

/** A free-text answer, kept apart from the other answers of the same learner; shown to the teacher once approved. */
export interface EvaluationComment {
  readonly id: string;
  readonly tenantId: string;
  readonly evaluationId: string;
  readonly classId: string;
  readonly unitId: string | null;
  readonly questionId: string;
  readonly body: string;
  readonly status: CommentStatus;
  readonly reviewedBy: string | null;
  readonly reviewedAt: number | null;
}

/** Whether an evaluation is closed now: closed by a person, or its window passed. */
export const evaluationClosed = (e: Pick<Evaluation, 'status' | 'closesAt'>, now: number): boolean =>
  e.status === 'closed' || e.closesAt <= now;

/* ── exports ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * What an export is: a report as CSV or as rows ready for a spreadsheet (XLSX), a class's results as OneRoster 1.2 CSV;
 * `xapi` is kept for S1-LRS (statements to a learning record store, docs/adr/095 "Extension points").
 */
/** `qa_pack`: U1-QA's quality-assurance pack (docs/adr/106), its check extended by 067_qa_exports.sql */
export const EXPORT_KINDS = ['report_csv', 'report_sheet', 'oneroster_results', 'xapi', 'qa_pack'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/** The receipt of an export: what was asked and what came out (its rows and hash), never its content. */
export interface ExportReceipt {
  readonly id: string;
  readonly tenantId: string;
  readonly kind: ExportKind;
  /** what was asked (kind of report, unit, term, class): ids and codes only */
  readonly params: Readonly<Record<string, string>>;
  /** the report snapshot it was made from (null: worked out then) */
  readonly snapshotId: string | null;
  readonly rows: number;
  /** sha-256 of the content, hex */
  readonly sha256: string;
  readonly requestedBy: string;
  readonly requestedAt: number;
}

/**
 * Why a call is refused (input.constraint, params.rule): each has its words in i18n/inst-reports
 * (inst.reports.problem.<rule>).
 */
export const REPORTS_RULES = [
  'erasing',
  'unit_unknown',
  'term_unknown',
  'too_many',
  // evaluations
  'questions',
  'form_retired',
  'window',
  'not_learner',
  'not_open',
  'already_answered',
  'answers',
  'already_closed',
  'not_closed',
  'too_few_answers',
  'which',
  'own_course',
  'comment_reviewed',
  // exports
  'no_gradebook',
] as const;
export type ReportsRule = (typeof REPORTS_RULES)[number];
