/**
 * GradesStore (plan S1-GRD, docs/adr/091): the school's grade rules, the reviews of early warnings, progress reports,
 * and normalisation runs with their adjusted marks. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the
 * person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and
 * cloud/sql/institutions/055_grades_reports.sql decide:
 *  · the rules are read by the tenant's staff and set by a manager (the school's) or whoever may manage the unit (a unit's);
 *  · a review of a warning is read and written by a teacher of the class, whoever oversees it and the managers, never by
 *    the learner or a guardian, and never changed;
 *  · a report is read by a teacher of its class, whoever oversees it and the managers; once sent, by its learner and the
 *    guardians it went to; it is written by a teacher of its class or a manager; a sent one never changes;
 *  · a run is read by the tenant's staff; its adjusted marks as the grade entries are (the learner, their guardians, a
 *    teacher of the class, whoever oversees it, the managers); a mark is never changed but to be reverted with its run.
 * A write the rules refuse throws. Memory: src/adapters/memory/grades.ts; Postgres: src/adapters/postgres/grades.ts.
 * Contract: src/ports/contract/grades.contract.ts.
 */
import type { GradeRules, NormalisationRun, NormalisedMark, ProgressReport, ReportStatus, WarningReview } from '../contracts/grades.ts';

export interface ReportQuery {
  readonly classId?: string;
  readonly learnerId?: string;
  readonly periodFrom?: number;
  readonly periodTo?: number;
  readonly status?: ReportStatus;
}

export interface MarkQuery {
  readonly runId?: string;
  readonly classId?: string;
  readonly learnerId?: string;
  /** only the marks of runs in force */
  readonly active?: boolean;
}

export interface GradesStore {
  /* ── the school's grade rules ── */
  /** The rules the person may read: the school's (unitId null) and each unit's. */
  rules(tenantId: string): Promise<readonly GradeRules[]>;
  /** Keep rules at revision `expected` (0: new); false: moved on or not allowed. */
  saveRules(r: GradeRules, expected: number): Promise<boolean>;

  /* ── reviews of early warnings ── */
  addReview(r: WarningReview): Promise<void>;
  /** The reviews of a class (of one learner, or all) the person may read, newest first. */
  reviews(tenantId: string, classId: string, learnerId: string | null): Promise<readonly WarningReview[]>;

  /* ── progress reports ── */
  /** Keep new reports (refused: a report of the same class, learner and period exists). */
  addReports(rs: readonly ProgressReport[]): Promise<void>;
  report(tenantId: string, id: string): Promise<ProgressReport | null>;
  /** The reports the person may read matching every part of `q`, by class, period, learner. */
  reports(tenantId: string, q: ReportQuery): Promise<readonly ProgressReport[]>;
  /** Save a changed report at revision `expected`; false: moved on, sent already, or not allowed. */
  saveReport(r: ProgressReport, expected: number): Promise<boolean>;
  /**
   * The guardians of a learner a report goes to: their members with the relation guardian_of, but those whose guardian
   * link (S1-ENR) says they receive no reports. Any member of the staff who writes reports may ask (the database answers
   * with the owner's rights and only this).
   */
  reportRecipients(tenantId: string, learnerId: string): Promise<readonly string[]>;

  /* ── normalisation ── */
  /** Keep a run and its marks (refused: an entry already has a mark of a run in force). */
  addRun(run: NormalisationRun, marks: readonly NormalisedMark[]): Promise<void>;
  run(tenantId: string, id: string): Promise<NormalisationRun | null>;
  /** The runs the person may read (touching a class, when given), newest first. */
  runs(tenantId: string, classId?: string): Promise<readonly NormalisationRun[]>;
  /** Revert a run in force and its marks; false: not in force, or not allowed. */
  revertRun(tenantId: string, id: string, by: string, at: number, reason: string): Promise<boolean>;
  /** The adjusted marks the person may read, by class, learner. */
  marks(tenantId: string, q: MarkQuery): Promise<readonly NormalisedMark[]>;
}
