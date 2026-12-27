/**
 * RetentionStore (plan M2-RET, docs/adr/023): a tenant's retention periods, erasure requests and the saga's steps. It runs
 * inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) decides what that person reads and writes. The steps themselves run in the database's own
 * functions (inst.erase_step, inst.erasure_finish), as the person who asked, and an adapter without a database keeps the
 * same rules in code.
 */
import type { ErasureContext, ErasureRequest, ErasureStep, ExportPart, RetentionPolicy } from '../contracts/retention.ts';

export interface StepResult {
  readonly erased: Readonly<Record<string, number>>;
  readonly anonymised: Readonly<Record<string, number>>;
  readonly retained: readonly string[];
}

/** The part of an export the asker may not read row by row (inst.export_subject). */
export interface SubjectRecord {
  readonly membership: { readonly roles: readonly string[]; readonly status: string; readonly since: number } | null;
  readonly relations: readonly { readonly subjectId: string; readonly relation: string; readonly objectId: string }[];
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
  /**
   * Run one step, as the person who asked (done once; again: what it did). Null: no open request of theirs, or the
   * person to erase is an active owner by now (the request then fails).
   */
  eraseStep(id: string, context: ErasureContext, at: number): Promise<StepResult | null>;
  /**
   * The request's completion entry, written by `service:erasure` (phase-2 review S1-13): for an open request of the person
   * named in the unit of work who holds no membership any more, so the audit log refuses their own entry. False: no open
   * request of theirs.
   */
  completionEntry(id: string, correlationId: string | null, at: number): Promise<boolean>;
  /** Close the request once every context has its step; the receipt then names the person no more. */
  finishErasure(id: string, at: number): Promise<boolean>;
  /**
   * Every part of EXPORT_PARTS: the rows each context holds about the subject (fields in camelCase), for the same callers
   * as subjectRecord (null otherwise).
   */
  exportParts(
    tenantId: string,
    subjectId: string,
  ): Promise<Readonly<Record<ExportPart, readonly Readonly<Record<string, unknown>>[]>> | null>;
  /** The subject's membership and relations, for the subject or a guardian of a marked learner (null otherwise). */
  subjectRecord(tenantId: string, subjectId: string): Promise<SubjectRecord | null>;
  /**
   * Delete what is older than its tenant's period (Postgres: never later than the database's own clock); the rows deleted per
   * category. `limit`: at most that many per category in this unit of work (phase-2 review S1-27; an adapter that holds
   * no locks may take them all). `categories`: only these (R2-S1-05: the next pass runs only those that reached the
   * limit); the outsiders' refusals older than 90 days go too (`security_events`, R2-S1-06).
   * A child's sign-in's counts of one client go once their window and wait are over (`sign_in_clients`, phase-4 review S1-19).
   */
  sweep(now: number, limit?: number, categories?: readonly string[]): Promise<Readonly<Record<string, number>>>;
}
