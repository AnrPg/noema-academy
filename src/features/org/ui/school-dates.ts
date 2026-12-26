/**
 * The days of the screens of a school's setup (phase 4): the academic calendar's preview (a month or a week, the periods
 * that hold each day, a suggested colour for a new period) and the rooms' week. Days are 'YYYY-MM-DD', counted in UTC so
 * that no time zone moves a day; weekdays are 1 (Monday) to 7 (Sunday), as org.get_calendar counts them.
 */

export const DAY_MS = 86_400_000;

const parse = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
export const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => dayOf(parse(day) + n * DAY_MS);
/** 1 Monday … 7 Sunday */
export const weekday = (day: string): number => ((new Date(parse(day)).getUTCDay() + 6) % 7) + 1;
/** a valid day? */
export const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && dayOf(parse(s)) === s;

/** the first day of the week that holds `day` (the week starts on weekStart, 1–7) */
export const weekStartOf = (day: string, weekStart = 1): string => addDays(day, -((weekday(day) - weekStart + 7) % 7));

/** the 7 days of the week that holds `day` */
export const weekDays = (day: string, weekStart = 1): string[] => {
  const first = weekStartOf(day, weekStart);
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
};

/** the weeks of a month as rows of 7 days (a day of another month is null), month 1–12 */
export function monthWeeks(year: number, month: number, weekStart = 1): (string | null)[][] {
  const first = dayOf(Date.UTC(year, month - 1, 1));
  const last = dayOf(Date.UTC(year, month, 0));
  const rows: (string | null)[][] = [];
  for (let d = weekStartOf(first, weekStart); d <= last; d = addDays(d, 7))
    rows.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)).map(x => (x >= first && x <= last ? x : null)));
  return rows;
}

/** the same day a month later or earlier (the 31st becomes the month's last day) */
export function addMonths(day: string, n: number): string {
  const y = Number(day.slice(0, 4)),
    m = Number(day.slice(5, 7)) - 1 + n,
    d = Number(day.slice(8, 10));
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return dayOf(Date.UTC(y, m, Math.min(d, last)));
}

export interface Span {
  readonly startsOn: string;
  readonly endsOn: string;
}

/** the periods that hold a day, in their order (they may overlap) */
export const holding = <T extends Span>(periods: readonly T[], day: string): T[] =>
  periods.filter(p => p.startsOn && p.endsOn && p.startsOn <= day && day <= p.endsOn);

/** pale colours that keep dark text readable; a new period gets one not in use yet, else any */
export const PALE = ['#cfe3f7', '#d7efd9', '#fbe3c2', '#ead8f5', '#f8d4d8', '#d2efee', '#f4ecc0', '#e0e0f8', '#f9dcc9', '#dbe8c8'];
export function suggestColour(used: readonly string[], random: () => number = Math.random): string {
  const lower = new Set(used.map(c => c.toLowerCase()));
  const free = PALE.filter(c => !lower.has(c));
  const from = free.length ? free : PALE;
  return from[Math.floor(random() * from.length) % from.length] ?? PALE[0] ?? '#cfe3f7';
}

/** the hours of a reservation's day as local wall time 'HH:MM' → ISO at that offset, e.g. ('2027-03-01','09:00','+02:00') */
export const at = (day: string, hm: string, offset: string): string => `${day}T${hm}:00${offset}`;

/** this device's offset from UTC on a day, as '+02:00' */
export function offsetOn(day: string): string {
  const m = -new Date(`${day}T12:00:00`).getTimezoneOffset();
  const s = m < 0 ? '-' : '+';
  const a = Math.abs(m);
  return `${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

/** the day of a moment on this device's calendar */
export function localDay(iso: string): string {
  const d = new Date(iso);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
