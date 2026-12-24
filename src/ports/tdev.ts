/**
 * TrainingStore (plans TD0-BASE and LX-TDX, docs/adr/062, 063): a teacher's rehearsals and simulations, and the tenant's
 * switch for teacher development. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named
 * there; row-level security (TABLE_POLICIES in src/contracts/authz.ts, cloud/sql/institutions/034_teacher_dev.sql)
 * decides: a person reads and writes only their own rehearsals and runs (no manager, no head teacher, nobody else); every
 * member reads the tenant's switch, its managers set it. Nothing is ever deleted but by erasure.
 */
import type { Rehearsal, Simulation, TdevSwitch } from '../contracts/tdev.ts';

export interface TrainingStore {
  /** The tenant's switch (null: never set, the default applies). */
  switchOf(tenantId: string): Promise<TdevSwitch | null>;
  /** Set it (refused unless the person manages the tenant). */
  setSwitch(s: TdevSwitch): Promise<void>;
  /** Keep a new rehearsal (refused unless it is the person's own). */
  addRehearsal(r: Rehearsal): Promise<void>;
  /** One of the person's rehearsals (null: none, or another's). */
  rehearsal(id: string): Promise<Rehearsal | null>;
  /** The person's rehearsals in the tenant, newest first. */
  rehearsals(tenantId: string, limit: number): Promise<readonly Rehearsal[]>;
  /** Keep a new simulation (refused unless it is the person's own, at revision 1). */
  addSimulation(s: Simulation): Promise<void>;
  /** One of the person's simulations (null: none, or another's). */
  simulation(id: string): Promise<Simulation | null>;
  /** Save a changed simulation if its stored revision is still `expected`; false when it moved on (or is another's). */
  saveSimulation(s: Simulation, expected: number): Promise<boolean>;
  /** The person's simulations in the tenant (of one rehearsal, when given), oldest first. */
  simulations(tenantId: string, q: { readonly rehearsalId?: string; readonly limit: number }): Promise<readonly Simulation[]>;
}
