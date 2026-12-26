/**
 * Progress reports for families (plan S1-GRD, docs/adr/091): the facts of a learner's period in a class, and the steps
 * a report goes through. Pure.
 *
 *  · Facts: the weighted mean of the period's grades (the gradebook's own rule, src/features/gradebook/domain/book.ts),
 *    each category's mean, the outcomes reached of those graded, attendance (S1-CLS: an excused absence is excused) and
 *    the work due in the period (handed in, late, missing, excused).
 *  · Steps: draft → in review → approved → sent. A person submits a draft for review, approves a draft or a report in
 *    review (it needs a comment), and returns one in review or approved to draft; an edit of an approved report returns
 *    it to draft. A sent report never changes. Sending is the publish operation's.
 */
import type { Category, GradeEntry } from '../../../contracts/gradebook.ts';
import type { AbsenceExcuse, AttendanceRecord } from '../../../contracts/lessons.ts';
import type { WorkFact } from '../../../contracts/pending.ts';
import type { ReportFacts, ReportStatus, ReportStep } from '../../../contracts/grades.ts';
import type { ScaleDef } from '../../../contracts/gradebook.ts';
import { finalGrade, outcomeProgress, standing } from './book.ts';
import { passes, toLabel } from './scales.ts';
import { statusOf, summarise } from '../../classroom/domain/attendance.ts';
import { kindOf } from '../../analytics/domain/pending.ts';

export interface PeriodFacts {
  readonly categories: readonly Category[];
  readonly scaleId: string;
  readonly scale: ScaleDef;
  readonly mastery: number;
  readonly entries: readonly GradeEntry[];
  readonly records: readonly AttendanceRecord[];
  readonly excuses: readonly AbsenceExcuse[];
  readonly work: readonly WorkFact[];
}

/** The facts of the period [from, to) at `now`. */
export function reportFacts(f: PeriodFacts, from: number, to: number, now: number): ReportFacts {
  const inPeriod = standing(f.entries).filter(e => e.takenAt >= from && e.takenAt < to);
  const g = finalGrade(f.categories, inPeriod);
  const progress = outcomeProgress(inPeriod, f.mastery);
  const att = summarise(f.records.filter(r => r.lessonAt >= from && r.lessonAt < to).map(r => statusOf(r, f.excuses)));
  const due = f.work.filter(w => w.dueAt !== null && w.dueAt >= from && w.dueAt < to);
  const at = Math.min(now, to);
  return {
    scale: f.scaleId,
    final: g.final,
    finalLabel: g.final !== null ? toLabel(f.scale, g.final) : null,
    passes: g.final !== null ? passes(f.scale, g.final) : null,
    categories: g.categories.map(c => ({
      key: c.key,
      name: f.categories.find(x => x.key === c.key)?.name ?? c.key,
      entries: c.entries,
      mean: c.mean,
    })),
    outcomes: { reached: progress.filter(p => p.mastered).length, total: progress.length },
    attendance: att,
    work: {
      due: due.length,
      handedIn: due.filter(w => w.status === 'submitted').length,
      late: due.filter(w => !w.excused && w.status === 'submitted' && w.late).length,
      missing: due.filter(w => !w.excused && w.status !== 'submitted' && kindOf(w, at) === 'missing').length,
      excused: due.filter(w => w.excused).length,
    },
  };
}

/** The status a step leads to from `status`, or null when the step does not apply. */
export function stepTo(status: ReportStatus, step: ReportStep): ReportStatus | null {
  if (step === 'submit') return status === 'draft' ? 'in_review' : null;
  if (step === 'approve') return status === 'draft' || status === 'in_review' ? 'approved' : null;
  return status === 'in_review' || status === 'approved' ? 'draft' : null;
}

/** The status after a change of the comment: an approved report goes back to draft; a sent one cannot change. */
export const afterEdit = (status: ReportStatus): ReportStatus | null =>
  status === 'sent' ? null : status === 'approved' ? 'draft' : status;
