/**
 * The pending-work board (plan A1-BOARD, docs/adr/046), context C19: shared by the operation's schema, the
 * PendingWorkStore port and its adapters, and the analytics feature.
 *
 *  · A read model of the assignments' own tables, read when asked (no copy that could lag behind): a fact per published
 *    assignment and learner it addresses, with the learner's own due time and where their work stands.
 *  · Where it stands at a time is worked out by the domain (src/features/analytics/domain/pending.ts): handed in and
 *    waiting for a grade, still open, late (past due, still taken) or missing (past due, no longer taken).
 */
import type { LatePolicy } from './assignments.ts';

export type WorkStatus = 'none' | 'started' | 'submitted';

/** A learner's work on one published assignment (a group's one submission stands for each of its members). */
export interface WorkFact {
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly title: string;
  readonly learnerId: string;
  /** the learner's own due time for the open version (null: an asked-again version with none) */
  readonly dueAt: number | null;
  readonly latePolicy: LatePolicy;
  /** null: no work started, or a guardian's view (never the work's ids) */
  readonly submissionId: string | null;
  readonly groupId: string | null;
  readonly status: WorkStatus;
  /** the open version (0: no work started) */
  readonly version: number;
  readonly submittedAt: number | null;
  readonly late: boolean;
  /** the newest version that has a grade (null: none) */
  readonly gradedVersion: number | null;
  /** the teacher excused the learner from it (their variant says so): it is not pending */
  readonly excused: boolean;
}

/** How long past its due time work still counts as late or missing on the board (S2-13); work waiting for a grade
 *  stays until it is graded. */
export const PENDING_WINDOW_DAYS = 60;

/** A class a guardian's ward is enrolled in, with its title. */
export interface WardClass {
  readonly classId: string;
  readonly title: string;
}

/** A peer review the learner was asked to write and has not submitted yet. */
export interface ReviewFact {
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly title: string;
  readonly reviewId: string;
  readonly assignedAt: number;
}

/** Where a learner's work stands at a time. */
export type PendingKind = 'to_grade' | 'open' | 'late' | 'missing';

/** At most this many items per list of the board; the counts are always whole. */
export const MAX_BOARD_ITEMS = 200;
