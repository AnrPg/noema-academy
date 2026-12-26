/**
 * Office hours (plan S1-OFF, docs/adr/088), pure: the checks of a person's weekly windows and exceptions, the school's
 * calendar as it bears on a day, the slots of a span and the week grid a screen draws.
 *
 *  · Windows are wall-clock times on the person's own clock: each date's slots are laid out on that date's clock with
 *    T1-TUT's zone functions (src/features/tutoring/domain/zone.ts), so 14:00 stays 14:00 across a change of summer time
 *    and a slot in an hour the clock skips is not offered. A window is cut into slots of its length, one after the other.
 *  · The calendar of S1-HIER holds: no slot on a holiday, nor on a day that is not a school day; when the calendar has
 *    terms, none outside them. The unit's own calendar and those of every unit above it count (periods add up; the
 *    school days are the nearest defined calendar's).
 *  · An exception takes a whole date off, or the slots that touch its span of that date.
 *  · A slot is bookable when it is still ahead by the notice, within the horizon, and not full.
 */
import type { CalendarPeriod, UnitCalendar } from '../../../contracts/school.ts';
import { DEFAULT_SCHOOL_DAYS } from '../../../contracts/school.ts';
import {
  OFFICE_LIMITS as L,
  type DayClosure,
  type OfficeException,
  type OfficeHours,
  type OfficePlace,
  type OfficeRule,
  type OfficeWindow,
  type SlotState,
} from '../../../contracts/office.ts';
import { rulesProblem } from '../../tutoring/domain/slots.ts';
import { instantOf, minutesOf, wallOf } from '../../tutoring/domain/zone.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Why a set of weekly windows is refused (null: fine). */
export function windowsProblem(windows: readonly OfficeWindow[]): OfficeRule | null {
  if (windows.length > L.maxWindows) return 'window_span';
  const base = rulesProblem(windows.map(w => ({ day: w.day, start: w.start, end: w.end })));
  if (base === 'day') return 'window_day';
  if (base === 'window') return 'window_span';
  if (base === 'overlap') return 'window_overlap';
  for (const w of windows) {
    if (!Number.isInteger(w.slotMinutes) || w.slotMinutes < L.minSlotMinutes || w.slotMinutes > L.maxSlotMinutes) return 'window_slot';
    if (minutesOf(w.end) - minutesOf(w.start) < w.slotMinutes) return 'window_slot';
    if (!Number.isInteger(w.capacity) || w.capacity < 1 || w.capacity > L.maxCapacity) return 'window_slot';
    if (w.place.kind === 'room' && !w.place.resourceId) return 'place_room';
    if (w.place.kind === 'video' && !w.place.url) return 'place_video';
  }
  return null;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A calendar date as epoch ms of its UTC midnight, or null when it is not one. */
export function dateValue(s: string): number | null {
  const m = DATE.exec(s);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(t).toISOString().slice(0, 10) === s ? t : null;
}
const dateOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
const weekdayOf = (t: number): number => ((new Date(t).getUTCDay() + 6) % 7) + 1;

/** Why a list of exceptions is refused (null: fine): a date that is none, a span not both given or not forward. */
export function exceptionsProblem(list: readonly OfficeException[]): OfficeRule | null {
  if (list.length > L.maxExceptions) return 'exception_day';
  for (const x of list) {
    if (dateValue(x.on) === null) return 'exception_day';
    if ((x.start === null) !== (x.end === null)) return 'exception_span';
    if (x.start !== null && x.end !== null && minutesOf(x.end) <= minutesOf(x.start)) return 'exception_span';
  }
  return null;
}

/** What the school's calendar says for office hours: the school days, and the holidays and terms (inclusive dates). */
export interface CalendarFacts {
  readonly schoolDays: readonly number[];
  readonly holidays: readonly (readonly [string, string])[];
  readonly terms: readonly (readonly [string, string])[];
}

/**
 * The calendar of a unit for office hours, from its own and those of every unit above it, nearest first: the school
 * days of the nearest one defined (Monday to Friday when none is), the holidays and terms of all of them (a closed term
 * counts too: it still was the term).
 */
export function calendarFacts(
  nearestFirst: readonly { readonly calendar: UnitCalendar; readonly periods: readonly CalendarPeriod[] }[],
): CalendarFacts {
  const periods = nearestFirst.flatMap(c => c.periods);
  return {
    schoolDays: nearestFirst[0]?.calendar.schoolDays ?? DEFAULT_SCHOOL_DAYS,
    holidays: periods.filter(p => p.kind === 'holiday').map(p => [p.startsOn, p.endsOn] as const),
    terms: periods.filter(p => p.kind === 'term').map(p => [p.startsOn, p.endsOn] as const),
  };
}

const within = (date: string, spans: readonly (readonly [string, string])[]): boolean => spans.some(([a, b]) => a <= date && date <= b);

/** Why a date has no office hours (null: it has): a holiday, not a school day, outside every term, or a day off. */
export function dayClosure(date: string, cal: CalendarFacts, exceptions: readonly OfficeException[]): DayClosure | null {
  const t = dateValue(date);
  if (t === null) return 'exception';
  if (within(date, cal.holidays)) return 'holiday';
  if (!cal.schoolDays.includes(weekdayOf(t))) return 'not_school_day';
  if (cal.terms.length && !within(date, cal.terms)) return 'outside_term';
  if (exceptions.some(x => x.on === date && x.start === null)) return 'exception';
  return null;
}

/** One slot of a person's office hours on a date. */
export interface Occurrence {
  readonly date: string;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly capacity: number;
  readonly place: OfficePlace;
}

/** The slots of the local dates [firstDate, firstDate + days), in order, with the closure of each date. */
export function slotsOfDates(
  h: Pick<OfficeHours, 'timeZone' | 'windows' | 'exceptions'>,
  cal: CalendarFacts,
  firstDate: string,
  days: number,
): { readonly date: string; readonly weekday: number; readonly closed: DayClosure | null; readonly slots: Occurrence[] }[] {
  const first = dateValue(firstDate);
  if (first === null) return [];
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = first + i * DAY;
    const date = dateOf(d);
    const weekday = weekdayOf(d);
    const closed = dayClosure(date, cal, h.exceptions);
    const slots: Occurrence[] = [];
    if (!closed) {
      const [y, m, dd] = [new Date(d).getUTCFullYear(), new Date(d).getUTCMonth() + 1, new Date(d).getUTCDate()];
      const off = h.exceptions.filter(x => x.on === date && x.start !== null && x.end !== null);
      for (const w of h.windows.filter(x => x.day === weekday)) {
        const end = minutesOf(w.end);
        for (let s = minutesOf(w.start); s + w.slotMinutes <= end; s += w.slotMinutes) {
          const e = s + w.slotMinutes;
          if (off.some(x => minutesOf(x.start as string) < e && minutesOf(x.end as string) > s)) continue;
          const at = instantOf(y, m, dd, s, h.timeZone);
          // no slot whose start or last minute falls in an hour the clock skips
          if (at === null || instantOf(y, m, dd, e - 1, h.timeZone) === null) continue;
          slots.push({ date, startsAt: at, endsAt: at + w.slotMinutes * MIN, capacity: w.capacity, place: w.place });
        }
      }
      slots.sort((a, b) => a.startsAt - b.startsAt);
    }
    out.push({ date, weekday, closed, slots });
  }
  return out;
}

