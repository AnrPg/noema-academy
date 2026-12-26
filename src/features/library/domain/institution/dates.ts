/**
 * Moving a course's dates to a new term (plan S1-LIB, docs/adr/078), pure. A due time is kept as "day n of the term, at
 * hh:mm" in the tenant's time zone; in the new term it is the same day n (its first day + n) at the same time, and when
 * that day is past the term's end it becomes the term's last school day, before its start the first, and when it is no
 * school day (a weekend, a holiday) the next school day of the term (the one before, at the term's end). The calendar is
 * the unit's (docs/adr/076: its own periods and those of every unit above it).
 */
import type { CalendarPeriod } from '../../../../contracts/school.ts';
import type { DueAdjustment, TermDue } from '../../../../contracts/school-library.ts';
import { addDays, dayStatus, daysBetween, localDay } from '../../../org/domain/calendar.ts';
import { instantOf, wallOf } from '../../../tutoring/domain/zone.ts';

export interface Term {
  readonly startsOn: string;
  readonly endsOn: string;
}

/** Where a due time falls in a term: its day (from 0, the term's first day; may be negative or past the end) and minute. */
export function dueInTerm(dueAt: number, timeZone: string, term: Term): TermDue {
  const w = wallOf(dueAt, timeZone);
  return { day: daysBetween(term.startsOn, localDay(dueAt, timeZone)), minute: w.hour * 60 + w.minute };
}

/** The term a set of due times ran in: the term holding the first of them (null: none holds any). */
export function termOfDues<T extends Pick<CalendarPeriod, 'kind' | 'startsOn' | 'endsOn'>>(
  dues: readonly number[],
  terms: readonly T[],
  timeZone: string,
): T | null {
  const days = [...dues].sort((a, b) => a - b).map(t => localDay(t, timeZone));
  for (const d of days) {
    const t = terms.find(p => p.kind === 'term' && p.startsOn <= d && d <= p.endsOn);
    if (t) return t;
  }
  return null;
}

export interface MovedDue {
  /** the day in the new term */
  readonly day: string;
  /** the instant, in the tenant's time zone */
  readonly at: number;
  /** why it moved further than the shift (absent: it did not) */
  readonly adjusted?: DueAdjustment;
}

/**
 * A due time of the old term in the new one. `periods` and `schoolDays`: the new class's calendar; a day off it (no school
 * day) moves to the next school day of the term, or the last one before it at the term's end.
 */
export function moveDue(
  due: TermDue,
  term: Term,
  periods: readonly Pick<CalendarPeriod, 'id' | 'kind' | 'startsOn' | 'endsOn'>[],
  schoolDays: readonly number[],
  timeZone: string,
): MovedDue {
  const length = daysBetween(term.startsOn, term.endsOn);
  let adjusted: DueAdjustment | undefined;
  let n = due.day;
  if (n > length) {
    n = length;
    adjusted = 'after_term';
  } else if (n < 0) {
    n = 0;
    adjusted = 'before_term';
  }
  const school = (k: number): boolean => dayStatus(addDays(term.startsOn, k), periods, schoolDays).schoolDay;
  if (!school(n)) {
    // forward to the next school day of the term; past its end (or after the term: its last), back to the one before
    let k = adjusted === 'after_term' ? -1 : n + 1;
    while (k >= 0 && k <= length && !school(k)) k++;
    if (k < 0 || k > length) {
      k = n - 1;
      while (k >= 0 && !school(k)) k--;
    }
    if (k >= 0) {
      n = k;
      adjusted ??= 'not_school_day';
    }
  }
  const day = addDays(term.startsOn, n);
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const minute = Math.min(Math.max(0, due.minute), 24 * 60 - 1);
  // a wall time the clock skips (summer time) is taken an hour later
  const at =
    instantOf(y, m, d, minute, timeZone) ??
    instantOf(y, m, d, Math.min(minute + 60, 24 * 60 - 1), timeZone) ??
    Date.parse(`${day}T12:00:00Z`);
  return { day, at, ...(adjusted ? { adjusted } : {}) };
}
