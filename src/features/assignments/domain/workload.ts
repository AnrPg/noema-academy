/**
 * The homework load across a learner's classes and the oral check's states (plan S1-ASG, docs/adr/086), pure: no time
 * is read here, the caller passes it with the tenant's time zone.
 *
 *  · Limits: a unit's own limits are never above those of a unit above it (any scope) nor, for the unit's own scope,
 *    above the school's on the same unit (`raises`); what holds is the lowest of each measure (`lowest`).
 *  · Load: each entry counts on the learner's due day in the tenant's zone (its minutes; a test also as one test); a
 *    week starts on the tenant's first day of the week, Monday or Sunday (`weekOf`; S2-21).
 *  · A check (`conflicts`): what a new piece of work adds to each learner's day and week, against their limits; only a
 *    measure the new work adds to can be a conflict.
 */
import { MAX_ESTIMATE_MINUTES, type WorkKind } from '../../../contracts/assignments.ts';
import {
  LOAD_MEASURES,
  MEASURE_MAX,
  NO_LIMITS,
  type LimitScope,
  type LoadEntry,
  type LoadLimits,
  type LoadMeasure,
  type OralCheckState,
  type UnitLoadLimits,
  type WorkloadRule,
} from '../../../contracts/workload.ts';
import { addDays, localDay, weekday } from '../../org/domain/calendar.ts';

/** Whether a set of limits can be kept: whole numbers from 0 to each measure's highest, at least one given. */
export function limitsProblem(l: LoadLimits): WorkloadRule | null {
  const given = LOAD_MEASURES.filter(m => l[m] !== null);
  if (!given.length) return 'limit_empty';
  for (const m of given) {
    const v = l[m];
    if (v === null || !Number.isInteger(v) || v < 0 || v > MEASURE_MAX[m]) return 'limit_range';
  }
  return null;
}

/** An estimate that can be kept: null (none), or 1 to MAX_ESTIMATE_MINUTES whole minutes. */
export const estimateOk = (m: number | null): boolean => m === null || (Number.isInteger(m) && m >= 1 && m <= MAX_ESTIMATE_MINUTES);

/** The lowest of each measure over several sets (null where none says anything). */
export function lowest(sets: readonly LoadLimits[]): LoadLimits {
  const out: Record<LoadMeasure, number | null> = { ...NO_LIMITS };
  for (const s of sets)
    for (const m of LOAD_MEASURES) {
      const v = s[m];
      if (v !== null) out[m] = out[m] === null ? v : Math.min(out[m], v);
    }
  return out;
}

/**
 * The measures a unit's new limits would raise: above the lowest of the limits of every unit above it (`above`, any
 * scope) or, for the scope `unit`, above the school's own limits on the same unit (`school`). Empty: it only lowers.
 */
export function raises(next: LoadLimits, scope: LimitScope, above: readonly LoadLimits[], school: LoadLimits | null): LoadMeasure[] {
  const cap = lowest(scope === 'unit' && school ? [...above, school] : above);
  return LOAD_MEASURES.filter(m => {
    const v = next[m];
    const c = cap[m];
    return v !== null && c !== null && v > c;
  });
}

/**
 * What holds in a unit: the lowest of every set on it and above it, with where each measure comes from (the unit
 * whose limit is the lowest; the nearest one when two are equal).
 */
export function effectiveOf(
  rows: readonly UnitLoadLimits[],
  chain: readonly { readonly unitId: string; readonly depth: number }[],
): { limits: LoadLimits; from: Partial<Record<LoadMeasure, { unitId: string; scope: LimitScope }>> } {
  const depth = new Map(chain.map(c => [c.unitId, c.depth]));
  const mine = rows.filter(r => depth.has(r.unitId)).sort((a, b) => (depth.get(a.unitId) ?? 0) - (depth.get(b.unitId) ?? 0));
  const limits: Record<LoadMeasure, number | null> = { ...NO_LIMITS };
  const from: Partial<Record<LoadMeasure, { unitId: string; scope: LimitScope }>> = {};
  for (const r of mine)
    for (const m of LOAD_MEASURES) {
      const v = r.limits[m];
      const cur = limits[m];
      if (v !== null && (cur === null || v < cur)) {
        limits[m] = v;
        from[m] = { unitId: r.unitId, scope: r.scope };
      }
    }
  return { limits, from };
}

/** The tenant's calendar for the load: its time zone and the ISO weekday its week starts on (1 Monday, 7 Sunday). */
export interface LoadCalendar {
  readonly timeZone: string;
  readonly weekStart: 1 | 7;
}

/** The first day of the week a day is in, the week starting on `weekStart` (the tenant's: 1 Monday, 7 Sunday). */
export const weekOf = (day: string, weekStart: 1 | 7): string => addDays(day, -((weekday(day) - weekStart + 7) % 7));

