/**
 * Free slots and the cancellation policy (plan T1-TUT, docs/adr/042). A tutor's weekly windows are wall-clock times in
 * their time zone: each day's windows are laid out on that day's own clock, so a 17:00 lesson stays at 17:00 when summer
 * time starts or ends, and a wall time the clock skips offers no slot. Slots start at the window's start and follow each
 * other by the lesson's length and the pause; a slot is free when the lesson and the pause around it miss every booking,
 * it starts after the notice the tutor asks for and within their horizon. Pure.
 */
import type { Availability, WeeklyRule } from '../../../contracts/tutoring.ts';
import { instantOf, minutesOf, wallOf } from './zone.ts';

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

/** The free slots of a tutor in [from, to), at `now`, given their confirmed bookings: starts, in order. */
export function freeSlots(a: Availability, busy: readonly Span[], from: number, to: number, now: number): Span[] {
  const lesson = a.lessonMinutes * MIN;
  const step = (a.lessonMinutes + a.bufferMinutes) * MIN;
  const pause = a.bufferMinutes * MIN;
  const earliest = Math.max(from, now + a.noticeHours * HOUR);
  const latest = Math.min(to, now + a.horizonDays * DAY);
  const out: Span[] = [];
  if (latest <= earliest) return out;
  // every local date from the day before `earliest` to the day after `latest` (offsets are under a day)
  const first = wallOf(earliest - DAY, a.timeZone);
  for (let d = Date.UTC(first.year, first.month - 1, first.day); d <= latest + 2 * DAY; d += DAY) {
    const date = new Date(d);
    const [y, m, day] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
    const weekday = ((date.getUTCDay() + 6) % 7) + 1;
    for (const r of a.rules) {
      if (r.day !== weekday) continue;
      const end = minutesOf(r.end);
      for (let s = minutesOf(r.start); s + a.lessonMinutes <= end; s += step / MIN) {
        const at = instantOf(y, m, day, s, a.timeZone);
        if (at === null || at < earliest || at + lesson > latest) continue;
        // no lesson whose last minute falls in an hour the clock skips
        if (instantOf(y, m, day, s + a.lessonMinutes - 1, a.timeZone) === null) continue;
        if (busy.some(b => b.startsAt < at + lesson + pause && b.endsAt + pause > at)) continue;
        out.push({ startsAt: at, endsAt: at + lesson });
      }
    }
  }
  out.sort((x, y) => x.startsAt - y.startsAt);
  return out.filter((s, i) => i === 0 || s.startsAt !== out[i - 1]?.startsAt).slice(0, MAX_SLOTS);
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
