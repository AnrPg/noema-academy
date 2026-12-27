/**
 * SubmissionStore (plan A1-ASG, part 2, docs/adr/036): a learner's submissions and their parts. It runs inside a
 * tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) decides what that person reads and writes: the learner their own, a class's teachers and the
 * tenant's managers those of the class.
 */
import type { Submission, SubmissionPart, SubmissionVersion } from '../contracts/submissions.ts';

/** A teacher asking for handed-in work again: the version handed in, and the due time of the next (null: none). */
export interface Reopening {
  readonly submission: Submission;
  readonly by: string;
  readonly reason: string;
  readonly nextDueAt: number | null;
  readonly at: number;
}

export interface SubmissionStore {
  /** Start the person's submission (refused unless it is theirs); false when it exists already. */
  start(s: Submission): Promise<boolean>;
  /** The submission of a learner for an assignment, if the person may see it. */
  of(assignmentId: string, learnerId: string): Promise<Submission | null>;
  get(id: string): Promise<Submission | null>;
  /** The submissions of an assignment the person may see. */
  forAssignment(assignmentId: string): Promise<readonly Submission[]>;
  /** Hand it in (the learner's own, once): false when it was handed in already, or is not theirs to hand in. */
  handIn(s: Submission): Promise<boolean>;
  addPart(p: SubmissionPart): Promise<void>;
  parts(submissionId: string): Promise<readonly SubmissionPart[]>;
  /** The parts of several submissions at once (a teacher's list), those the person may see, by submission and time. */
  partsOf(submissionIds: readonly string[]): Promise<readonly SubmissionPart[]>;
  /** The upload is done (its size checked by the caller). */
  markUploaded(partId: string, at: number): Promise<void>;
  /**
   * Ask for handed-in work again (a teacher of its class or a manager): the hand-in is kept as a version, and the
   * submission opens as the next version. The new version, or null when that version is no longer the one handed in.
   */
  reopen(r: Reopening): Promise<number | null>;
  /** The earlier versions, the oldest first. */
  versions(submissionId: string): Promise<readonly SubmissionVersion[]>;
}

/** The worker's side: files whose rows are gone (an erasure, the retention sweep) and must leave the file store. */
export interface FileGarbage {
  /** Up to `limit` files to remove, whose time has come (a logo a tenant's branding shows is struck off instead). */
  take(limit: number): Promise<readonly { readonly id: number; readonly bucket: string; readonly path: string }[]>;
  done(ids: readonly number[]): Promise<void>;
}
