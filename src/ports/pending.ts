/**
 * PendingWorkStore (plan A1-BOARD, docs/adr/046): the read model of the pending-work board, read from the assignments'
 * own tables when asked (cloud/sql/institutions/023_pending.sql). It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security decides what that person reads: a class's
 * teachers and the tenant's managers the class's work, a learner their own. A guardian reads their ward's through
 * `wardWork`, which leaves out the work itself.
 */
import type { ReviewFact, WardClass, WorkFact } from '../contracts/pending.ts';

export interface PendingScope {
  readonly tenantId: string;
  /** null: every class the person may read */
  readonly classIds: readonly string[] | null;
  /** null: every learner the person may read */
  readonly learnerId: string | null;
  /** epoch ms: leave out assignments due before then that have no work handed in (null or absent: no bound) */
  readonly since?: number | null;
}

export interface PendingWorkStore {
  /**
   * A fact per published assignment of the scope and learner it addresses (the class's current learners, those it
   * names, the authors of work already started), as far as the person may read them; by class, due time, assignment
   * and learner.
   */
  work(scope: PendingScope): Promise<readonly WorkFact[]>;
  /** The same for the person's ward (they are the learner's guardian), without the work's ids; empty otherwise. */
  wardWork(tenantId: string, learnerId: string, since?: number | null): Promise<readonly WorkFact[]>;
  /** The classes the person's ward is enrolled in now, with their titles, by title (the person is the learner's
   *  guardian); empty otherwise. */
  wardClasses(tenantId: string, learnerId: string): Promise<readonly WardClass[]>;
  /** The peer reviews the person was asked to write in the tenant and has not submitted, the oldest first. */
  reviewsToWrite(tenantId: string): Promise<readonly ReviewFact[]>;
}