/** The local date of an instant on the person's clock. */
export function localDate(at: number, tz: string): string {
  const w = wallOf(at, tz);
  return `${String(w.year).padStart(4, '0')}-${String(w.month).padStart(2, '0')}-${String(w.day).padStart(2, '0')}`;
}

/** The first date of the week that holds `date` (weeks start on `weekStart`: 1 Monday, 7 Sunday). */
export function weekOf(date: string, weekStart: 1 | 7): string | null {
  const t = dateValue(date);
  if (t === null) return null;
  const back = (weekdayOf(t) - weekStart + 7) % 7;
  return dateOf(t - back * DAY);
}

/** The slot of the office hours that is exactly [startsAt, endsAt), as offered (calendar and exceptions kept), or null. */
export function slotAt(
  h: Pick<OfficeHours, 'timeZone' | 'windows' | 'exceptions'>,
  cal: CalendarFacts,
  startsAt: number,
  endsAt: number,
): Occurrence | null {
  const date = localDate(startsAt, h.timeZone);
  const day = slotsOfDates(h, cal, date, 1)[0];
  return day?.slots.find(s => s.startsAt === startsAt && s.endsAt === endsAt) ?? null;
}

/** Whether a slot may be booked now, and why not: past, within the notice, beyond the horizon, full, or yours already. */
export function slotState(
  s: Pick<Occurrence, 'startsAt' | 'capacity'>,
  h: Pick<OfficeHours, 'noticeHours' | 'horizonDays'>,
  taken: number,
  mine: boolean,
  now: number,
): SlotState {
  if (mine) return 'mine';
  if (s.startsAt <= now) return 'past';
  if (s.startsAt < now + h.noticeHours * HOUR) return 'notice';
  if (s.startsAt > now + h.horizonDays * DAY) return 'horizon';
  if (taken >= s.capacity) return 'full';
  return 'open';
}

/** The booking refusal a slot's state stands for. */
export const stateRule = (s: SlotState): OfficeRule | null =>
  s === 'open'
    ? null
    : s === 'past'
      ? 'in_past'
      : s === 'notice'
        ? 'too_soon'
        : s === 'horizon'
          ? 'too_far'
          : s === 'full'
            ? 'full'
            : 'clash';

/** How many confirmed bookings a slot holds: those of the loads that overlap it. */
export function takenIn(
  loads: readonly { startsAt: number; endsAt: number; taken: number }[],
  s: { startsAt: number; endsAt: number },
): number {
  return loads.filter(l => l.startsAt < s.endsAt && l.endsAt > s.startsAt).reduce((n, l) => n + l.taken, 0);
}

/** Whether a span clashes with any of these (a staff member's private lessons, T1-TUT). */
export const clashes = (spans: readonly { startsAt: number; endsAt: number }[], s: { startsAt: number; endsAt: number }): boolean =>
  spans.some(b => b.startsAt < s.endsAt && b.endsAt > s.startsAt);
