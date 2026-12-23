/**
 * A grade as an event of the learner's own learning log (plan A1-ASG, docs/adr/041): `tutor.exercise_graded`, the same
 * kind the Claude tutor writes, so the app's model of the learner counts it. Only when the learner's share contract
 * with the class lets that kind of event about that subject through (docs/adr/018): what the class and the learner
 * share goes both ways, and nothing else does. Pure.
 */
import type { Assignment } from '../../../contracts/assignments.ts';
import type { Grade } from '../../../contracts/feedback.ts';
import { covers, type ShareContract } from '../../../contracts/share.ts';

/** What the learner's device appends to their log (it adds the envelope: account, device, day). */
export interface GradeLogEvent {
  readonly type: 'tutor.exercise_graded';
  /** one per grade, so the same grade read again is the same event */
  readonly id: string;
  /** the study pack the assignment comes from */
  readonly subject: string;
  readonly item: string;
  /** the log's clock stamp: the grading time */
  readonly hlc: string;
  readonly data: { readonly ok: boolean; readonly score: number };
}

/** a grade counts as right from half of the points on */
const PASS = 0.5;

/** The log's stamp for a time (epoch ms), as the connector stamps the tutor's grades. */
export const stampOf = (at: number): string => `${String(at).padStart(15, '0')}-00000-noema-api`;

/**
 * The event of the grade that counts for this learner (a group's members each get it), or null: no points to grade by, work not from a study pack, or no accepted
 * contract of this learner in this class that names tutor.exercise_graded and covers the pack at the grading time.
 */
export function gradeLogEvent(a: Assignment, g: Grade, learnerId: string, contracts: readonly ShareContract[]): GradeLogEvent | null {
  if (a.source.kind !== 'pack' || g.maxPoints <= 0) return null;
  const score = Math.round(Math.min(1, Math.max(0, g.final / g.maxPoints)) * 1000) / 1000;
  const e = {
    type: 'tutor.exercise_graded' as const,
    id: `assign-${g.id}`.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 120),
    subject: a.source.packId,
    item: `assign:${a.id}`,
    hlc: stampOf(g.gradedAt),
    data: { ok: score >= PASS, score },
  };
  const allowed = contracts.some(
    c => c.status === 'accepted' && c.personId === learnerId && (c.classId === null || c.classId === a.classId) && covers(c, e),
  );
  return allowed ? e : null;
}