export interface DayLoad {
  minutes: number;
  tests: number;
  /** pieces of work without an estimate (they count 0 minutes) */
  unestimated: number;
  entries: LoadEntry[];
}
const emptyLoad = (): DayLoad => ({ minutes: 0, tests: 0, unestimated: 0, entries: [] });
const add = (l: DayLoad, minutes: number | null, kind: WorkKind): void => {
  l.minutes += minutes ?? 0;
  if (minutes === null) l.unestimated += 1;
  if (kind === 'test') l.tests += 1;
};

/** A learner's load per day and per week (each keyed by its day, the week by its first day). */
export interface LearnerLoad {
  readonly days: Map<string, DayLoad>;
  readonly weeks: Map<string, DayLoad>;
}

/** The load of each learner, from the entries, on the tenant's calendar (its time zone and its weeks). */
export function loadByLearner(entries: readonly LoadEntry[], cal: LoadCalendar): Map<string, LearnerLoad> {
  const out = new Map<string, LearnerLoad>();
  for (const e of entries) {
    let l = out.get(e.learnerId);
    if (!l) out.set(e.learnerId, (l = { days: new Map(), weeks: new Map() }));
    const day = localDay(e.dueAt, cal.timeZone);
    const week = weekOf(day, cal.weekStart);
    const d = l.days.get(day) ?? emptyLoad();
    const w = l.weeks.get(week) ?? emptyLoad();
    add(d, e.minutes, e.kind);
    add(w, e.minutes, e.kind);
    d.entries.push(e);
    w.entries.push(e);
    l.days.set(day, d);
    l.weeks.set(week, w);
  }
  return out;
}

/** The measures a day's and a week's load go over (the day's measures with the day's load, the week's with the week's). */
export function overOf(day: Pick<DayLoad, 'minutes' | 'tests'>, week: Pick<DayLoad, 'minutes' | 'tests'>, l: LoadLimits): LoadMeasure[] {
  const value: Record<LoadMeasure, number> = {
    minutesPerDay: day.minutes,
    minutesPerWeek: week.minutes,
    testsPerDay: day.tests,
    testsPerWeek: week.tests,
  };
  return LOAD_MEASURES.filter(m => {
    const cap = l[m];
    return cap !== null && value[m] > cap;
  });
}

export interface Conflict {
  readonly learnerId: string;
  /** the learner's due day of the new work */
  readonly day: string;
  readonly measure: LoadMeasure;
  /** the load with the new work, and the limit it goes over */
  readonly value: number;
  readonly limit: number;
}

/**
 * What a new piece of work does to each learner's load: for each learner, its due time for them, their load without
 * it and their limits. A measure the work does not add to (no minutes, or not a test) is never a conflict, so an
 * overload that was there already is not blamed on it.
 */
export function conflicts(
  work: { readonly minutes: number | null; readonly kind: WorkKind },
  learners: readonly { readonly learnerId: string; readonly dueAt: number; readonly limits: LoadLimits }[],
  load: ReadonlyMap<string, LearnerLoad>,
  cal: LoadCalendar,
): Conflict[] {
  const out: Conflict[] = [];
  const addsMinutes = (work.minutes ?? 0) > 0;
  const addsTest = work.kind === 'test';
  for (const x of learners) {
    const day = localDay(x.dueAt, cal.timeZone);
    const l = load.get(x.learnerId);
    const d = l?.days.get(day) ?? emptyLoad();
    const w = l?.weeks.get(weekOf(day, cal.weekStart)) ?? emptyLoad();
    const value: Record<LoadMeasure, number> = {
      minutesPerDay: d.minutes + (work.minutes ?? 0),
      minutesPerWeek: w.minutes + (work.minutes ?? 0),
      testsPerDay: d.tests + (addsTest ? 1 : 0),
      testsPerWeek: w.tests + (addsTest ? 1 : 0),
    };
    for (const m of LOAD_MEASURES) {
      const cap = x.limits[m];
      const adds = m.startsWith('minutes') ? addsMinutes : addsTest;
      if (adds && cap !== null && value[m] > cap) out.push({ learnerId: x.learnerId, day, measure: m, value: value[m], limit: cap });
    }
  }
  return out;
}

/* ── the oral check ─────────────────────────────────────────────────────────────────────────────────────────────── */

export type OralAction = 'schedule' | 'record' | 'cancel';
/** The state an action takes an oral check to from `from` (null: not from there). A talk may be moved while scheduled. */
export function oralNext(from: OralCheckState, action: OralAction): OralCheckState | null {
  if (action === 'schedule') return from === 'flagged' || from === 'scheduled' ? 'scheduled' : null;
  if (action === 'record') return from === 'scheduled' ? 'done' : null;
  return from === 'flagged' || from === 'scheduled' ? 'cancelled' : null;
}

/** A text the person must give (a reason): trimmed, and not empty. */
export const cleanText = (s: string | undefined | null): string | null => {
  const t = (s ?? '').trim();
  return t ? t : null;
};
