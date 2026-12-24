/**
 * Peer review (plan A1-ASG, part 6, docs/adr/040), context C7: learners review each other's handed-in work, shared by
 * the operations' schemas, the PeerStore port and its adapters, and the assignments feature.
 *
 *  · A class's teacher asks for 1 to 5 reviews of each handed-in piece of work, from the learners who handed in work.
 *    Nobody reviews their own work, nor their group's. Reviews are anonymous to the authors unless the teacher says
 *    otherwise; the teachers always see who wrote them.
 *  · A review picks a level of the assignment's rubric for every criterion (when it has one) and says something on the
 *    whole. It is the learner's opinion: it never counts as a grade.
 */
import type { Choice } from './feedback.ts';

export const PEER_REVIEW_ID_PATTERN = '^pr_[A-Za-z0-9_-]{6,64}$';
export const MAX_REVIEWS_EACH = 5;
export const MAX_PEER_COMMENT = 5_000;

export type PeerReviewStatus = 'assigned' | 'submitted';

export interface PeerReview {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly submissionId: string;
  readonly reviewerId: string;
  /** the work's authors (its learner, or its group's members): never the reviewer */
  readonly authors: readonly string[];
  readonly anonymous: boolean;
  readonly status: PeerReviewStatus;
  readonly choices: readonly Choice[];
  readonly comment: string;
  readonly assignedBy: string;
  readonly assignedAt: number;
  readonly submittedAt: number | null;
  /** the version of the work handed in when the review was assigned (copied by the store): what the reviewer reads */
  readonly version: number;
}
