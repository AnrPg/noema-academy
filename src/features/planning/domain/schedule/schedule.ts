/**
 * A class's schedule (plan D1-SYL, docs/adr/080), pure: checking a syllabus's steps, dating them by hand or spreading
 * them over the class's lessons, when content is open, checking a timetable's slots, the meetings a timetable gives on
 * the school days of the class's calendar, and a calendar file (iCalendar, RFC 5545) of meetings. The application
 * (src/features/planning/application/schedule.ts) reads the stores and the calendar and writes what these decide.
 */
import { SCHEDULE_LIMITS as L, type ContentRelease, type ScheduleRule, type SyllabusStep } from '../../../../contracts/schedule.ts';
import { addDays, daysBetween, instantOf, isClock, isDay, minutesOf, weekdayOf } from './time.ts';

/* ── the syllabus ────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface StepInput {
  readonly id: string;
  readonly title: string;
}

/**
 * The steps of a syllabus as kept: in the order given, each once, titles trimmed; a step kept before keeps its day.
 * null: none, too many, a repeated id or an empty title.
 */
export function syllabusSteps(input: readonly StepInput[], before: readonly SyllabusStep[] = []): SyllabusStep[] | null {
  if (input.length === 0 || input.length > L.maxSteps) return null;
  const days = new Map(before.map(s => [s.stepId, s.on]));
  const seen = new Set<string>();
  const out: SyllabusStep[] = [];
  for (const s of input) {
    const title = s.title.trim().replace(/\s+/g, ' ');
    if (seen.has(s.id) || !title || title.length > L.maxStepTitle) return null;
    seen.add(s.id);
    out.push({ stepId: s.id, title, on: days.get(s.id) ?? null });
  }
  return out;
}

/** Steps dated by hand: each named step gets its day (null: undated). The rule refused, or the new steps. */
export function dateSteps(
  steps: readonly SyllabusStep[],
  dates: readonly { readonly stepId: string; readonly on: string | null }[],
): { readonly steps: SyllabusStep[] } | { readonly rule: ScheduleRule; readonly stepId?: string } {
  const set = new Map<string, string | null>();
  const known = new Set(steps.map(s => s.stepId));
  for (const d of dates) {
    if (!known.has(d.stepId)) return { rule: 'step_unknown', stepId: d.stepId };
    if (d.on !== null && !isDay(d.on)) return { rule: 'release_time', stepId: d.stepId };
    set.set(d.stepId, d.on);
  }
  return { steps: steps.map(s => (set.has(s.stepId) ? { ...s, on: set.get(s.stepId) ?? null } : s)) };
}

/**
 * Steps spread over lesson days: from the step `startAt` (absent: the first) on, `perDay` steps on each of `days` in
 * order; the steps before `startAt` keep their days, those beyond the last day are left undated. Returns the steps and
 * how many were dated and left.
 */
export function spreadSteps(
  steps: readonly SyllabusStep[],
  days: readonly string[],
  perDay: number,
  startAt?: string,
):
  | { readonly steps: SyllabusStep[]; readonly dated: number; readonly left: number }
  | { readonly rule: ScheduleRule; readonly stepId?: string } {
  const first = startAt === undefined ? 0 : steps.findIndex(s => s.stepId === startAt);
  if (first < 0) return { rule: 'step_unknown', ...(startAt !== undefined ? { stepId: startAt } : {}) };
  if (!days.length) return { rule: 'no_days' };
  const per = Math.max(1, Math.min(L.maxPerMeeting, Math.floor(perDay)));
  let dated = 0;
  const out = steps.map((s, i) => {
    if (i < first) return s;
    const day = days[Math.floor((i - first) / per)];
    if (day === undefined) return { ...s, on: null };
    dated++;
    return { ...s, on: day };
  });
  return { steps: out, dated, left: steps.length - first - dated };
}

/* ── the publication schedule ────────────────────────────────────────────────────────────────────────────────────── */

