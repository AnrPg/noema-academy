/**
 * The settings of phase 1 (the learning loops on the device) and the ones phase 2 reads first, from the contracts catalogue
 * §3 and the learning experience §13.4. Phase 2 adds the institutional ones (grading, enrolment, delivery …).
 */
import type { JsonSchema } from '../operations/descriptor.ts';
import type { Direction, SettingDescriptor, SettingLevel } from './descriptor.ts';
import { ROLLOUT_MODES } from './descriptor.ts';

const ADDED = '2026-12-22';
const P: SettingLevel = 'platform',
  T: SettingLevel = 'tenant',
  R: SettingLevel = 'programme',
  S: SettingLevel = 'section',
  I: SettingLevel = 'person';

interface Def {
  readonly schema: JsonSchema;
  readonly default: unknown;
  readonly levels: readonly SettingLevel[];
  readonly codes: readonly string[];
  readonly direction?: Direction;
  readonly directionFrom?: SettingLevel;
  readonly range?: { readonly min: number; readonly max: number };
  readonly order?: readonly unknown[];
  readonly lockable?: boolean;
  readonly flag?: boolean;
}
const def = (key: string, d: Def): SettingDescriptor =>
  Object.freeze({
    key,
    schema: d.schema,
    default: d.default,
    levels: d.levels,
    lockable: d.lockable ?? true,
    direction: d.direction ?? 'any',
    ...(d.directionFrom ? { directionFrom: d.directionFrom } : {}),
    ...(d.range ? { range: d.range } : {}),
    ...(d.order ? { order: d.order } : {}),
    ...(d.flag ? { flag: true } : {}),
    labelKey: 'setting.' + key,
    added: ADDED,
    codes: d.codes,
  });

const int = (min: number, max: number): JsonSchema => ({ type: 'integer', minimum: min, maximum: max });
const num = (min: number, max: number): JsonSchema => ({ type: 'number', minimum: min, maximum: max });
const bool: JsonSchema = { type: 'boolean' };
const hours: JsonSchema = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
    to: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
  },
  required: ['from', 'to'],
  additionalProperties: false,
};
const day: JsonSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const range01: JsonSchema = { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 2, maxItems: 2 };
const rollout: JsonSchema = { enum: [...ROLLOUT_MODES] };
const POWER_ORDER = ['inform', 'suggest', 'nudge', 'block', 'enforce'] as const;
const power: JsonSchema = { enum: [...POWER_ORDER] };

/** The ten learning agents of the locked plan (ADR 019). */
export const AGENT_IDS = [
  'memory',
  'errors',
  'diagnosis',
  'planner',
  'metacog',
  'wellbeing',
  'feedback',
  'quality',
  'pedagogy',
  'outcomes',
] as const;
/** The signal detectors of L1-ATT (retention, time, kind of error, gaps, metacognition, fatigue, boredom). */
export const SIGNAL_IDS = ['retention', 'pace', 'error_kind', 'gaps', 'metacog', 'fatigue', 'boredom'] as const;
/** The first power of each agent (ADR 019: learner agents reach the learner as a nudge at most). */
const AGENT_POWER: Readonly<Record<(typeof AGENT_IDS)[number], string>> = {
  memory: 'suggest',
  errors: 'suggest',
  diagnosis: 'suggest',
  planner: 'suggest',
  metacog: 'nudge',
  wellbeing: 'nudge',
  feedback: 'suggest',
  quality: 'inform',
  pedagogy: 'suggest',
  outcomes: 'inform',
};

