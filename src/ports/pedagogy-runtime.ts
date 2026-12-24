/**
 * The stores of pedagogy at run time (plan LX-PED, docs/adr/064). Both run inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts,
 * cloud/sql/institutions/035_pedagogy_runtime.sql) decides:
 *  · PedagogyPolicyStore: a tenant's draft bindings and its published policies. Every member of the tenant reads them;
 *    its owner and admins save bindings and publish. A published policy never changes.
 *  · PredictionStore: a teacher's predictions for a class. Only the teacher who made one reads it (not a manager, not a
 *    co-teacher); a teacher of the class records it in their own name; never changed.
 * Memory: src/adapters/memory/pedagogy-runtime.ts; Postgres: src/adapters/postgres/pedagogy-runtime.ts. Contract:
 * src/ports/contract/pedagogy-runtime.contract.ts.
 */
import type { ClassPrediction, PublishedPolicy, SavedBinding } from '../contracts/pedagogy-runtime.ts';

export interface PedagogyPolicyStore {
  /** The tenant's draft bindings, by term (none: it runs on the defaults). */
  bindings(tenantId: string): Promise<readonly SavedBinding[]>;
  /**
   * Save one binding if its stored revision is still `expected` (0: none stored yet); false when it moved on. Refused when
   * the person does not manage the tenant.
   */
  saveBinding(b: SavedBinding, expected: number): Promise<boolean>;
  /** The tenant's published policies, oldest first. */
  policies(tenantId: string): Promise<readonly PublishedPolicy[]>;
  /** Keep a published policy, once: false when the tenant has that id already. Refused for a non-manager. */
  publish(p: PublishedPolicy): Promise<boolean>;
}

export interface PredictionStore {
  /** Keep a prediction (its id is new). Refused unless the person is a teacher of the class and its author. */
  record(p: ClassPrediction): Promise<void>;
  /** The person's own predictions in the tenant (one class, or all; one lesson's, or all), newest first. */
  mine(tenantId: string, classId: string | null, limit: number, lessonRef?: string | null): Promise<readonly ClassPrediction[]>;
}
