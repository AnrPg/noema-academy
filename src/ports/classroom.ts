/**
 * ClassroomStore (plan C4-SPACE, docs/adr/018): class spaces, their streams and the Roadmaps attached to them. It runs
 * inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts, rule inClass) decides what that person reads and writes: a class's members see it, its
 * teachers and the tenant's managers run it.
 */
import type { ClassPost, ClassRoadmap, ClassSpace } from '../contracts/classroom.ts';
import type { Enrolment } from '../contracts/enrolment.ts';

/** Where the person stands in a class (as inst.person_in_class answers). */
export interface ClassStanding {
  readonly teacher: boolean;
  readonly member: boolean;
}

export interface ClassroomStore {
  /** Refused unless the person makes it as a manager or a teacher of the tenant. */
  createSpace(s: ClassSpace): Promise<void>;
  /** A class the person may see (null otherwise). */
  space(id: string): Promise<ClassSpace | null>;
  /** The tenant's classes the person may see, newest first. */
  spaces(tenantId: string): Promise<readonly ClassSpace[]>;
  standing(tenantId: string, classId: string): Promise<ClassStanding>;
  /** The person's standing in every class of the tenant they may see, by class id, in one read. */
  standings(tenantId: string): Promise<ReadonlyMap<string, ClassStanding>>;
  /** May the person write in the tenant's classes now: not while their erasure is open. Call it first in a writing unit
   *  of work: it holds off the erasure's steps until the unit of work ends. */
  writable(tenantId: string): Promise<boolean>;
  /** Refused unless the person teaches the class or manages the tenant; the stream gives it its place (seq). */
  post(p: Omit<ClassPost, 'seq'>): Promise<ClassPost>;
  /** A page of the stream, newest first: posts before `before` (a seq; null: from the newest). */
  stream(classId: string, before: number | null, limit: number): Promise<readonly ClassPost[]>;
  /** The pinned posts, newest first. */
  pinned(classId: string): Promise<readonly ClassPost[]>;
  /** Attach a Roadmap (as a teacher or a manager); false when it is attached already. */
  attach(r: ClassRoadmap): Promise<boolean>;
  roadmaps(classId: string): Promise<readonly ClassRoadmap[]>;
  /** The class's current enrolments the person may see (a teacher and a manager see all, a member their own). */
  members(classId: string): Promise<readonly Enrolment[]>;
}
