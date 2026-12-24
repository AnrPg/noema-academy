/**
 * Wall-clock time in an IANA time zone and back (docs/adr/042), with the platform's Intl data: no library, no fixed
 * offsets. A wall time that does not exist (the hour skipped when summer time starts) has no instant; one that happens
 * twice (the hour repeated when it ends) is its first instant. Pure.
 */

export interface Wall {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  /** ISO weekday: 1 Monday … 7 Sunday */
  readonly weekday: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
const formatFor = (tz: string): Intl.DateTimeFormat => {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    });
    formats.set(tz, f);
  }
  return f;
};
const WEEKDAYS: Readonly<Record<string, number>> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Is this an IANA time zone the platform knows? */
export function isTimeZone(tz: string): boolean {
  try {
    formatFor(tz);
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in `tz` at an instant (epoch ms). */
export function wallOf(at: number, tz: string): Wall {
  const parts: Record<string, string> = {};
  for (const p of formatFor(tz).formatToParts(new Date(at))) parts[p.type] = p.value;
  return {
    year: Number(parts['year']),
    month: Number(parts['month']),
    day: Number(parts['day']),
    hour: Number(parts['hour']),
    minute: Number(parts['minute']),
    weekday: WEEKDAYS[parts['weekday'] ?? ''] ?? 0,
  };
}

/** `tz`'s offset from UTC at an instant, in ms (east positive), to the minute. */
export const offsetAt = (at: number, tz: string): number => {
  const w = wallOf(at, tz);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  return asUtc - Math.floor(at / 60_000) * 60_000;
};

/** The instant of a wall time in `tz` (minutes after midnight of that date), or null when the clock skips it. */
export function instantOf(year: number, month: number, day: number, minutes: number, tz: string): number | null {
  const local = Date.UTC(year, month - 1, day) + minutes * 60_000;
  const hit: number[] = [];
  // the offsets around it (before and after any change that day) give every instant that shows this wall time
  for (const probe of [local - 86_400_000, local, local + 86_400_000]) hit.push(local - offsetAt(probe, tz));
  const valid = hit.filter(t => {
    const w = wallOf(t, tz);
    return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) === local;
  });
  return valid.length ? Math.min(...valid) : null;
}

/** 'HH:MM' (to 24:00) as minutes after midnight. */
export const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
