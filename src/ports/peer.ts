/**
 * PeerStore (plan A1-ASG, part 6, docs/adr/040): the peer reviews of an assignment's submissions. It runs inside a
 * tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) and the triggers of cloud/sql/institutions/017_peer.sql decide: a class's teachers and the
 * tenant's managers assign reviews, in their own name, of handed-in work, never to its authors; a reviewer reads and
 * submits their own, once; the authors read those submitted on their work.
 */
import type { PeerReview } from '../contracts/peer.ts';
import type { Submission, SubmissionPart } from '../contracts/submissions.ts';

export interface PeerStore {
  /** Assign reviews (refused for work not handed in, or to one of its authors). */
  assign(reviews: readonly PeerReview[]): Promise<void>;
  /** The reviews of an assignment the person may see, by submission and reviewer. */
  reviews(assignmentId: string): Promise<readonly PeerReview[]>;
  /** The reviewer submits their review, once (false: not theirs, or submitted already). */
  submit(r: Pick<PeerReview, 'id' | 'choices' | 'comment'> & { readonly at: number }): Promise<boolean>;
  /** The reviews submitted on the person's own work (theirs or their group's), with no reviewer named on an anonymous one
   *  (reviewerId and assignedBy empty) and no authors: the authors read them only this way. */
  feedbackOn(assignmentId: string): Promise<readonly PeerReview[]>;
  /** The work a reviewer was asked to review (the version handed in when it was assigned: its text, results and parts),
   *  or null when not theirs. */
  work(reviewId: string): Promise<{ readonly submission: Submission; readonly parts: readonly SubmissionPart[] } | null>;
}
