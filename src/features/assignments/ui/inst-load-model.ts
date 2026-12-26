/**
 * What the screens of the area "load" (docs/adr/086) compute without a server: the days of a span, a class's week drawn
 * from its learners' load calendars (each day: the most minutes and tests any learner has, how many go over a limit, the
 * work due, each piece once), a day's meter against its limit, the colour step of the heat map, and the rule that a
 * class of fewer than five learners is not shown in an aggregate. Pure, so the unit tests read it (inst-load-model.test.ts).
 */

/** the least number of learners an aggregate shows (fewer: "hidden, fewer than 5") */
export const MIN_GROUP = 5;
export const hiddenGroup = (learners: number): boolean => learners < MIN_GROUP;

const DAY_MS = 86_400_000;
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}
export function mondayOf(date: string): string {
  const wd = new Date(date + 'T00:00:00Z').getUTCDay();
  return addDays(date, -((wd + 6) % 7));
}
export function localDate(t: number): string {
  const d = new Date(t);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const daysFrom = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(from, i));

export interface LoadItem {
  readonly classId: string;
  readonly kind: string;
  readonly minutes?: number;
  readonly assignmentId?: string;
  readonly title?: string;
}
export interface LoadDay {
  readonly day: string;
  readonly minutes: number;
  readonly tests: number;
  readonly unestimated?: number;
  readonly over: readonly string[];
  readonly items: readonly LoadItem[];
}
export interface LoadRow {
  readonly learnerId: string;
  readonly limits: Readonly<Record<string, number | undefined>>;
  readonly days: readonly LoadDay[];
}

/** one day of a class (or of one learner): the most any learner has, and how many go over a limit */
export interface WeekDay {
  readonly day: string;
  readonly minutes: number;
  readonly tests: number;
  readonly over: number;
  readonly unestimated: number;
  readonly items: readonly LoadItem[];
}

const itemKey = (i: LoadItem): string => i.assignmentId ?? `${i.classId}|${i.kind}|${String(i.minutes ?? '')}|${i.title ?? ''}`;

/** the days of a span for these learners (one learner: their own days) */
export function weekOf(rows: readonly LoadRow[], days: readonly string[]): WeekDay[] {
  return days.map(day => {
    const cells = rows.map(r => r.days.find(d => d.day === day)).filter((d): d is LoadDay => !!d);
    const items = new Map<string, LoadItem>();
    for (const c of cells) for (const i of c.items) items.set(itemKey(i), i);
    return {
      day,
      minutes: Math.max(0, ...cells.map(c => c.minutes)),
      tests: Math.max(0, ...cells.map(c => c.tests)),
      over: cells.filter(c => c.over.length > 0).length,
      unestimated: Math.max(0, ...cells.map(c => c.unestimated ?? 0)),
      items: [...items.values()],
    };
  });
}

/** the lowest daily minutes limit among these learners (null: none set) */
export function dayLimit(rows: readonly Pick<LoadRow, 'limits'>[]): number | null {
  const all = rows.map(r => r.limits['minutesPerDay']).filter((x): x is number => typeof x === 'number');
  return all.length ? Math.min(...all) : null;
}

/** how full a day's meter is, in percent (0–100); with no limit, against the most minutes of the span */
export function meter(minutes: number, limit: number | null, most: number): number {
  const base = limit ?? most;
  if (base <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((minutes / base) * 100)));
}

/** the colour step of a heat map's cell: 0 nobody over, 1 a few (under a tenth), 2 some (under a third), 3 many */
export function heat(over: number, learners: number): 0 | 1 | 2 | 3 {
  if (over <= 0 || learners <= 0) return 0;
  const r = over / learners;
  return r < 0.1 ? 1 : r < 1 / 3 ? 2 : 3;
}