/** The instant a release stands for, or null when the day or the time is not one. */
export function releaseInstant(on: string, at: string, timeZone: string): number | null {
  if (!isDay(on) || !isClock(at)) return null;
  return instantOf(on, at, timeZone);
}

/**
 * When a step of a Roadmap opens: when its own release (if any) and the Roadmap's (if any) have both passed — the later
 * of the two; null: it was never held back.
 */
export function opensAtOf(releases: readonly ContentRelease[], roadmapId: string, stepId: string | null): number | null {
  const whole = releases.find(r => r.roadmapId === roadmapId && r.stepId === null)?.opensAt ?? null;
  if (stepId === null) return whole;
  const own = releases.find(r => r.roadmapId === roadmapId && r.stepId === stepId)?.opensAt ?? null;
  if (own === null) return whole;
  return whole === null ? own : Math.max(own, whole);
}

/** Whether content that opens at `opensAt` (null: never held back) is open at `now`: exactly from that instant on. */
export const isOpen = (opensAt: number | null, now: number): boolean => opensAt === null || now >= opensAt;

/* ── the timetable ───────────────────────────────────────────────────────────────────────────────────────────────── */

export interface SlotInput {
  readonly weekday: number;
  readonly starts: string;
  readonly ends: string;
}

/** Why a timetable's dates or slots cannot be kept (null: they can). */
export function timetableProblem(
  from: string,
  until: string,
  slots: readonly SlotInput[],
  schoolDays: readonly number[],
): { readonly rule: ScheduleRule; readonly index?: number } | null {
  if (!isDay(from) || !isDay(until) || until < from) return { rule: 'timetable_dates' };
  if (daysBetween(from, until) >= L.maxTimetableDays) return { rule: 'timetable_dates' };
  for (const [k, s] of slots.entries()) {
    if (!Number.isInteger(s.weekday) || s.weekday < 1 || s.weekday > 7) return { rule: 'slot_times', index: k };
    if (!isClock(s.starts) || !isClock(s.ends) || minutesOf(s.ends) <= minutesOf(s.starts)) return { rule: 'slot_times', index: k };
    if (!schoolDays.includes(s.weekday)) return { rule: 'not_school_day', index: k };
  }
  for (const [k, a] of slots.entries())
    for (const b of slots.slice(k + 1))
      if (a.weekday === b.weekday && minutesOf(a.starts) < minutesOf(b.ends) && minutesOf(b.starts) < minutesOf(a.ends))
        return { rule: 'slot_overlap', index: k };
  return null;
}

export interface PlannedMeeting<S> {
  readonly slot: S;
  readonly day: string;
  readonly startsAt: number;
  readonly endsAt: number;
}

/**
 * The lessons a timetable gives: one per slot on each day from `from` to `until` whose weekday is the slot's and that
 * `schoolDay` says is a school day (the class's calendar: no holiday, inside a term), at the slot's wall-clock times in
 * the zone (so 08:00 stays 08:00 across a change of daylight-saving time), starting at `notBefore` or later. In order.
 */
export function plannedMeetings<S extends SlotInput>(
  from: string,
  until: string,
  slots: readonly S[],
  timeZone: string,
  schoolDay: (day: string) => boolean,
  notBefore: number,
): PlannedMeeting<S>[] {
  const out: PlannedMeeting<S>[] = [];
  for (let day = from; day <= until; day = addDays(day, 1)) {
    const wd = weekdayOf(day);
    const today = slots.filter(s => s.weekday === wd);
    if (!today.length || !schoolDay(day)) continue;
    for (const slot of today) {
      const startsAt = instantOf(day, slot.starts, timeZone);
      if (startsAt < notBefore) continue;
      out.push({ slot, day, startsAt, endsAt: instantOf(day, slot.ends, timeZone) });
    }
  }
  return out.sort((a, b) => a.startsAt - b.startsAt);
}

/** Two spans [a, b) and [c, d) share a moment. */
export const overlaps = (a: { startsAt: number; endsAt: number }, b: { startsAt: number; endsAt: number }): boolean =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;
