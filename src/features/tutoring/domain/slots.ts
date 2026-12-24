/**
 * Free slots and the cancellation policy (plan T1-TUT, docs/adr/042). A tutor's weekly windows are wall-clock times in
 * their time zone: each day's windows are laid out on that day's own clock, so a 17:00 lesson stays at 17:00 when summer
 * time starts or ends, and a wall time the clock skips offers no slot. Slots start at the window's start and follow each
 * other by the lesson's length and the pause; a slot is free when the lesson and the pause around it miss every booking,
 * it starts after the notice the tutor asks for and within their horizon. Pure.
 */
import type { Availability, WeeklyRule } from '../../../contracts/tutoring.ts';
import { instantOf, minutesOf, offsetAt, wallOf } from './zone.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
/** the most slots one answer lists */
export const MAX_SLOTS = 500;

export interface Span {
  readonly startsAt: number;
  readonly endsAt: number;
}

/** Why a set of weekly windows is refused (null: fine): a day outside 1–7, an end not after its start, overlaps. */
export function rulesProblem(rules: readonly WeeklyRule[]): 'day' | 'window' | 'overlap' | null {
  for (const r of rules) {
    if (!Number.isInteger(r.day) || r.day < 1 || r.day > 7) return 'day';
    if (minutesOf(r.end) <= minutesOf(r.start)) return 'window';
  }
  for (let d = 1; d <= 7; d++) {
    const day = rules.filter(r => r.day === d).sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
    for (let i = 1; i < day.length; i++) {
      const prev = day[i - 1];
      const cur = day[i];
      if (prev && cur && minutesOf(cur.start) < minutesOf(prev.end)) return 'overlap';
    }
  }
  return null;
}

/**
 * The free slots of a tutor in [from, to), at `now`, given their confirmed bookings: starts, in order, at most
 * MAX_SLOTS. Dates are walked in order and the walk stops once the cap is reached; a date with no change of offset
 * around it takes the offset once (a date with one is worked out minute by minute); the bookings are sorted once and
 * each slot looks them up by halving.
 */
export function freeSlots(a: Availability, busy: readonly Span[], from: number, to: number, now: number): Span[] {
  const lesson = a.lessonMinutes * MIN;
  const step = a.lessonMinutes + a.bufferMinutes;
  const pause = a.bufferMinutes * MIN;
  const earliest = Math.max(from, now + a.noticeHours * HOUR);
  const latest = Math.min(to, now + a.horizonDays * DAY);
  const out: Span[] = [];
  if (latest <= earliest) return out;
  // the bookings by start, with the latest end so far: a slot [at, at + lesson) clashes when a booking that starts before
  // its end plus the pause ends after its start less the pause
  const sorted = [...busy].sort((x, y) => x.startsAt - y.startsAt);
  const reach: number[] = [];
  for (const [i, b] of sorted.entries()) reach.push(Math.max(b.endsAt, reach[i - 1] ?? -Infinity));
  const clashes = (at: number): boolean => {
    const before = at + lesson + pause;
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((sorted[mid]?.startsAt ?? Infinity) < before) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && (reach[lo - 1] ?? -Infinity) + pause > at;
  };
  // every local date from the day before `earliest` to the day after `latest` (offsets are under a day)
  const first = wallOf(earliest - DAY, a.timeZone);
  let last = -Infinity;
  for (let d = Date.UTC(first.year, first.month - 1, first.day); d <= latest + 2 * DAY && out.length < MAX_SLOTS; d += DAY) {
    const date = new Date(d);
    const [y, m, day] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
    const weekday = ((date.getUTCDay() + 6) % 7) + 1;
    const rules = a.rules.filter(r => r.day === weekday);
    if (!rules.length) continue;
    // one offset for the whole date when it is the same well before and well after it (offsets stay within ±14 h)
    const before = offsetAt(d - 15 * HOUR, a.timeZone);
    const steady = before === offsetAt(d + DAY + 15 * HOUR, a.timeZone);
    const instant = (minutes: number): number | null => (steady ? d + minutes * MIN - before : instantOf(y, m, day, minutes, a.timeZone));
    const today: Span[] = [];
    for (const r of rules) {
      const end = minutesOf(r.end);
      for (let s = minutesOf(r.start); s + a.lessonMinutes <= end; s += step) {
        const at = instant(s);
        if (at === null || at < earliest || at + lesson > latest) continue;
        // no lesson whose last minute falls in an hour the clock skips
        if (!steady && instantOf(y, m, day, s + a.lessonMinutes - 1, a.timeZone) === null) continue;
        if (clashes(at)) continue;
        today.push({ startsAt: at, endsAt: at + lesson });
      }
    }
    today.sort((x, z) => x.startsAt - z.startsAt);
    for (const t of today) {
      if (t.startsAt <= last) continue;
      out.push(t);
      last = t.startsAt;
    }
  }
  return out.slice(0, MAX_SLOTS);
}

/** Is this span one of the slots offered now? (A tutor books any time; a learner or a guardian books a free slot.) */
export function offered(a: Availability, busy: readonly Span[], span: Span, now: number): boolean {
  return freeSlots(a, busy, span.startsAt, span.endsAt, now).some(s => s.startsAt === span.startsAt && s.endsAt === span.endsAt);
}

/** A cancellation: late when the learner's side cancels after the free time; what share of the lesson is charged. */
export function cancellation(a: Availability | null, startsAt: number, now: number, byTutor: boolean): { late: boolean; percent: number } {
  if (byTutor || !a) return { late: false, percent: 0 };
  const late = now > startsAt - a.freeCancelHours * HOUR;
  return { late, percent: late ? a.lateCancelPercent : 0 };
}
