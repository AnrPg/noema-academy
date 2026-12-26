/**
 * The homework load across a learner's classes and the short oral check of authenticity (plan S1-ASG, docs/adr/086),
 * context C7, on the server (noema-api). Setting limits, estimating, checking and keeping oral checks are a person's
 * own acts (staff), so none is served to agents over MCP. No proctoring, camera, voice or AI detection: an oral check's
 * outcome is the teacher's judgement with a reason.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { ASSIGNMENT_ID_PATTERN, MAX_ESTIMATE_MINUTES, WORK_KINDS } from '../../assignments.ts';
import { SUBMISSION_ID_PATTERN, PART_KINDS } from '../../submissions.ts';
import { DAY_PATTERN, UNIT_ID_PATTERN } from '../../school.ts';
import {
  LIMIT_SCOPES,
  LOAD_MEASURES,
  MEASURE_MAX,
  ORAL_CHECK_ID_PATTERN,
  ORAL_CHECK_STATES,
  ORAL_OUTCOMES,
  WORKLOAD_LIMITS as L,
} from '../../workload.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const ASSIGNMENT_ID = str({ pattern: ASSIGNMENT_ID_PATTERN });
const SUBMISSION_ID = str({ pattern: SUBMISSION_ID_PATTERN });
const ORAL_CHECK_ID = str({ pattern: ORAL_CHECK_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const DAY = str({ pattern: DAY_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const MEASURE = oneOf(LOAD_MEASURES);
const SCOPE = oneOf(LIMIT_SCOPES);
const MINUTES = int({ minimum: 0 });
const COUNT = int({ minimum: 0 });

/** a set of limits: a value per measure that is set */
const limits = obj(Object.fromEntries(LOAD_MEASURES.map(m => [m, int({ minimum: 0, maximum: MEASURE_MAX[m] })])));
const limitInput = Object.fromEntries(LOAD_MEASURES.map(m => [m, { type: ['integer', 'null'], minimum: 0, maximum: MEASURE_MAX[m] }]));
const limitsAnswer = obj(
  {
    tenantId: TENANT_ID,
    unitId: UNIT_ID,
    own: arr(obj({ scope: SCOPE, limits, setBy: PERSON, setAt: WHEN }, ['scope', 'limits', 'setBy', 'setAt'])),
    above: arr(obj({ unitId: UNIT_ID, scope: SCOPE, limits }, ['unitId', 'scope', 'limits'])),
    effective: limits,
    /** where each measure in force comes from */
    from: obj(Object.fromEntries(LOAD_MEASURES.map(m => [m, obj({ unitId: UNIT_ID, scope: SCOPE }, ['unitId', 'scope'])]))),
  },
  ['tenantId', 'unitId', 'own', 'above', 'effective', 'from'],
);
const conflict = obj({ learnerId: PERSON, day: DAY, measure: MEASURE, value: MINUTES, limit: MINUTES }, [
  'learnerId',
  'day',
  'measure',
  'value',
  'limit',
]);
const item = obj(
  {
    classId: CLASS_ID,
    minutes: int({ minimum: 1, maximum: MAX_ESTIMATE_MINUTES }),
    kind: oneOf(WORK_KINDS),
    /** only for work the person may read */
    assignmentId: ASSIGNMENT_ID,
    title: str(),
  },
  ['classId', 'kind'],
);
const dayCell = obj({ day: DAY, minutes: MINUTES, tests: COUNT, unestimated: int({ minimum: 1 }), over: arr(MEASURE), items: arr(item) }, [
  'day',
  'minutes',
  'tests',
  'over',
  'items',
]);
const weekCell = obj({ week: DAY, minutes: MINUTES, tests: COUNT, over: arr(MEASURE) }, ['week', 'minutes', 'tests', 'over']);
const learnerRowProps = { learnerId: PERSON, limits, days: arr(dayCell), weeks: arr(weekCell) };
const learnerRow = obj(learnerRowProps, ['learnerId', 'limits', 'days', 'weeks']);
const span = { from: DAY, dayCount: int({ minimum: 1, maximum: L.maxDays }), timeZone: str() };
const spanInput = { from: DAY, days: int({ minimum: 1, maximum: L.maxDays }) };

