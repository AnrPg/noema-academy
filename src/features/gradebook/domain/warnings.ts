/**
 * Early warnings (plan S1-GRD, docs/adr/091): the signals of one learner in one class against the school's thresholds,
 * each with what was measured, the threshold and the records it rests on, so a person sees why. Pure: the caller passes
 * the facts and the time. Nothing here infers a feeling or reads a camera or a voice; it counts attendance marks, work
 * and grades.
 */
import type { AbsenceExcuse, AttendanceRecord } from '../../../contracts/lessons.ts';
import type { GradeEntry } from '../../../contracts/gradebook.ts';
import type { WorkFact } from '../../../contracts/pending.ts';
import {
  DEFAULT_THRESHOLDS,
  THRESHOLD_LIMITS as TL,
  type Signal,
  type SignalKind,
  type WarningReview,
  type WarningThresholds,
} from '../../../contracts/grades.ts';
import { FULL } from '../../../contracts/gradebook.ts';
import { statusOf, summarise } from '../../classroom/domain/attendance.ts';
import { kindOf } from '../../analytics/domain/pending.ts';
import { standing } from './book.ts';

const DAY = 86_400_000;

export interface LearnerFacts {
  readonly records: readonly AttendanceRecord[];
  readonly excuses: readonly AbsenceExcuse[];
  readonly work: readonly WorkFact[];
  readonly entries: readonly GradeEntry[];
}

/** Whether thresholds are whole and in range (null: they are). */
export function thresholdsProblem(t: WarningThresholds): 'thresholds' | null {
  const count = (x: number | null) => x === null || (Number.isInteger(x) && x >= 1 && x <= TL.maxCount);
  const bp = (x: number | null) => x === null || (Number.isInteger(x) && x >= 1 && x <= FULL);
  const ok =
    Number.isInteger(t.windowDays) &&
    t.windowDays >= TL.minWindowDays &&
    t.windowDays <= TL.maxWindowDays &&
    bp(t.attendanceRate) &&
    count(t.absences) &&
    count(t.lateArrivals) &&
    count(t.missingWork) &&
    count(t.lateWork) &&
    bp(t.gradeDrop) &&
    Number.isInteger(t.minSignals) &&
    t.minSignals >= 1 &&
    t.minSignals <= TL.maxSignals;
  return ok ? null : 'thresholds';
}

export const withDefaults = (t: Partial<WarningThresholds>): WarningThresholds => ({ ...DEFAULT_THRESHOLDS, ...t });

const sig = (kind: SignalKind, params: Record<string, number>, refs: readonly string[]): Signal => ({
  kind,
  key: `inst.grades.signal.${kind}`,
  params,
  refs: [...new Set(refs)].sort(),
});
const mean = (xs: readonly number[]): number => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);

/** The signals of a learner at `now` (in SIGNAL_KINDS order); a warning when there are at least `minSignals`. */
export function signalsOf(f: LearnerFacts, t: WarningThresholds, now: number): readonly Signal[] {
  const from = now - t.windowDays * DAY;
  const out: Signal[] = [];
  const window = f.records.filter(r => r.lessonAt >= from && r.lessonAt <= now);
  const statuses = window.map(r => ({ r, s: statusOf(r, f.excuses) }));
  const att = summarise(statuses.map(x => x.s));
  const days = t.windowDays;
  if (t.attendanceRate !== null && att.rate !== null && att.rate < t.attendanceRate)
    out.push(
      sig(
        'attendance_rate',
        { rate: att.rate, threshold: t.attendanceRate, lessons: att.lessons - att.excused, days },
        statuses.filter(x => x.s === 'absent').map(x => x.r.lessonId),
      ),
    );
  const absent = statuses.filter(x => x.s === 'absent');
  if (t.absences !== null && absent.length >= t.absences)
    out.push(
      sig(
        'absences',
        { count: absent.length, threshold: t.absences, days },
        absent.map(x => x.r.lessonId),
      ),
    );
  const late = statuses.filter(x => x.s === 'late');
  if (t.lateArrivals !== null && late.length >= t.lateArrivals)
    out.push(
      sig(
        'late_arrivals',
        { count: late.length, threshold: t.lateArrivals, days },
        late.map(x => x.r.lessonId),
      ),
    );
  const missing = f.work.filter(w => w.dueAt !== null && w.dueAt >= from && kindOf(w, now) === 'missing');
  if (t.missingWork !== null && missing.length >= t.missingWork)
    out.push(
      sig(
        'missing_work',
        { count: missing.length, threshold: t.missingWork, days },
        missing.map(w => w.assignmentId),
      ),
    );
  const lateWork = f.work.filter(
    w =>
      !w.excused &&
      ((w.status === 'submitted' && w.late && w.submittedAt !== null && w.submittedAt >= from) ||
        (w.dueAt !== null && w.dueAt >= from && kindOf(w, now) === 'late')),
  );
  if (t.lateWork !== null && lateWork.length >= t.lateWork)
    out.push(
      sig(
        'late_work',
        { count: lateWork.length, threshold: t.lateWork, days },
        lateWork.map(w => w.assignmentId),
      ),
    );
  if (t.gradeDrop !== null) {
    const mid = now - Math.round((t.windowDays * DAY) / 2);
    const counted = standing(f.entries).filter(e => e.takenAt >= from && e.takenAt <= now);
    const earlier = counted.filter(e => e.takenAt < mid);
    const recent = counted.filter(e => e.takenAt >= mid);
    if (earlier.length >= 2 && recent.length >= 2) {
      const a = mean(earlier.map(e => e.score));
      const b = mean(recent.map(e => e.score));
      if (a - b >= t.gradeDrop)
        out.push(
          sig(
            'grade_drop',
            { earlier: a, recent: b, drop: a - b, threshold: t.gradeDrop, days },
            counted.map(e => e.id),
          ),
        );
    }
  }
  return out.length >= t.minSignals ? out : [];
}

/**
 * Where a warning stands: reviewed while a review of the learner in the class, younger than the window, saw every kind
 * of signal there is now; new otherwise (a new kind of signal, or the review is old).
 */
export function reviewOf(
  signals: readonly Signal[],
  reviews: readonly WarningReview[],
  t: WarningThresholds,
  now: number,
): WarningReview | null {
  const kinds = new Set(signals.map(s => s.kind));
  const latest = [...reviews].sort((a, b) => b.reviewedAt - a.reviewedAt || (a.id < b.id ? 1 : -1))[0];
  if (!latest || now - latest.reviewedAt > t.windowDays * DAY) return null;
  const seen = new Set(latest.signals.map(s => s.kind));
  return [...kinds].every(k => seen.has(k)) ? latest : null;
}
