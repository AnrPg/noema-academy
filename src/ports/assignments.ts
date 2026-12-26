/**
 * AssignmentStore (plan A1-ASG, docs/adr/035): assignments, their per-learner variants and extensions. It runs inside
 * a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) decides what that person reads and writes: a class's teachers and the tenant's managers make
 * and run its assignments; a learner reads those published to them, with their own variant and extension.
 */
import type { Assignment, AssignmentVariant, Extension, LatePolicy, WorkKind } from '../contracts/assignments.ts';
import type { Group } from '../contracts/groups.ts';

/**
 * A bound on a learner's published assignments (S2-16): `since`, only those whose learner's own due time may still be
 * at or after it (the assignment's, its variant's extra days, the learner's extension) or that the learner was asked to
 * hand in again and has not yet; `limit`, at most this many, the newest due first.
 */
export interface DueBound {
  readonly since?: number | null;
  readonly limit?: number;
}

export interface AssignmentStore {
  /** A draft, made by the person as a teacher of its class or a manager (refused otherwise). */
  create(a: Assignment): Promise<void>;
  /** An assignment the person may see (null otherwise). */
  get(id: string): Promise<Assignment | null>;
  /** The class's assignments the person may see, by due time (the newest first). */
  forClass(classId: string): Promise<readonly Assignment[]>;
  /** The tenant's assignments the person may see, by due time (the newest first). */
  forTenant(tenantId: string): Promise<readonly Assignment[]>;
  /** draft → published; false when it was not a draft. */
  publish(id: string, at: number): Promise<boolean>;
  setLatePolicy(id: string, policy: LatePolicy): Promise<void>;
  /** How long it is expected to take (null: not estimated) and whether it is homework or a test (S1-ASG). */
  setEstimate(id: string, minutes: number | null, kind: WorkKind): Promise<void>;
  /** Set (or replace) a learner's variant. */
  setVariant(v: AssignmentVariant): Promise<void>;
  /** Grant (or replace) a learner's extension. */
  grantExtension(x: Extension): Promise<void>;
  /** The variants and extensions of an assignment the person may see (a teacher: all; a learner: their own). */
  variants(assignmentId: string): Promise<readonly AssignmentVariant[]>;
  extensions(assignmentId: string): Promise<readonly Extension[]>;
  /** The published assignments of the tenant addressed to a learner (whole-class ones and those naming them) that the
   *  person may see, by due time (the newest first). */
  publishedFor(tenantId: string, learnerId: string, bound?: DueBound): Promise<readonly Assignment[]>;
  /** A learner's variants and extensions in the tenant that the person may see, read at once. */
  termsOf(
    tenantId: string,
    learnerId: string,
  ): Promise<{ readonly variants: readonly AssignmentVariant[]; readonly extensions: readonly Extension[] }>;
  /**
   * Replace an assignment's groups (a teacher of its class or a manager, in their own name): refused once work on it
   * has started, or when a learner would be in two groups. An empty list leaves it as each learner's own work.
   */
  setGroups(assignmentId: string, groups: readonly Group[]): Promise<void>;
  /** The groups of an assignment the person may see (its class's members, the tenant's managers), by number. */
  groups(assignmentId: string): Promise<readonly Group[]>;
}