const oralCheck = obj(
  {
    id: ORAL_CHECK_ID,
    tenantId: TENANT_ID,
    classId: CLASS_ID,
    assignmentId: ASSIGNMENT_ID,
    /** staff only: the work, why it was asked, the notes and the judgement */
    submissionId: SUBMISSION_ID,
    learnerId: PERSON,
    state: oneOf(ORAL_CHECK_STATES),
    reason: str({ maxLength: L.maxReason }),
    requestedBy: PERSON,
    requestedAt: WHEN,
    scheduledAt: WHEN,
    minutes: int({ minimum: L.minTalk, maximum: L.maxTalk }),
    place: str({ maxLength: L.maxPlace }),
    notes: str({ maxLength: L.maxNotes }),
    outcome: oneOf(ORAL_OUTCOMES),
    outcomeReason: str({ maxLength: L.maxReason }),
    recordedAt: WHEN,
    cancelledAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'classId', 'assignmentId', 'learnerId', 'state', 'revision'],
);
const checkRef = {
  tenantId: TENANT_ID,
  oralCheckId: ORAL_CHECK_ID,
  /** the revision read (stale: state.stale_revision) */
  expectedRevision: int({ minimum: 1 }),
};
const historyEvent = obj(
  {
    at: WHEN,
    kind: oneOf(['started', 'file_added', 'file_uploaded', 'handed_in', 'asked_again']),
    version: int({ minimum: 1 }),
    partId: str(),
    partKind: oneOf(PART_KINDS),
    size: int({ minimum: 1 }),
    counted: WHEN,
    deviceAt: WHEN,
    offline: bool(),
    late: bool(),
    characters: COUNT,
    items: COUNT,
  },
  ['at', 'kind', 'version'],
);

