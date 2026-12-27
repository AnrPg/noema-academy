/**
 * The school's learning aggregates (plan LX-INST, docs/adr/096). Two ports over cloud/sql/institutions/059_programme_learning.sql:
 *
 *  · ProgrammeLearningStore runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level
 *    security (TABLE_POLICIES in src/contracts/authz.ts) lets the tenant's managers read every unit's coverage and
 *    results, and a person whose role in a unit allows `learning.overview` that unit's and those below it; the run's
 *    window and counts are the tenant's staff's. Nobody writes them but the worker; a manager (or whoever may overview the
 *    school's root unit) only asks for a refresh.
 *  · ProgrammeWork is the worker's: the tenants due a run, their structure and evidence (every learner's, so its
 *    functions are refused to a person), and saving a run with its rows and its event in one transaction.
 */
import type { CloudEvent } from '../contracts/events/cloudevents.ts';
import type {
  CoverageRow,
  MisconceptionRow,
  ProgrammeEvidence,
  ProgrammeRun,
  ProgrammeSources,
  ResultCell,
} from '../contracts/programme.ts';

export interface ProgrammeLearningStore {
  /** The tenant's latest run (null: none yet, or not the person's to read). */
  run(tenantId: string): Promise<ProgrammeRun | null>;
  /** The coverage rows of these units and outcomes the person may read. */
  coverage(tenantId: string, unitIds: readonly string[], outcomeIds: readonly string[]): Promise<readonly CoverageRow[]>;
  /** The result cells of these units and outcomes ('' every outcome together) the person may read; one week, or all (null). */
  cells(tenantId: string, unitIds: readonly string[], outcomeIds: readonly string[], week: number | null): Promise<readonly ResultCell[]>;
  /** The misconception rows of these units the person may read (phase-4 review S3-04), the most widely seen first. */
  misconceptions(tenantId: string, unitIds: readonly string[]): Promise<readonly MisconceptionRow[]>;
  /** Ask the worker for a refresh (a manager's, or a person who may overview the root unit); false: not allowed. */
  requestRefresh(tenantId: string, at: number): Promise<boolean>;
}

export interface ProgrammeWork {
  /**
   * Tenants with a school structure whose switches `school` and `programme_learning` are not off (the tenant's, then the
   * platform's), with no run, a run older than `everyMs`, or a refresh asked for at least `minGapMs` after their run;
   * the oldest first. A tenant whose last run failed waits `minGapMs` after the failure and goes after the others
   * (phase-4 review S1-03).
   */
  due(now: number, everyMs: number, minGapMs: number, limit: number): Promise<readonly string[]>;
  /** A tenant's run failed: when, one more in a row (cleared by the next run that is saved). */
  failed(tenantId: string, now: number): Promise<void>;
  /** A tenant's structure: units, teachers, outcomes (at most `maxOutcomes` + 1), maps, plans, assignments, exams, syllabi, terms. */
  sources(tenantId: string, maxOutcomes: number): Promise<ProgrammeSources>;
  /**
   * The evidence of a window: shared raw answers on mapped items, and approved diagnoses (their states and the
   * misconception codes their distractors show), the newest within the limits.
   */
  evidence(tenantId: string, from: number, to: number, maxAnswers: number, maxDiagnoses: number): Promise<ProgrammeEvidence>;
  /**
   * Replace the tenant's run and its rows, and append the events, in one transaction. A refresh asked for after
   * `startedAt` (while the run was worked out) stays asked for; an older one is answered by this run.
   */
  save(
    run: ProgrammeRun,
    coverage: readonly CoverageRow[],
    cells: readonly ResultCell[],
    misconceptions: readonly MisconceptionRow[],
    events: readonly CloudEvent[],
    startedAt: number,
  ): Promise<void>;
}
