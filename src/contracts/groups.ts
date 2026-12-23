/**
 * Group work (plan A1-ASG, part 5, docs/adr/039), context C7: an assignment's groups, shared by the operations'
 * schemas, the AssignmentStore port and its adapters, and the assignments feature.
 *
 *  · A class's teacher forms groups of the learners an assignment is published to, by hand or at random, until work on
 *    it has started. A learner is in at most one group of an assignment.
 *  · A group hands in one submission: any member starts it, sends parts and hands it in, and every member reads it,
 *    its grade and its comments. The grade goes to every member.
 */

export const GROUP_ID_PATTERN = '^gp_[A-Za-z0-9_-]{6,64}$';
export const MAX_GROUP_SIZE = 10;
export const MAX_GROUPS = 250;
export const MAX_GROUP_NAME = 100;

export interface Group {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  /** 1, 2, …: the app shows "Group <number>" in the reader's language when the teacher gave no name */
  readonly number: number;
  readonly name: string | null;
  /** the learners in it, each in no other group of the assignment */
  readonly members: readonly string[];
  readonly formedBy: string;
  readonly formedAt: number;
}