export const WORKLOAD_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'assign.get_load_limits',
    context: 'C7',
    summary:
      'The homework load limits of a unit of the school (minutes and tests per day and per week): its own (the school’s defaults and the unit’s own), those of the units above it, and what holds there — the lowest of each — with where each comes from. Any member.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID }, ['tenantId', 'unitId']),
    output: limitsAnswer,
    errors: ['state.not_found'],
    examples: [{ title: 'Year 2', audience: 'admin', input: { tenantId: 'tn_abc123', unitId: 'ou_year2abc' } }],
    runs: 'server',
  }),
  command({
    name: 'assign.set_load_limits',
    context: 'C7',
    summary:
      'Set a unit’s homework load limits (null or absent: none of that measure here): scope school — the school’s defaults, usually on a year group, a manager only; scope unit — the unit’s own, also whoever may manage the unit, only lower. No limit may be above one higher up (input.constraint, rule limit_raises). Setting it again replaces it.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, scope: SCOPE, ...limitInput }, ['tenantId', 'unitId', 'scope']),
    output: limitsAnswer,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LoadLimitsSet'],
    idempotent: true,
    examples: [
      {
        title: 'Year 2: 90 minutes a day, 2 tests a week',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', unitId: 'ou_year2abc', scope: 'school', minutesPerDay: 90, testsPerWeek: 2 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.clear_load_limits',
    context: 'C7',
    summary: 'Take a unit’s limits of one scope away (what is above it holds again). The same people as assign.set_load_limits.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, scope: SCOPE }, ['tenantId', 'unitId', 'scope']),
    output: limitsAnswer,
    errors: ['state.not_found'],
    emits: ['LoadLimitsCleared'],
    examples: [
      { title: 'Back to the school’s', audience: 'admin', input: { tenantId: 'tn_abc123', unitId: 'ou_2bclass1', scope: 'unit' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.set_estimate',
    context: 'C7',
    summary:
      'How long a piece of work is expected to take, in minutes (null: not estimated; it counts no minutes), and whether it is homework or a test: what the homework load counts. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        estimatedMinutes: { type: ['integer', 'null'], minimum: 1, maximum: MAX_ESTIMATE_MINUTES },
        workKind: oneOf(WORK_KINDS),
      },
      ['tenantId', 'assignmentId', 'estimatedMinutes'],
    ),
    output: obj(
      { assignmentId: ASSIGNMENT_ID, estimatedMinutes: int({ minimum: 1, maximum: MAX_ESTIMATE_MINUTES }), workKind: oneOf(WORK_KINDS) },
      ['assignmentId', 'workKind'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentEstimateSet'],
    idempotent: true,
    examples: [
      {
        title: 'A 40-minute test',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', estimatedMinutes: 40, workKind: 'test' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.check_workload',
    context: 'C7',
    summary:
      'Before publishing: what a piece of work does to the homework load of each learner it goes to, across all their classes — on their own due day and in its week, with their limits — and every learner and day it takes over a limit. Over a limit, assign.publish takes acknowledgeOverLimit: true. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID }, ['tenantId', 'assignmentId']),
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        timeZone: str(),
        estimatedMinutes: int({ minimum: 1, maximum: MAX_ESTIMATE_MINUTES }),
        unestimated: bool(),
        workKind: oneOf(WORK_KINDS),
        weighed: COUNT,
        overLimit: bool(),
        learnersOver: COUNT,
        days: arr(DAY),
        measures: arr(MEASURE),
        conflicts: arr(conflict, { maxItems: L.maxConflicts }),
        conflictCount: COUNT,
        needsAcknowledgement: bool(),
      },
      ['assignmentId', 'timeZone', 'workKind', 'weighed', 'overLimit', 'learnersOver', 'days', 'measures', 'conflicts', 'conflictCount'],
    ),
    errors: ['state.not_found'],
    nextActions: ['assign.publish', 'assign.set_estimate'],
    examples: [{ title: 'Is Friday too much?', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'assign.get_class_load',
    context: 'C7',
    summary: `A class’s load calendar: for each of its learners, the days of a span (1 to ${String(L.maxDays)}) with work due across all their classes — minutes, tests, pieces not estimated, the limits it goes over and each piece (another class’s by its class, minutes and kind only) — their weeks and their limits. Its teachers, the managers, and whoever may see the learners of its unit.`,
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, ...spanInput }, ['tenantId', 'classId', 'from', 'days']),
    output: obj({ classId: CLASS_ID, ...span, learners: arr(learnerRow) }, ['classId', 'from', 'dayCount', 'timeZone', 'learners']),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      { title: 'This week', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', from: '2027-01-11', days: 7 } },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.get_learner_load',
    context: 'C7',
    summary:
      'One learner’s load calendar across all their classes (your own when no learner is named): the days of a span with work due, their weeks and their limits. The learner, a manager, or a teacher of one of their classes.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, learnerId: PERSON, ...spanInput }, ['tenantId', 'from', 'days']),
    output: obj({ ...span, ...learnerRowProps }, ['from', 'dayCount', 'timeZone', 'learnerId', 'limits', 'days', 'weeks']),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'My next two weeks', audience: 'learner', input: { tenantId: 'tn_abc123', from: '2027-01-11', days: 14 } }],
    runs: 'server',
  }),
  query({
    name: 'assign.get_unit_load',
    context: 'C7',
    summary:
      'A heat map of a unit (a year group, a section): for each class below it and each day of the span, how many learners go over a limit, the most and the median minutes and the most tests — counts only, nobody named — and the work published over a limit there. A manager, or whoever may see the learners of the unit.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, ...spanInput }, ['tenantId', 'unitId', 'from', 'days']),
    output: obj(
      {
        unitId: UNIT_ID,
        ...span,
        classes: arr(
          obj(
            {
              classId: CLASS_ID,
              unitId: UNIT_ID,
              name: str(),
              learners: COUNT,
              days: arr(
                obj({ day: DAY, learnersOver: COUNT, maxMinutes: MINUTES, medianMinutes: num({ minimum: 0 }), maxTests: COUNT }, [
                  'day',
                  'learnersOver',
                  'maxMinutes',
                  'medianMinutes',
                  'maxTests',
                ]),
              ),
            },
            ['classId', 'unitId', 'name', 'learners', 'days'],
          ),
        ),
        overrides: arr(
          obj(
            {
              assignmentId: ASSIGNMENT_ID,
              classId: CLASS_ID,
              publishedAt: WHEN,
              learners: int({ minimum: 1 }),
              days: arr(DAY),
              measures: arr(MEASURE),
            },
            ['assignmentId', 'classId', 'publishedAt', 'learners', 'days', 'measures'],
          ),
        ),
      },
      ['unitId', 'from', 'dayCount', 'timeZone', 'classes', 'overrides'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      {
        title: 'Year 2 this month',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', unitId: 'ou_year2abc', from: '2027-01-04', days: 28 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.request_oral_check',
    context: 'C7',
    summary:
      'Flag a piece of handed-in work for a short oral check (a talk about the work, instead of proctoring), saying why — staff only see it until the talk is scheduled. One open check per piece of work. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, submissionId: SUBMISSION_ID, reason: str({ minLength: 1, maxLength: L.maxReason }) }, [
      'tenantId',
      'submissionId',
      'reason',
    ]),
    output: oralCheck,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['OralCheckRequested'],
    nextActions: ['assign.schedule_oral_check', 'assign.get_writing_history'],
    examples: [
      {
        title: 'Talk about the essay',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          submissionId: 'sb_abc123',
          reason: 'Much beyond the drafts we saw in class; ask how the argument was built.',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.schedule_oral_check',
    context: 'C7',
    summary: `When and where the talk is (${String(L.minTalk)} to ${String(L.maxTalk)} minutes); it may be moved while scheduled. The learner then sees when and where (never why); the app sends nothing — you tell them. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        ...checkRef,
        at: WHEN,
        minutes: int({ minimum: L.minTalk, maximum: L.maxTalk }),
        place: str({ minLength: 1, maxLength: L.maxPlace }),
      },
      ['tenantId', 'oralCheckId', 'at', 'minutes'],
    ),
    output: oralCheck,
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    emits: ['OralCheckScheduled'],
    expectedRevision: true,
    examples: [
      {
        title: 'Tuesday after class',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', oralCheckId: 'oc_abc123', at: '2027-01-12T13:00:00Z', minutes: 10, place: 'Room 12' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.record_oral_check',
    context: 'C7',
    summary:
      'After the talk: your notes and your judgement — explained (the learner explained the work as their own), partly, or not_explained — with its reason. A person’s judgement, never a machine’s; nothing goes to the learner’s family. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        ...checkRef,
        notes: str({ minLength: 1, maxLength: L.maxNotes }),
        outcome: oneOf(ORAL_OUTCOMES),
        outcomeReason: str({ minLength: 1, maxLength: L.maxReason }),
      },
      ['tenantId', 'oralCheckId', 'notes', 'outcome', 'outcomeReason'],
    ),
    output: oralCheck,
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    emits: ['OralCheckRecorded'],
    expectedRevision: true,
    examples: [
      {
        title: 'Explained well',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          oralCheckId: 'oc_abc123',
          notes: 'Walked me through the sources and the second argument; rewrote a paragraph on the spot.',
          outcome: 'explained',
          outcomeReason: 'Knew the work in depth and could extend it.',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.cancel_oral_check',
    context: 'C7',
    summary: 'Call off an open oral check (flagged or scheduled). A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj(checkRef, ['tenantId', 'oralCheckId']),
    output: oralCheck,
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    emits: ['OralCheckCancelled'],
    expectedRevision: true,
    examples: [{ title: 'Not needed', audience: 'teacher', input: { tenantId: 'tn_abc123', oralCheckId: 'oc_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'assign.list_oral_checks',
    context: 'C7',
    summary:
      'Oral checks with their state, the newest first: the open ones (flagged, scheduled) unless open is false or states are named; of a class or a learner. Staff see those of the classes they teach or oversee (or all, a manager); a learner sees their own scheduled talks — when and where only.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        learnerId: PERSON,
        states: arr(oneOf(ORAL_CHECK_STATES), { minItems: 1, maxItems: 4 }),
        open: bool(),
      },
      ['tenantId'],
    ),
    output: obj({ oralChecks: arr(oralCheck) }, ['oralChecks']),
    errors: ['state.not_found'],
    examples: [{ title: 'Open checks of 2B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'assign.get_oral_check',
    context: 'C7',
    summary: 'One oral check: staff see why it was asked, the talk, the notes and the judgement; the learner only when and where.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, oralCheckId: ORAL_CHECK_ID }, ['tenantId', 'oralCheckId']),
    output: oralCheck,
    errors: ['state.not_found'],
    examples: [{ title: 'The talk', audience: 'teacher', input: { tenantId: 'tn_abc123', oralCheckId: 'oc_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'assign.get_writing_history',
    context: 'C7',
    summary:
      'How a piece of work came in, in order: started, each file added and uploaded, each hand-in (the time that counted, the device’s time, offline, late, how many characters and items) and each time it was asked for again. Facts only — no score, no verdict, no AI detection. The learner, a teacher of the class or a manager.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, submissionId: SUBMISSION_ID }, ['tenantId', 'submissionId']),
    output: obj(
      {
        submissionId: SUBMISSION_ID,
        assignmentId: ASSIGNMENT_ID,
        classId: CLASS_ID,
        learnerId: PERSON,
        status: oneOf(['started', 'submitted']),
        version: int({ minimum: 1 }),
        events: arr(historyEvent),
      },
      ['submissionId', 'assignmentId', 'classId', 'learnerId', 'status', 'version', 'events'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Before the talk', audience: 'teacher', input: { tenantId: 'tn_abc123', submissionId: 'sb_abc123' } }],
    runs: 'server',
  }),
];
