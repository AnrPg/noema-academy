/**
 * Wall-clock time in a time zone (plan D1-SYL, docs/adr/080), pure: the instant a day and a time of a named IANA zone
 * (the tenant's) stand for, and back. Days are LocalDays ("YYYY-MM-DD", src/kernel/day.ts): calendar dates with no time
 * zone of their own, compared as strings; the instant is worked out only where a moment is needed (a release opens, a
 * lesson starts).
 *
 * DST-safe, as Temporal's "compatible" disambiguation: a wall-clock time the zone skips that day (the clock jumps from
 * 03:00 to 04:00) stands for the instant the clock jumps over it, shifted by the gap (03:30 → 04:30); a time the zone
 * passes twice (the clock goes back from 04:00 to 03:00) stands for the first of the two. Arithmetic on days never goes
 * through a time zone (UTC Y-M-D), so a 23- or 25-hour day never skips or repeats one.
 */
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MS_MIN = 60_000;
const MS_DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Whether the zone is a time zone this runtime knows (an IANA name such as Europe/Athens). */
export function isTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** Whether the text is a real calendar day "YYYY-MM-DD" (2027-02-30 is not). */
export function isDay(s: string): boolean {
  const m = DAY.exec(s);
  if (!m) return false;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === s;
}

/** Whether the text is a wall-clock time "HH:MM". */
export const isClock = (s: string): boolean => CLOCK.test(s);

/** Minutes since midnight of "HH:MM". */
export function minutesOf(clock: string): number {
  const m = CLOCK.exec(clock);
  if (!m) throw new RangeError(`not a time HH:MM: ${clock}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** "HH:MM" of minutes since midnight (0–1439). */
export const clockOf = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The day n days after `day` (n < 0: before), on the calendar alone. */
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10);
/** Whole days from a to b. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_DAY);
/** ISO weekday of a day: 1 Monday … 7 Sunday. */
export const weekdayOf = (day: string): number => {
  const w = new Date(`${day}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
};

/** The wall clock of the zone at an instant: its day and its minutes since midnight. */
export function wallOf(at: number, timeZone: string): { readonly day: string; readonly minutes: number } {
  const parts = formatter(timeZone).formatToParts(new Date(at));
  const get = (t: string): string => parts.find(p => p.type === t)?.value ?? '00';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** The zone's offset from UTC at an instant, in ms (Athens in summer: +3 h). */
export function offsetAt(at: number, timeZone: string): number {
  const w = wallOf(at, timeZone);
  const asUtc = Date.parse(`${w.day}T00:00:00Z`) + w.minutes * MS_MIN;
  return asUtc - Math.floor(at / MS_MIN) * MS_MIN;
}

/** The instant of a day and a wall-clock time in a zone (DST-safe: see the file's head). */
export function instantOf(day: string, clock: string, timeZone: string): number {
  const minutes = minutesOf(clock);
  const local = Date.parse(`${day}T00:00:00Z`) + minutes * MS_MIN;
  // the offsets in force around that wall-clock time: before and after any transition that day
  const offsets = [...new Set([offsetAt(local - MS_DAY, timeZone), offsetAt(local, timeZone), offsetAt(local + MS_DAY, timeZone)])];
  const fits = offsets
    .map(o => local - o)
    .filter(t => {
      const w = wallOf(t, timeZone);
      return w.day === day && w.minutes === minutes;
    })
    .sort((a, b) => a - b);
  if (fits[0] !== undefined) return fits[0];
  // skipped by the clock: read it with the offset before the jump, which lands as far after the jump as it was into the gap
  const before = offsetAt(local - MS_DAY, timeZone);
  return local - before;
}

/** The day it is at an instant in a zone (the tenant's "today"). */
export const dayAt = (at: number, timeZone: string): string => wallOf(at, timeZone).day;
