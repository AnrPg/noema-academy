/**
 * The homework load across a learner's classes and the short oral check of authenticity (plan S1-ASG, docs/adr/086),
 * context C7, shared by the operations' schemas (catalog/assign.ts), the WorkloadStore port and its adapters, and the
 * assignments feature.
 *
 *  · Load limits: per day and per week, minutes of work and tests (LOAD_MEASURES). The school (a manager of the tenant)
 *    sets its defaults on a unit of its tree — usually a year group — and a unit's own admins (unit.manage there) may
 *    only LOWER them for their unit: no limit of a unit is ever above one of the same measure in a unit above it, nor
 *    a unit's own limit above the school's on the same unit (the domain and a trigger of 050_workload.sql). What
 *    applies to a class is the lowest of every limit on its unit and above; to a learner, the lowest over every class
 *    they are in.
 *  · Load: each published assignment that goes to the learner counts on the day it is due for them (a variant's extra
 *    days, an extension), in the tenant's time zone: its estimated minutes (homework and tests) and, for a test, one
 *    test. A week starts on the tenant's first day of the week (Monday or Sunday, its settings). Excused work does not
 *    count.
 *  · Publishing over a limit is not refused: the teacher previews the load (assign.check_workload), and publishing work
 *    that goes over a limit takes their explicit acknowledgement, which is kept (LoadOverride) with its event.
 *  · Authenticity: no proctoring, camera, voice or AI detection. A teacher may flag a piece of handed-in work for a short
 *    oral check, schedule the talk and record notes after it; the outcome is their judgement with a reason. Nothing of
 *    it goes to a family; the learner sees only that a talk is scheduled and when.
 */
import type { WorkKind } from './assignments.ts';

export const LOAD_MEASURES = ['minutesPerDay', 'minutesPerWeek', 'testsPerDay', 'testsPerWeek'] as const;
export type LoadMeasure = (typeof LOAD_MEASURES)[number];
/** A set of limits: a value per measure, null where this set says nothing. */
export type LoadLimits = Readonly<Record<LoadMeasure, number | null>>;
export const NO_LIMITS: LoadLimits = Object.freeze({ minutesPerDay: null, minutesPerWeek: null, testsPerDay: null, testsPerWeek: null });

/** Who set a unit's limits: the school (a manager: its defaults) or the unit itself (only lower than what is above). */
export const LIMIT_SCOPES = ['school', 'unit'] as const;
export type LimitScope = (typeof LIMIT_SCOPES)[number];

export const WORKLOAD_LIMITS = Object.freeze({
  /** the highest value of each measure */
  maxMinutesPerDay: 1440,
  maxMinutesPerWeek: 10_080,
  maxTestsPerDay: 20,
  maxTestsPerWeek: 50,
  /** the most days a load view spans */
  maxDays: 42,
  /** the most learners a view or a check weighs at once */
  maxLearners: 2000,
  /** the most conflicts a check lists (the count is always whole) */
  maxConflicts: 500,
  /** an oral check's reason, notes and the reason of its outcome */
  maxReason: 1000,
  maxNotes: 4000,
  maxPlace: 120,
  /** how long a talk lasts, in minutes */
  minTalk: 5,
  maxTalk: 30,
});

/** The highest value each measure may be given. */
export const MEASURE_MAX: Readonly<Record<LoadMeasure, number>> = Object.freeze({
  minutesPerDay: WORKLOAD_LIMITS.maxMinutesPerDay,
  minutesPerWeek: WORKLOAD_LIMITS.maxMinutesPerWeek,
  testsPerDay: WORKLOAD_LIMITS.maxTestsPerDay,
  testsPerWeek: WORKLOAD_LIMITS.maxTestsPerWeek,
});

/** A unit's limits as one scope set them. */
export interface UnitLoadLimits {
  readonly tenantId: string;
  readonly unitId: string;
  readonly scope: LimitScope;
  readonly limits: LoadLimits;
  readonly setBy: string;
  readonly setAt: number;
}

/** One published assignment due for a learner, as the load counts it (inst.learner_load). */
export interface LoadEntry {
  readonly learnerId: string;
  readonly assignmentId: string;
  readonly classId: string;
  /** the learner's own due time (variant, extension) */
  readonly dueAt: number;
  readonly minutes: number | null;
  readonly kind: WorkKind;
}

/** Work published over a limit: who acknowledged it and what it went over (counts and days, never who). */
export interface LoadOverride {
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly publishedBy: string;
  readonly publishedAt: number;
  /** how many learners it took over a limit */
  readonly learners: number;
  /** the days (YYYY-MM-DD, the tenant's) and the measures it went over */
  readonly days: readonly string[];
  readonly measures: readonly LoadMeasure[];
}

export const ORAL_CHECK_ID_PATTERN = '^oc_[A-Za-z0-9_-]{6,64}$';
/** flagged (staff only) → scheduled (the learner sees when) → done (notes and the teacher's judgement), or cancelled */
export const ORAL_CHECK_STATES = ['flagged', 'scheduled', 'done', 'cancelled'] as const;
export type OralCheckState = (typeof ORAL_CHECK_STATES)[number];
/** the open states (screen B lists them) */
export const OPEN_ORAL_CHECK_STATES: readonly OralCheckState[] = Object.freeze(['flagged', 'scheduled']);
/**
 * The teacher's judgement after the talk, always with a reason: the learner explained the work as their own
 * (`explained`), only in part (`partly`), or could not (`not_explained`). Never a machine's verdict.
 */
export const ORAL_OUTCOMES = ['explained', 'partly', 'not_explained'] as const;
export type OralOutcome = (typeof ORAL_OUTCOMES)[number];

export interface OralCheck {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly submissionId: string;
  readonly learnerId: string;
  readonly state: OralCheckState;
  /** why the teacher asks for the talk (staff only) */
  readonly reason: string;
  readonly requestedBy: string;
  readonly requestedAt: number;
  readonly scheduledAt: number | null;
  readonly minutes: number | null;
  readonly place: string | null;
  readonly scheduledBy: string | null;
  readonly notes: string | null;
  readonly outcome: OralOutcome | null;
  readonly outcomeReason: string | null;
  readonly recordedBy: string | null;
  readonly recordedAt: number | null;
  readonly cancelledBy: string | null;
  readonly cancelledAt: number | null;
  /** grows by one on every change */
  readonly revision: number;
}

/** The rules a refusal names (params.rule; words in i18n/inst-assign, inst.assign.load.problem.<rule>). */
export const WORKLOAD_RULES = [
  'limit_range',
  'limit_empty',
  'limit_raises',
  'over_load_limit',
  'no_unit',
  'span',
  'too_many_learners',
  'not_handed_in',
  'oral_check_open',
  'oral_check_state',
  'talk_in_past',
  'talk_length',
  'reason_empty',
] as const;
export type WorkloadRule = (typeof WORKLOAD_RULES)[number];
/** the rules the database raises by name (050_workload.sql) */
export const WORKLOAD_DB_RULES: readonly WorkloadRule[] = Object.freeze([
  'limit_raises',
  'not_handed_in',
  'oral_check_open',
  'oral_check_state',
]);
