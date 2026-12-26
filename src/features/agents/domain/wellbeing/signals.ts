/**
 * The signals of a wellbeing alert (plan S1-LRS, docs/adr/094): explainable patterns that are not sensitive in themselves,
 * worked out from the times of a learner's hand-ins and the marks of their lessons against the school's thresholds — each
 * with what was measured, the threshold and the records it rests on, so a person sees why. Pure: the caller passes the facts,
 * the time and the school's time zone. Nothing here infers a feeling, reads a camera, a microphone or a voice, or reads what
 * the learner wrote.
 *
 *  · activity_drop: the hand-ins of the recent half of the window fell by at least the threshold's share from the earlier
 *    half (which had at least `minActivity`);
 *  · attendance_drop: the attendance rate (present or late, of the lessons not excused) fell by at least the threshold
 *    between the halves (each with at least `minLessons` lessons not excused);
 *  · late_nights: at least the threshold's hand-ins in the window at night in the school's time (nightFrom to nightTo).
 */
import {
  DEFAULT_WELLBEING,
  OPEN_STATUSES,
  WELLBEING_LIMITS as WL,
  WELLBEING_SIGNALS,
  type WellbeingAlert,
  type WellbeingFacts,
  type WellbeingSignal,
  type WellbeingSignalKind,
  type WellbeingThresholds,
} from '../../../../contracts/wellbeing.ts';
import { wallOf } from '../../../planning/domain/schedule/time.ts';

const DAY = 86_400_000;
const FULL = 10_000;

export const withDefaults = (t: Partial<WellbeingThresholds>): WellbeingThresholds => ({ ...DEFAULT_WELLBEING, ...t });

/** Whether thresholds are whole and in range (null: they are). */
export function thresholdsProblem(t: WellbeingThresholds): 'thresholds' | null {
  const whole = (x: number, lo: number, hi: number): boolean => Number.isInteger(x) && x >= lo && x <= hi;
  const opt = (x: number | null, lo: number, hi: number): boolean => x === null || whole(x, lo, hi);
  const ok =
    whole(t.windowDays, WL.minWindowDays, WL.maxWindowDays) &&
    opt(t.activityDrop, 1, FULL) &&
    whole(t.minActivity, 1, WL.maxCount) &&
    opt(t.attendanceDrop, 1, FULL) &&
    whole(t.minLessons, 1, WL.maxCount) &&
    opt(t.lateNights, 1, WL.maxCount) &&
    whole(t.nightFrom, 0, 1439) &&
    whole(t.nightTo, 0, 1439) &&
    t.nightFrom !== t.nightTo &&
    whole(t.minSignals, 1, WELLBEING_SIGNALS.length);
  return ok ? null : 'thresholds';
}

const sig = (kind: WellbeingSignalKind, params: Record<string, number>, refs: readonly string[]): WellbeingSignal => ({
  kind,
  key: `inst.wellbeing.signal.${kind}`,
  params,
  refs: [...new Set(refs)].sort().slice(0, WL.maxRefs),
});

/** whether a time of day (minutes) falls in the night from `from` to `to` (crossing midnight when from > to) */
export const atNight = (minutes: number, from: number, to: number): boolean =>
  from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;

/** The attendance rate of lessons (present or late of those not excused) in basis points, and how many counted. */
function rate(lessons: WellbeingFacts['lessons']): { rate: number | null; counted: number } {
  const counted = lessons.filter(l => l.status !== 'excused');
  if (!counted.length) return { rate: null, counted: 0 };
  const came = counted.filter(l => l.status === 'present' || l.status === 'late').length;
  return { rate: Math.round((came * FULL) / counted.length), counted: counted.length };
}

/** A learner's signals at `now`, in WELLBEING_SIGNALS order (an alert when there are at least `minSignals`). */
export function signalsOf(f: WellbeingFacts, t: WellbeingThresholds, now: number, timeZone: string): readonly WellbeingSignal[] {
  const from = now - t.windowDays * DAY;
  const mid = now - Math.floor((t.windowDays * DAY) / 2);
  const out: WellbeingSignal[] = [];
  const handIns = f.handIns.filter(h => h.at >= from && h.at <= now);
  const earlier = handIns.filter(h => h.at < mid);
  const recent = handIns.filter(h => h.at >= mid);
  if (t.activityDrop !== null && earlier.length >= t.minActivity) {
    const drop = Math.round(((earlier.length - recent.length) * FULL) / earlier.length);
    if (drop >= t.activityDrop)
      out.push(
        sig(
          'activity_drop',
          { earlier: earlier.length, recent: recent.length, drop, threshold: t.activityDrop, days: t.windowDays },
          earlier.map(h => h.ref),
        ),
      );
  }
  const lessons = f.lessons.filter(l => l.at >= from && l.at <= now);
  const before = rate(lessons.filter(l => l.at < mid));
  const after = rate(lessons.filter(l => l.at >= mid));
  if (
    t.attendanceDrop !== null &&
    before.rate !== null &&
    after.rate !== null &&
    before.counted >= t.minLessons &&
    after.counted >= t.minLessons &&
    before.rate - after.rate >= t.attendanceDrop
  )
    out.push(
      sig(
        'attendance_drop',
        { earlier: before.rate, recent: after.rate, drop: before.rate - after.rate, threshold: t.attendanceDrop, days: t.windowDays },
        lessons.filter(l => l.at >= mid && l.status === 'absent').map(l => l.ref),
      ),
    );
  if (t.lateNights !== null) {
    const night = handIns.filter(h => atNight(wallOf(h.at, timeZone).minutes, t.nightFrom, t.nightTo));
    if (night.length >= t.lateNights)
      out.push(
        sig(
          'late_nights',
          { count: night.length, threshold: t.lateNights, from: t.nightFrom, to: t.nightTo, days: t.windowDays },
          night.map(h => h.ref),
        ),
      );
  }
  return out.length >= t.minSignals ? out : [];
}

/** the kinds of a list of signals, sorted */
export const kindsOf = (s: readonly WellbeingSignal[]): string => [...s.map(x => x.kind)].sort().join(',');

/**
 * What a scan does about a learner with signals, given their alerts (newest change first): raise a new alert, update the
 * open one's signals, or nothing (an open one says the same; or a person dismissed the same signals within the window —
 * the scan does not nag).
 */
export function scanStep(
  signals: readonly WellbeingSignal[],
  alerts: readonly WellbeingAlert[],
  t: WellbeingThresholds,
  now: number,
): { readonly step: 'raise' } | { readonly step: 'update'; readonly alert: WellbeingAlert } | { readonly step: 'none' } {
  if (!signals.length) return { step: 'none' };
  const open = alerts.find(a => OPEN_STATUSES.includes(a.status));
  if (open) return JSON.stringify(open.signals) === JSON.stringify(signals) ? { step: 'none' } : { step: 'update', alert: open };
  const dismissed = alerts.find(a => a.status === 'dismissed' && a.updatedAt >= now - t.windowDays * DAY);
  if (dismissed && kindsOf(dismissed.signals) === kindsOf(signals)) return { step: 'none' };
  return { step: 'raise' };
}
