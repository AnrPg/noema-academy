/**
 * TeacherReflectionStore (plan TD1-SIM, code Τ4, docs/adr/099): a teacher's reflections after their lessons and their
 * advisor's weekly suggestions. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there;
 * row-level security (TABLE_POLICIES in src/contracts/authz.ts, cloud/sql/institutions/061_tdev_reflection.sql) decides:
 * a person reads and writes only their own rows (no manager, no head teacher, nobody else). Nothing is deleted but by
 * erasure. Memory: src/adapters/memory/tdev-reflection.ts; Postgres: src/adapters/postgres/tdev-reflection.ts. Contract:
 * src/ports/contract/tdev-reflection.contract.ts.
 */
import type { AdvisorSuggestion, Reflection } from '../contracts/tdev-reflection.ts';

export interface ReflectionQuery {
  /** epoch ms: reflections on lessons taught from then on */
  readonly from?: number;
  /** epoch ms: and before then (exclusive) */
  readonly to?: number;
  readonly limit: number;
}

export interface TeacherReflectionStore {
  /**
   * Keep a reflection: a new one when `expected` is 0, or the person's own again when its stored revision is still
   * `expected` (it keeps its id, teacher, class, lesson, plan and creation; its revision moves on by one). False when the
   * revision moved on, the row is another's, or — a new one — the person already has one on that lesson, or on that plan
   * without a lesson (unique: two first saves at once, the second finds the first; review R1-11).
   */
  saveReflection(r: Reflection, expected: number): Promise<boolean>;
  /** One of the person's reflections (null: none, or another's). */
  reflection(id: string): Promise<Reflection | null>;
  /** The person's reflection on a lesson, or on a plan taught without a lesson (lessonId null). */
  reflectionOn(tenantId: string, lessonId: string | null, planId: string | null): Promise<Reflection | null>;
  /** The person's reflections in the tenant, the latest taught first. */
  reflections(tenantId: string, q: ReflectionQuery): Promise<readonly Reflection[]>;
  /** Keep the week's suggestion, once: false when the person has one for that week already. */
  addSuggestion(s: AdvisorSuggestion): Promise<boolean>;
  /** The person's suggestion for an ISO week (null: none, or another's). */
  suggestion(tenantId: string, week: string): Promise<AdvisorSuggestion | null>;
  /** The person's suggestions, the latest week first. */
  suggestions(tenantId: string, limit: number): Promise<readonly AdvisorSuggestion[]>;
  /** Write a suggestion's measured outcome, once: false when it was measured already (or is another's). */
  setOutcome(id: string, outcome: { readonly value: 0 | 1; readonly at: number }): Promise<boolean>;
}