export const SETTINGS: readonly SettingDescriptor[] = [
  def('learning.mastery.autonomous_threshold', {
    schema: num(0.75, 0.95),
    default: 0.85,
    levels: [P, T, S],
    range: { min: 0.75, max: 0.95 },
    codes: ['Ξ1', 'Ξ20'],
  }),
  def('learning.mastery.min_families', { schema: int(1, 10), default: 2, levels: [P, T, S], codes: ['Ξ20'] }),
  def('learning.mastery.min_days', { schema: int(1, 30), default: 2, levels: [P, T, S], codes: ['Ξ20'] }),
  def('learning.zone.target_success', { schema: range01, default: [0.7, 0.85], levels: [P, T, I], codes: ['Ξ10'] }),
  def('learning.session.default_minutes', { schema: { enum: [5, 10, 15, 25, 40] }, default: 15, levels: [T, I], codes: ['Ξ10'] }),
  def('learning.diagnosis.max_probes_daily', {
    schema: int(0, 10),
    default: 1,
    levels: [P, T, I],
    direction: 'lower',
    directionFrom: I,
    codes: ['Ξ6'],
  }),
  def('learning.diagnosis.budget_dedicated_minutes', { schema: int(0, 60), default: 10, levels: [T, S], codes: ['Ξ6'] }),
  def('learning.recheck.days', {
    schema: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 365 }, minItems: 1, maxItems: 8 },
    default: [1, 7, 21, 35],
    levels: [P, T],
    codes: ['Ξ9'],
  }),
  def('learning.feedback.hyper_correction', { schema: bool, default: true, levels: [P, T], codes: ['Ξ12'] }),
  def('learning.hints.min_think_seconds', { schema: int(0, 120), default: 8, levels: [T, S, I], codes: ['Ξ12'] }),
  def('learning.error_question.enabled', { schema: bool, default: true, levels: [T, I], codes: ['Ξ5'] }),
  def('metacog.min_stage', { schema: int(0, 5), default: 0, levels: [T, S], codes: ['Ξ14'] }),
  def('metacog.confidence_sampling', { schema: num(0, 1), default: 1, levels: [P, I], codes: ['Ξ14', 'Ξ15'] }),
  def('wellbeing.intervention_budget', {
    schema: int(0, 10),
    default: 3,
    levels: [P, T, I],
    direction: 'lower',
    directionFrom: I,
    codes: ['Ξ18'],
  }),
  def('wellbeing.quiet_hours', { schema: hours, default: { from: '22:00', to: '08:00' }, levels: [T, I], codes: ['Ξ18'] }),
  def('wellbeing.quiet_mode', { schema: bool, default: false, levels: [I], lockable: false, codes: ['Ξ18'] }),
  def('motivation.leaderboards', {
    schema: bool,
    default: false,
    levels: [T, S, I],
    direction: 'off_only',
    directionFrom: I,
    codes: ['Ξ19'],
  }),
  def('motivation.streak_freeze', { schema: bool, default: true, levels: [P, T], codes: ['Ξ19'] }),
  def('pedagogy.policy_version', {
    schema: { type: 'string', pattern: '^[a-z0-9-]+@[0-9]+\\.[0-9]+\\.[0-9]+$' },
    default: 'noema-self-study@1.0.0',
    // no tenant level (round 3 S2-3-10): a tenant's policy in force is its last published policy (docs/adr/064), one
    // source of truth; the platform's and a section's levels stay the learner's device's
    levels: [P, S],
    codes: ['Ξ21'],
  }),
  def('outcomes.experiments_enabled', { schema: bool, default: false, levels: [T], codes: ['Ξ28'] }),
  def('class.min_group_size', { schema: int(5, 100), default: 5, levels: [P, T], direction: 'higher', codes: ['Ξ22', 'Ξ29'] }),
  def('reports.min_group_size', { schema: int(5, 100), default: 5, levels: [P, T], direction: 'higher', codes: ['Κ1'] }),
  def('errors.taxonomy_release', {
    schema: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$' },
    default: '1.0.0',
    levels: [P],
    codes: ['Ξ2'],
  }),
  def('notifications.quiet_hours', { schema: hours, default: { from: '22:00', to: '08:00' }, levels: [T, I], codes: ['Θ3'] }),
  def('agents.governor.notifications_per_day', {
    schema: int(0, 20),
    default: 3,
    levels: [T, I],
    direction: 'lower',
    directionFrom: I,
    codes: [],
  }),
  def('planner.lanes', {
    schema: {
      type: 'object',
      properties: { retention: num(0, 1), diagnosis: num(0, 1) },
      required: ['retention', 'diagnosis'],
      additionalProperties: false,
    },
    default: { retention: 0.7, diagnosis: 0.3 },
    levels: [T, I],
    codes: ['Ξ10'],
  }),
  def('memory.model_by_card_type', {
    schema: {
      type: 'object',
      properties: { concept: { enum: ['fsrs6', 'hlr'] }, vocabulary: { enum: ['fsrs6', 'hlr'] } },
      additionalProperties: false,
    },
    default: { concept: 'fsrs6', vocabulary: 'fsrs6' },
    levels: [P, I],
    codes: ['Ξ34'],
  }),
  // the institutions area of the app (docs/adr/054, Δ9): platform = the site's config.js `institutions` (noema-web's
  // NOEMA_INSTITUTIONS), read by the app's door (src/composition/inst-door.ts); tenant = the tenant's own `enabled` switch
  def('institutions.enabled', { schema: bool, default: false, levels: [P, T], codes: ['Δ9'] }),
  // the institutions' feature switches (docs/adr/016, src/contracts/features.ts): platform = the operator's assignment
  // (inst.platform_settings, no release needed), tenant = the tenant's own switch (inst.feature_switches,
  // org.set_feature); off hides the feature from everyone, and its data is kept. off_only from the tenant down: a
  // tenant may switch off what the platform has on, never on what the platform switched off (phase-3 review S1R2-05)
  // teacher development (docs/adr/062): rehearsals, simulations, diagnoses and suggestions
  def('tdev.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Τ2'] }),
  // lesson planning (docs/adr/060, 061): outcomes, frameworks, lesson plans, their checks and AI drafts
  def('plan.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Δ2', 'Δ3', 'Τ3', 'Δ4'],
  }),
  // the pedagogy policy at run time (docs/adr/064): bindings, policies, previews, explanations and teacher predictions
  def('pedagogy.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ξ21', 'Ξ24'] }),
  // a school's structure (docs/adr/075, 076): units, roles per unit, the calendar, branding, rooms and class staff
  def('school.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Α2', 'Α4', 'Α6', 'Α7', 'Α8', 'Γ3'],
  }),
  // applications, the enrolment lifecycle and the student record (docs/adr/077)
  def('enrolment.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Β6', 'Β8', 'Β9'],
  }),
  // the institution's library, course templates and course copies (docs/adr/078)
  def('library.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Δ5', 'Δ7'] }),
  // a school's sign-in and roster (docs/adr/079): single sign-on, SCIM, children's cards, roster import and sync
  def('sso.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Β2', 'Β3', 'Β4', 'Λ2'],
  }),
  // a class's schedule (docs/adr/080): the dated syllabus, the publication schedule, the timetable and its meetings
  def('schedule.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Δ1', 'Δ6', 'Γ4'],
  }),
  // a class at work (docs/adr/081): its groups, video links, live lessons and attendance
  def('lessons.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Γ2', 'Γ5', 'Γ6', 'Γ7'],
  }),
  // a school's announcements and conversations (docs/adr/082)
  def('comm.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Θ1', 'Θ2'] }),
  // each person's calendar feed (docs/adr/085): its address, and the feeds calendar apps fetch
  def('calendar.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Λ4'] }),
  // the homework load across classes, and the oral check of authenticity (docs/adr/086)
  def('workload.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ε8'] }),
  def('oral_checks.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ε9'] }),
  // a school's exams (docs/adr/087): the item bank, blueprints, variants, accommodations, oral and practical sheets; their
  // marking, appeals and item analysis (docs/adr/089)
  def('exams.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['ΣΤ1', 'ΣΤ2', 'ΣΤ3', 'ΣΤ4', 'ΣΤ5', 'ΣΤ6', 'ΣΤ7', 'ΣΤ8'],
  }),
  // office hours, their bookings and the staff's public profiles (docs/adr/088)
  def('office.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Θ4', 'Ι5'] }),
  // the diagnosis after an exam's score is final (docs/adr/090): per learner and outcome, approved by a person
  def('exam_diagnosis.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ξ30'] }),
  // early warnings to the staff, progress reports for families, normalisation of grades, the portfolio (docs/adr/091)
  def('early_warning.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ζ5'] }),
  def('progress_reports.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ζ6'] }),
  def('normalisation.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Ζ7'] }),
  def('portfolio.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['ΣΤ9'] }),
  // LTI 1.3 Advantage (docs/adr/092): launches from learning platforms, deep linking, AGS scores and NRPS rosters
  def('lti.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Λ1'] }),
  // programmes, ECTS and course registration (docs/adr/093): the switch, the registration window (days in the tenant's
  // time zone; none set: registration is closed), what a full section does, and how far it may be overbooked
  def('programmes.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Β7'] }),
  def('enrolment.window', {
    schema: {
      type: ['object', 'null'],
      properties: { opens: day, closes: day, dropUntil: day },
      required: ['opens', 'closes'],
      additionalProperties: false,
    },
    default: null,
    levels: [T, R, S],
    codes: ['Β7'],
  }),
  def('enrolment.capacity_policy', {
    schema: { enum: ['hard', 'waitlist', 'overbook_percent'] },
    default: 'waitlist',
    levels: [T, S],
    codes: ['Β7'],
  }),
  def('enrolment.overbook_percent', { schema: int(0, 100), default: 10, levels: [T, S], range: { min: 0, max: 100 }, codes: ['Β7'] }),
  // the school's reports and its staff's workload, the anonymous course evaluation, exports (docs/adr/095)
  def('school_reports.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Κ1', 'Κ2'],
  }),
  def('course_evaluation.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Κ3'] }),
  def('report_exports.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Κ5'] }),
  // the school's learning aggregates for its managers and heads of units (docs/adr/096)
  def('programme_learning.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Ξ29'],
  }),
  // a school's learning record store and wellbeing alerts to the counsellor (docs/adr/097)
  def('lrs.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Λ3'] }),
  def('wellbeing_alerts.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Μ5'] }),
  // graduation rules, the degree audit, what-if and transcripts (docs/adr/101, 102)
  def('graduation.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Η1', 'Η2', 'Η3'],
  }),
  // certificates, verifiable credentials, micro-credentials and wallet offers (docs/adr/104, 105)
  def('credentials.enabled', {
    schema: bool,
    default: true,
    levels: [P, T],
    direction: 'off_only',
    directionFrom: T,
    codes: ['Η4', 'Η5', 'Η6', 'Η7'],
  }),
  // quality-assurance packs of a programme (docs/adr/106)
  def('qa_exports.enabled', { schema: bool, default: true, levels: [P, T], direction: 'off_only', directionFrom: T, codes: ['Κ4'] }),
  def('share.wellbeing_visible_to_teacher', { schema: bool, default: false, levels: [I], lockable: false, codes: ['Μ5'] }),
  ...AGENT_IDS.flatMap(a => [
    // ADR 016: a new agent starts observing only; it is promoted (soft_block, hard_block) after its rollout is measured
    def(`agents.${a}.rollout`, { schema: rollout, default: 'observe_only', levels: [P, T, I], flag: true, codes: [] }),
    def(`agents.${a}.max_power`, {
      schema: power,
      default: AGENT_POWER[a],
      levels: [P, T, I],
      direction: 'lower',
      order: POWER_ORDER,
      codes: [],
    }),
  ]),
  ...SIGNAL_IDS.map(s => def(`signals.${s}.enabled`, { schema: bool, default: true, levels: [P, T], codes: [] })),
];
