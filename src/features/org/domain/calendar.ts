/**
 * The academic calendar of a school (plan S1-HIER, docs/adr/075), pure: checking the periods a person saves, the colour
 * a new period is given when none is picked, the tenant's day in its own time zone, and what a day is for a unit — a
 * school day, in a term, a holiday, in an exam period. A unit's calendar is its own and those of every unit above it
 * (the school's holidays hold in every section; a section adds its exam period). Other features ask `dayStatus` (or
 * org.get_calendar) whether a day is a school day or inside an exam period.
 */
import {
  DEFAULT_SCHOOL_DAYS,
  PERIOD_PALETTE,
  SCHOOL_LIMITS,
  type CalendarPeriod,
  type PeriodKind,
  type SchoolRule,
} from '../../../contracts/school.ts';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_DAY = 86_400_000;

/** Whether the text is a real calendar day (2027-02-30 is not). */
export function isDay(s: string): boolean {
  const m = DAY.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

/** The days from a to b (b − a), for two real days. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_DAY);
/** The day n days after `d`. */
export const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10);
/** The ISO weekday of a day: 1 Monday … 7 Sunday. */
export const weekday = (d: string): number => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
};

/** The day it is at `at` in the time zone (the tenant's), as YYYY-MM-DD. */
export function localDay(at: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(
    new Date(at),
  );
  const get = (t: string): string => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export interface PeriodInput {
  readonly id?: string;
  readonly kind: PeriodKind;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly colour?: string;
}

/** Why a period cannot be kept (null: it can). */
export function periodProblem(p: PeriodInput): SchoolRule | null {
  if (!isDay(p.startsOn) || !isDay(p.endsOn) || p.endsOn < p.startsOn) return 'period_dates';
  if (daysBetween(p.startsOn, p.endsOn) > SCHOOL_LIMITS.maxPeriodDays) return 'period_too_long';
  if (p.colour !== undefined && !/^#[0-9a-fA-F]{6}$/.test(p.colour)) return 'period_colour';
  return null;
}

/** School days of the week as kept: each of 1–7 once, in order (null: none, or one outside 1–7). */
export function cleanSchoolDays(days: readonly number[]): number[] | null {
  const set = [...new Set(days)].sort((a, b) => a - b);
  return set.length && set.every(d => Number.isInteger(d) && d >= 1 && d <= 7) ? set : null;
}

/**
 * The colour a period gets when the person picks none: a random colour of the palette that the calendar does not use yet
 * (when all are used, any of them). `random` gives a number in [0, 1).
 */
export function suggestColour(used: readonly string[], random: () => number): string {
  const taken = new Set(used.map(c => c.toLowerCase()));
  const free = PERIOD_PALETTE.filter(c => !taken.has(c));
  const pool = free.length ? free : PERIOD_PALETTE;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] ?? '#1f6feb';
}

export interface DayStatus {
  readonly day: string;
  readonly weekday: number;
  /** a weekday lessons are held on, inside a term (when the calendar has terms), and no holiday */
  readonly schoolDay: boolean;
  readonly inTerm: boolean;
  readonly holiday: boolean;
  readonly examPeriod: boolean;
  /** the periods that hold the day */
  readonly periods: readonly string[];
}

/**
 * What a day is for a unit, from the periods of its calendar and of the units above it and the school days of the
 * nearest calendar that sets them. A calendar without any term does not ask for one (a centre with no terms).
 */
export function dayStatus(
  day: string,
  periods: readonly Pick<CalendarPeriod, 'id' | 'kind' | 'startsOn' | 'endsOn'>[],
  schoolDays: readonly number[] = DEFAULT_SCHOOL_DAYS,
): DayStatus {
  const holding = periods.filter(p => p.startsOn <= day && day <= p.endsOn);
  const terms = periods.some(p => p.kind === 'term');
  const inTerm = holding.some(p => p.kind === 'term');
  const holiday = holding.some(p => p.kind === 'holiday');
  const wd = weekday(day);
  return {
    day,
    weekday: wd,
    schoolDay: schoolDays.includes(wd) && (inTerm || !terms) && !holiday,
    inTerm,
    holiday,
    examPeriod: holding.some(p => p.kind === 'exam_period'),
    periods: holding.map(p => p.id),
  };
}
