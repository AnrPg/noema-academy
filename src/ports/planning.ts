/**
 * LessonPlanStore (plan PD2-PLAN, docs/adr/060): a tenant's learning outcomes, the frameworks they came with, their maps
 * to items and to other outcomes, and its lesson plans. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as
 * the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and the trigger of
 * cloud/sql/institutions/033_lesson_plans.sql decide: a tenant's members read its outcomes, frameworks and maps; its
 * teachers and managers define and map outcomes in their own name, its managers import frameworks; a plan is read by its
 * author, the teachers of its class and the managers, and once published by the class's learners; it changes only while
 * a draft (its author, a teacher of its class, a manager), is published once, and then never changes.
 * Memory: src/adapters/memory/planning.ts; Postgres: src/adapters/postgres/planning.ts. Contract:
 * src/ports/contract/planning.contract.ts.
 */
import type { LearningOutcome, LessonPlan, OutcomeFramework, OutcomeMap, PlanStatus } from '../contracts/planning.ts';

/** where an outcome stands in the order outcomes are listed (framework, code, made, id; no framework or code: '') */
export interface OutcomeKey {
  readonly frameworkId: string;
  readonly code: string;
  readonly madeAt: number;
  readonly id: string;
}

export interface OutcomeQuery {
  readonly frameworkId?: string;
  readonly subject?: string;
  /** only the outcomes after this one in the order (a page's cursor; phase-3 review S1-06) */
  readonly after?: OutcomeKey;
  readonly limit: number;
}

/** where a plan stands in the order plans are listed (the newest change first, then by id) */
export interface PlanKey {
  readonly updatedAt: number;
  readonly id: string;
}

export interface PlanQuery {
  readonly classId?: string;
  readonly status?: PlanStatus;
  /**
   * true: only the archived plans; absent or false: only those not archived (phase-3 review S3-05); null: both, archived
   * or not (a learner's list: archiving is the staff's tidying and never takes a plan from its learners, round 3 S1R3-07)
   */
  readonly archived?: boolean | null;
  /** only the plans this person made (the list's "Mine", counted by the store: phase-3 review round 3 S2-3-05) */
  readonly madeBy?: string;
  /** only the plans after this one in the order (a page's cursor; phase-3 review S1-06) */
  readonly after?: PlanKey;
  readonly limit: number;
}

export interface LessonPlanStore {
  /** Keep an outcome (its id is new); never changed. */
  addOutcome(o: LearningOutcome): Promise<void>;
  /** The outcomes named, as the person may read them (ids not found are left out). */
  outcomesById(tenantId: string, ids: readonly string[]): Promise<readonly LearningOutcome[]>;
  /** A tenant's outcomes, by framework and code, then by when they were made. */
  outcomes(tenantId: string, q: OutcomeQuery): Promise<readonly LearningOutcome[]>;
  /** The framework kept under this name and version, or null. */
  framework(tenantId: string, name: string, version: string): Promise<OutcomeFramework | null>;
  /** A tenant's frameworks, as the person may read them, newest import first. */
  frameworks(tenantId: string): Promise<readonly OutcomeFramework[]>;
  /** Keep a framework and its outcomes together (the outcomes name it). */
  addFramework(f: OutcomeFramework, outcomes: readonly LearningOutcome[]): Promise<void>;
  /** Keep a map of an outcome; never changed. */
  addMap(m: OutcomeMap): Promise<void>;
  /** The maps of these outcomes (as the outcome or as the target). */
  maps(tenantId: string, outcomeIds: readonly string[]): Promise<readonly OutcomeMap[]>;
  /** Keep a new plan (a draft, revision 1). */
  createPlan(p: LessonPlan): Promise<void>;
  /** A plan the person may read, or null. */
  plan(id: string): Promise<LessonPlan | null>;
  /**
   * Plans the person may read in a tenant, the newest change first; discarded ones only when `status` asks for them,
   * archived ones only when `archived` does.
   */
  plans(tenantId: string, q: PlanQuery): Promise<readonly LessonPlan[]>;
  /**
   * How many plans the person may read serve each of the outcomes named (a plan's `outcomes`), published and drafts,
   * never archived drafts (S3-05) but archived published plans, which were taught (round 3 S2-3-09), optionally one class's; counted by the store, not by reading the plans (phase-3 review S1-13). Outcomes no plan
   * serves are left out.
   */
  coverage(
    tenantId: string,
    outcomeIds: readonly string[],
    q: { readonly classId?: string },
  ): Promise<readonly { readonly outcomeId: string; readonly published: number; readonly drafts: number }[]>;
  /**
   * Of the items named, those a published plan the person may read, archived or not (round 3 S2-3-09), places in one of its phases (optionally one
   * class's plans): an item mapped to an outcome is taught only then (review S2-13). Found by the store, not by
   * reading the plans (phase-3 review S1-13).
   */
  placed(
    tenantId: string,
    items: readonly { readonly subject: string; readonly item: string }[],
    q: { readonly classId?: string },
  ): Promise<readonly { readonly subject: string; readonly item: string }[]>;
  /** Replace a draft's content from the revision read (its revision grows by one); false: not a draft, moved on or not allowed. */
  savePlan(p: LessonPlan, expectedRevision: number): Promise<boolean>;
  /**
   * Publish a draft from the revision read; the person who asks is its publisher. False: not a draft, moved on or not
   * allowed. An AI draft settles its own pending review item as approved by them; one a manager rejected (aiRejected)
   * is refused (it throws). `at` is the time kept in memory; Postgres keeps the database's own clock (038).
   */
  publishPlan(id: string, at: number, expectedRevision: number): Promise<boolean>;
  /**
   * Discard a draft from the revision read (phase-3 review S1-11): it is never published. An AI draft settles its own
   * pending review item as rejected by the person who asks. False: not a draft, moved on or not allowed.
   */
  discardPlan(id: string, at: number, expectedRevision: number): Promise<boolean>;
  /**
   * Archive a draft or a published plan (`at`), or unarchive it (null) (phase-3 review S3-05): nothing else about it
   * changes, its revision neither. False: no such plan the person may change, discarded, or already so.
   */
  setArchived(id: string, at: number | null): Promise<boolean>;
  /**
   * Delete a draft that was never published, from the revision read (S3-05). An AI draft settles its own pending review
   * item as rejected by the person who asks, as discarding does; `at` is the time kept in memory (Postgres: its clock). False: not a draft, moved on or not allowed.
   */
  deletePlan(id: string, at: number, expectedRevision: number): Promise<boolean>;
}
