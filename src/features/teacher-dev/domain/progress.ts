/**
 * The teacher's progress as derived records (docs/adr/100): a pure fold of the raw rows — their runs (docs/adr/062), their
 * study entries and their own published lesson plans — into one record per training unit (a catalogue term) and one
 * overall record (the phase-3 progress: runs completed, minutes, per scenario). The same sources and the same engine
 * version give the same records, byte for byte; `changed` tells which ones differ from the current ones, so only those
 * are written again and the older ones stay as history.
 *
 *  · learned: the first `learned` study entry; practised: counted runs (each scenario and seed once, by its first
 *    completion: countedRuns) of scenarios that name the unit; applied: the teacher's published plans that name it.
 *  · reviewed: the spaced review. Step k is due REVIEW_DAYS[k] days after learning when every earlier step was done on
 *    time; a late review keeps the gap to the next step (due = the day the last step was done + the gap). Days are UTC
 *    days: a step is due at the start of its day, and the first `reviewed` entry at or after that time does it; a review
 *    before a step is due is kept as a source but does no step.
 *  · Nothing here is a score of the teacher: counts, dates and ids.
 */
import {
  BADGE_MIN_RUNS,
  DAY_MS,
  OVERALL,
  PROGRESS_ENGINE,
  REVIEW_DAYS,
  type OverallState,
  type ProgressRecord,
  type RecordSources,
  type ReviewStep,
  type StudyEntry,
  type UnitState,
} from '../../../contracts/tdev-community.ts';
import type { Scenario, Simulation } from '../../../contracts/tdev.ts';
import type { LessonPlan } from '../../../contracts/planning.ts';
import { canonical } from '../../compliance/domain/decision-record.ts';
import { countedRuns, progressOf } from './profile.ts';

const dayStart = (t: number): number => Math.floor(t / DAY_MS) * DAY_MS;
const byAt = <T extends { at: number; id: string }>(a: T, b: T): number => a.at - b.at || (a.id < b.id ? -1 : 1);

/** The steps of a unit's spaced review from the day it was learned and its review entries (oldest first). */
export function reviewSteps(learnedAt: number, reviews: readonly StudyEntry[]): ReviewStep[] {
  const sorted = [...reviews].sort(byAt);
  const steps: ReviewStep[] = [];
  let anchor = dayStart(learnedAt);
  let prevDay = 0;
  let open = false;
  let i = 0;
  REVIEW_DAYS.forEach((day, k) => {
    const dueAt = open ? null : anchor + (day - prevDay) * DAY_MS;
    let done: StudyEntry | undefined;
    if (dueAt !== null) {
      while (i < sorted.length && (sorted[i]?.at ?? 0) < dueAt) i++;
      done = sorted[i];
      if (done) i++;
    }
    steps.push({ step: k + 1, day, dueAt, doneAt: done?.at ?? null, studyId: done?.id ?? null });
    if (done) {
      anchor = dayStart(done.at);
      prevDay = day;
    } else open = true;
  });
  return steps;
}

export interface FoldInput {
  readonly tenantId: string;
  readonly personId: string;
  readonly sims: readonly Simulation[];
  readonly scenarios: readonly Scenario[];
  readonly studies: readonly StudyEntry[];
  /** the person's own published plans; null: not read (lesson planning off): each unit keeps its applied part */
  readonly plans: readonly LessonPlan[] | null;
  /** the current records (latest per unit) */
  readonly current: readonly ProgressRecord[];
  readonly engine?: string;
}

/** A record before it is kept (its id and time come with the write). */
export type RecordDraft = Omit<ProgressRecord, 'id' | 'computedAt'>;

const planTerms = (p: LessonPlan): string[] => [...new Set(Object.values(p.pedagogy.terms).flat())];

