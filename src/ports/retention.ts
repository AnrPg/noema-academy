/**
 * RetentionStore (plan M2-RET, docs/adr/023): a tenant's retention periods, erasure requests and the saga's steps. It runs
 * inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) decides what that person reads and writes. The steps themselves run in the database's own
 * functions (inst.erase_step, inst.erasure_finish), as the person who asked, and an adapter without a database keeps the
 * same rules in code.
 */
import type { ErasureContext, ErasureRequest, ErasureStep, RetentionPolicy } from '../contracts/retention.ts';

export interface StepResult {
  readonly erased: Readonly<Record<string, number>>;
  readonly anonymised: Readonly<Record<string, number>>;
  readonly retained: readonly string[];
}

export interface RetentionStore {
  /** The tenant's own periods (a member; [] otherwise). */
  policies(tenantId: string): Promise<readonly RetentionPolicy[]>;
  /** Set a period (a manager; refused otherwise). */
  setPolicy(p: RetentionPolicy): Promise<void>;
  /**
   * Ask for an erasure (refused unless the person may: see the table's rules). False: the person to erase is an owner
   * of the tenant, who hands the tenant over first.
   */
  requestErasure(r: ErasureRequest): Promise<boolean>;
  /** A request the person may see. */
  erasure(id: string): Promise<ErasureRequest | null>;
  steps(id: string): Promise<readonly ErasureStep[]>;
  /** Run one step, as the person who asked (done once; again: what it did). Null: no open request of theirs. */
  eraseStep(id: string, context: ErasureContext, at: number): Promise<StepResult | null>;
  /** Close the request once every context has its step. */
  finishErasure(id: string, at: number): Promise<boolean>;
  /** Delete what is older than its tenant's period; the rows deleted per category. */
  sweep(now: number): Promise<Readonly<Record<string, number>>>;
}
