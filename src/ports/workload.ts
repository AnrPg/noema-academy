/**
 * WorkloadStore (plan S1-ASG, docs/adr/086): the load limits a school and its units set, the load of learners across
 * every class they are in, the record of work published over a limit, and the oral checks of authenticity. It runs
 * inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts) and cloud/sql/institutions/050_workload.sql decide:
 *  · every member reads the limits; a manager sets the school's (scope `school`), a person who may `unit.manage` in the
 *    unit (or above) sets the unit's own (scope `unit`); a limit above one of a unit above it, or a unit's own above the
 *    school's on the same unit, is refused (input.constraint, rule limit_raises);
 *  · the load of a learner across all their classes is read through inst.learner_load: only for the person themselves,
 *    or for a learner the person may `learner.view` (a manager, a role in a unit above the learner, a teacher of a class
 *    they are in now); ids, due times and estimates only, never a title;
 *  · an oral check is read and kept by its class's teachers and the tenant's managers (read also by those who oversee
 *    the class); the learner reads their own once it is scheduled; one open check per piece of work; its states move
 *    flagged → scheduled → done, or to cancelled (input.constraint, rule oral_check_state, otherwise).
 * A write the rules refuse throws. Memory: src/adapters/memory/workload.ts; Postgres: src/adapters/postgres/workload.ts.
 * Contract: src/ports/contract/workload.contract.ts.
 */
import type { LimitScope, LoadEntry, LoadOverride, OralCheck, OralCheckState, UnitLoadLimits } from '../contracts/workload.ts';

export interface OralCheckQuery {
  readonly classId?: string;
  readonly learnerId?: string;
  readonly states?: readonly OralCheckState[];
}

export interface WorkloadStore {
  /** Every limit of the tenant, by unit and scope. */
  limits(tenantId: string): Promise<readonly UnitLoadLimits[]>;
  /** Keep a unit's limits of one scope (replacing them). */
  saveLimits(l: UnitLoadLimits): Promise<void>;
  /** Take a unit's limits of one scope away; false: there were none (or the person may not). */
  clearLimits(tenantId: string, unitId: string, scope: LimitScope): Promise<boolean>;
  /**
   * The published work due for these learners in [from, to) by their own due time, across every class of the tenant
   * they are in now; excused work left out. Learners the person may not weigh are left out.
   */
  loadOf(tenantId: string, learnerIds: readonly string[], from: number, to: number): Promise<readonly LoadEntry[]>;
  /** Keep the record of work published over a limit (once per assignment). */
  recordOverride(o: LoadOverride): Promise<void>;
  /** The records of the classes the person may see, published in [from, to). */
  overrides(tenantId: string, from: number, to: number): Promise<readonly LoadOverride[]>;

  addOralCheck(c: OralCheck): Promise<void>;
  oralCheck(tenantId: string, id: string): Promise<OralCheck | null>;
  /** The checks the person may see, the newest first. */
  oralChecks(tenantId: string, q: OralCheckQuery): Promise<readonly OralCheck[]>;
  /** Keep a changed check if it is still at revision `expected` (its state, time, place, notes and outcome; what it is
      about and why it was asked are never written); false: it moved on, or the person may not. */
  saveOralCheck(c: OralCheck, expected: number): Promise<boolean>;
}