/** Every record the sources give now. */
export function foldProgress(x: FoldInput): RecordDraft[] {
  const engine = x.engine ?? PROGRESS_ENGINE;
  const meta = new Map(x.scenarios.map(s => [s.id, s]));
  const counted = countedRuns(x.sims);
  const prev = new Map(x.current.map(r => [r.unit, r]));
  const runsOf = new Map<string, Simulation[]>();
  for (const s of counted) for (const t of meta.get(s.scenarioId)?.terms ?? []) runsOf.set(t, [...(runsOf.get(t) ?? []), s]);
  const plansOf = new Map<string, LessonPlan[]>();
  for (const p of [...(x.plans ?? [])].sort((a, b) => (a.publishedAt ?? 0) - (b.publishedAt ?? 0) || (a.id < b.id ? -1 : 1)))
    for (const t of planTerms(p)) plansOf.set(t, [...(plansOf.get(t) ?? []), p]);
  const studiesOf = new Map<string, StudyEntry[]>();
  for (const e of [...x.studies].sort(byAt)) studiesOf.set(e.unit, [...(studiesOf.get(e.unit) ?? []), e]);
  // units whose applied part is kept while plans are not read
  const keptApplied = (unit: string): { n: number; ids: readonly string[] } => {
    const r = prev.get(unit);
    return r && x.plans === null ? { n: (r.state as UnitState).applied, ids: r.sources.plans } : { n: 0, ids: [] };
  };
  const units = new Set([...runsOf.keys(), ...plansOf.keys(), ...studiesOf.keys()]);
  if (x.plans === null) for (const [u, r] of prev) if (u !== OVERALL && r.sources.plans.length) units.add(u);
  const out: RecordDraft[] = [];
  for (const unit of [...units].sort()) {
    const runs = runsOf.get(unit) ?? [];
    const studies = studiesOf.get(unit) ?? [];
    const learned = studies.find(e => e.kind === 'learned');
    const steps = learned
      ? reviewSteps(
          learned.at,
          studies.filter(e => e.kind === 'reviewed'),
        )
      : [];
    const done = steps.filter(s => s.doneAt !== null).length;
    const next = steps.find(s => s.doneAt === null);
    const plans = x.plans === null ? null : (plansOf.get(unit) ?? []);
    const applied = plans === null ? keptApplied(unit) : { n: plans.length, ids: plans.map(p => p.id) };
    const state: UnitState = {
      learnedAt: learned?.at ?? null,
      practised: runs.length,
      applied: applied.n,
      reviewed: done,
      steps,
      nextReviewAt: next?.dueAt ?? null,
      badgeReady: !!learned && runs.length >= BADGE_MIN_RUNS && done >= 1,
    };
    const sources: RecordSources = { runs: runs.map(s => s.id), plans: [...applied.ids], studies: studies.map(e => e.id) };
    const through = Math.max(
      0,
      ...runs.map(s => s.completedAt ?? 0),
      ...studies.map(e => e.at),
      ...(plans ?? []).map(p => p.publishedAt ?? 0),
      plans === null ? (prev.get(unit)?.through ?? 0) : 0,
    );
    out.push({ tenantId: x.tenantId, personId: x.personId, unit, engine, through, state, sources });
  }
  const p = progressOf(x.sims, x.scenarios);
  const overall: OverallState = {
    completed: p.completed,
    minutes: p.minutes,
    terms: p.terms,
    scenarios: p.scenarios,
  };
  out.unshift({
    tenantId: x.tenantId,
    personId: x.personId,
    unit: OVERALL,
    engine,
    through: Math.max(0, ...x.sims.map(s => s.updatedAt)),
    state: overall,
    sources: { runs: [], plans: [], studies: [], runCount: x.sims.length },
  });
  return out;
}

/**
 * Two stored values compared by content: PostgreSQL's jsonb does not keep the order of an object's keys, so a value read
 * back from the database is compared with sorted keys, never as `JSON.stringify` writes it.
 */
export const sameJson = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

const sameRecord = (a: RecordDraft, b: ProgressRecord): boolean =>
  a.engine === b.engine && a.through === b.through && sameJson(a.state, b.state) && sameJson(a.sources, b.sources);

/** The drafts that differ from the current records (a new engine version: all of them). */
export const changedRecords = (drafts: readonly RecordDraft[], current: readonly ProgressRecord[]): RecordDraft[] => {
  const now = new Map(current.map(r => [r.unit, r]));
  return drafts.filter(d => {
    const c = now.get(d.unit);
    return !c || !sameRecord(d, c);
  });
};

/** The units due for review at `now`, the earliest first. */
export const dueUnits = (records: readonly ProgressRecord[], now: number): { unit: string; dueAt: number }[] =>
  records
    .filter(r => r.unit !== OVERALL && (r.state as UnitState).nextReviewAt !== null)
    .map(r => ({ unit: r.unit, dueAt: (r.state as UnitState).nextReviewAt ?? 0 }))
    .filter(x => x.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt || (a.unit < b.unit ? -1 : 1));
