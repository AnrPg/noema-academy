/**
 * A class's schedule (plan D1-SYL, docs/adr/080), on the server (noema-api): the syllabus — a Roadmap of the class with a
 * day for each step (plan.attach_roadmap, get_syllabus, schedule_steps; context C5) —, the publication schedule —
 * content that opens to the class's learners at an exact time of the tenant's time zone (plan.schedule_release,
 * get_release_schedule; C5) — and the timetable with its meetings, per class, per teacher, per room and per person, with
 * rooms reserved and holidays skipped (class.set_timetable, get_timetable, export_ics; C4). The tenant's switch
 * `schedule` (docs/adr/016) governs them all: off, they are refused with the reason switched_off and the data stays.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { RESOURCE_ID_PATTERN } from '../../school.ts';
import {
  CLASS_ID_PATTERN,
  CLOCK_PATTERN,
  MEETING_ID_PATTERN,
  ROADMAP_ID_PATTERN,
  SCHEDULE_LIMITS as L,
  SLOT_ID_PATTERN,
  STEP_ID_PATTERN,
} from '../../schedule.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ROADMAP_ID = str({ pattern: ROADMAP_ID_PATTERN });
const STEP_ID = str({ pattern: STEP_ID_PATTERN });
const RESOURCE_ID = str({ pattern: RESOURCE_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DAY = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const CLOCK = str({ pattern: CLOCK_PATTERN });
const REVISION = int({ minimum: 0 });
const STAFF = ['admin', 'teacher'] as const;
const READERS = ['admin', 'teacher', 'learner', 'guardian', 'agent'] as const;
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });

const step = obj(
  {
    stepId: STEP_ID,
    title: str(),
    position: int({ minimum: 1 }),
    on: DAY,
    opensAt: WHEN,
    open: bool(),
  },
  ['stepId', 'title', 'position', 'open'],
);
const syllabus = obj(
  {
    classId: CLASS_ID,
    roadmapId: ROADMAP_ID,
    title: str(),
    revision: REVISION,
    opensAt: WHEN,
    open: bool(),
    steps: arr(step),
    dated: int({ minimum: 0 }),
    left: int({ minimum: 0 }),
  },
  ['classId', 'roadmapId', 'title', 'revision', 'open', 'steps'],
);
const release = obj(
  {
    classId: CLASS_ID,
    roadmapId: ROADMAP_ID,
    stepId: STEP_ID,
    on: DAY,
    at: CLOCK,
    timeZone: str(),
    opensAt: WHEN,
    open: bool(),
    cleared: bool(),
  },
  ['classId', 'roadmapId'],
);
const slotIn = obj({ weekday: int({ minimum: 1, maximum: 7 }), starts: CLOCK, ends: CLOCK, teacherId: PERSON, resourceId: RESOURCE_ID }, [
  'weekday',
  'starts',
  'ends',
]);
const slot = obj(
  {
    id: str({ pattern: SLOT_ID_PATTERN }),
    weekday: int({ minimum: 1, maximum: 7 }),
    starts: CLOCK,
    ends: CLOCK,
    teacherId: PERSON,
    resourceId: RESOURCE_ID,
  },
  ['id', 'weekday', 'starts', 'ends', 'teacherId'],
);
const timetable = obj(
  {
    classId: CLASS_ID,
    timeZone: str(),
    from: DAY,
    until: DAY,
    revision: REVISION,
    slots: arr(slot),
  },
  ['classId', 'timeZone', 'revision', 'slots'],
);
const meeting = obj(
  {
    id: str({ pattern: MEETING_ID_PATTERN }),
    classId: CLASS_ID,
    classTitle: str(),
    day: DAY,
    starts: CLOCK,
    ends: CLOCK,
    from: WHEN,
    to: WHEN,
    teacherId: PERSON,
    resourceId: RESOURCE_ID,
    room: str(),
  },
  ['id', 'classId', 'day', 'starts', 'ends', 'from', 'to', 'teacherId'],
);
const VIEWS = ['me', 'class', 'teacher', 'room'] as const;
/** whose week: a class's, a teacher's, a room's (at most one; none: the caller's own) */
const viewIn = { classId: CLASS_ID, teacherId: PERSON, resourceId: RESOURCE_ID };
const errors = ['state.not_found', 'input.constraint'] as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

export const SCHEDULE_OPERATIONS: readonly OperationDescriptor[] = [
  // ── the syllabus ───────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'plan.attach_roadmap',
    context: 'C5',
    summary:
      'Make a Roadmap attached to a class (class.attach_roadmap) the class’s syllabus, with its steps in the Roadmap’s order (their ids and titles, as the Roadmap names them). Called again when the Roadmap changed, it keeps the days of the steps it still has. A teacher of the class or a manager. Refused when the revision moved on (0: the first time).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        roadmapId: ROADMAP_ID,
        revision: REVISION,
        steps: arr(obj({ id: STEP_ID, title: text(L.maxStepTitle) }, ['id', 'title']), { minItems: 1, maxItems: L.maxSteps }),
      },
      ['tenantId', 'classId', 'roadmapId', 'revision', 'steps'],
    ),
    output: syllabus,
    errors: [...changes],
    emits: ['PlanRoadmapAttached'],
    expectedRevision: true,
    examples: [
      {
        title: 'Our maths Roadmap is the plan of the year',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          roadmapId: 'cmaths01',
          revision: 0,
          steps: [
            { id: 'fractions', title: 'Fractions' },
            { id: 'decimals', title: 'Decimals' },
          ],
        },
      },
    ],
    nextActions: ['plan.schedule_steps', 'plan.schedule_release'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.get_syllabus',
    context: 'C5',
    summary:
      'A class’s syllabus: each Roadmap of it with its steps in order, the day each is taught, and when it opens to the learners (open: from that exact instant on). The class’s members and the tenant’s managers read it.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, roadmapId: ROADMAP_ID }, ['tenantId', 'classId']),
    output: obj({ classId: CLASS_ID, timeZone: str(), today: DAY, syllabi: arr(syllabus) }, ['classId', 'timeZone', 'today', 'syllabi']),
    errors: ['state.not_found'],
    examples: [{ title: 'What do we learn when?', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    nextActions: ['plan.schedule_steps'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'plan.schedule_steps',
    context: 'C5',
    summary:
      'Date the steps of a class’s syllabus: by hand (steps: each step with its day, or null to undate it), or spread over the class’s lessons from a day on (spread: so many steps a lesson, from a step on), on the days of its timetable — or, with no timetable, its school days — so holidays and days outside a term are skipped. Steps beyond the last lesson found are left undated (left). A teacher of the class or a manager. Refused when the revision moved on.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        roadmapId: ROADMAP_ID,
        revision: int({ minimum: 1 }),
        steps: arr(obj({ stepId: STEP_ID, on: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, ['stepId', 'on']), {
          minItems: 1,
          maxItems: L.maxSteps,
        }),
        spread: obj({ from: DAY, perLesson: int({ minimum: 1, maximum: L.maxPerMeeting }), startAt: STEP_ID }, ['from']),
      },
      ['tenantId', 'classId', 'roadmapId', 'revision'],
    ),
    output: syllabus,
    errors: [...changes],
    emits: ['StepsScheduled'],
    expectedRevision: true,
    examples: [
      {
        title: 'One step a lesson from Monday',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          roadmapId: 'cmaths01',
          revision: 1,
          spread: { from: '2027-01-11', perLesson: 1 },
        },
      },
      {
        title: 'Decimals after the holiday',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          roadmapId: 'cmaths01',
          revision: 2,
          steps: [{ stepId: 'decimals', on: '2027-01-18' }],
        },
      },
    ],
    nextActions: ['plan.get_syllabus', 'plan.schedule_release'],
    runs: 'server',
    mcp: true,
  }),
  // ── the publication schedule ───────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'plan.schedule_release',
    context: 'C5',
    summary:
      'Hold a Roadmap of a class’s syllabus, or one of its steps, back until a day and a time of the tenant’s time zone: it opens to the class’s learners at exactly that moment (a time the clock skips that day opens when the clock jumps over it; one it passes twice, the first time). Again for the same Roadmap and step: the new time; clear: never held back. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        roadmapId: ROADMAP_ID,
        stepId: STEP_ID,
        on: DAY,
        at: CLOCK,
        clear: bool(),
      },
      ['tenantId', 'classId', 'roadmapId'],
    ),
    output: release,
    errors: [...errors],
    emits: ['ContentReleaseScheduled'],
    idempotent: true,
    examples: [
      {
        title: 'Decimals open on Monday at eight',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', roadmapId: 'cmaths01', stepId: 'decimals', on: '2027-01-18', at: '08:00' },
      },
      {
        title: 'Open it now',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', roadmapId: 'cmaths01', stepId: 'decimals', clear: true },
      },
    ],
    nextActions: ['plan.get_release_schedule'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.get_release_schedule',
    context: 'C5',
    summary:
      'When a class’s content opens: every release of its syllabus in the order they open, with the day and time in the tenant’s time zone, the exact instant and whether it is open now; from and to (days) narrow it. The class’s members and the tenant’s managers read it.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, from: DAY, to: DAY }, ['tenantId', 'classId']),
    output: obj({ classId: CLASS_ID, timeZone: str(), today: DAY, releases: arr(release), next: WHEN }, [
      'classId',
      'timeZone',
      'today',
      'releases',
    ]),
    errors: [...errors],
    examples: [{ title: 'What opens next?', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  // ── the timetable ──────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'class.set_timetable',
    context: 'C4',
    summary:
      'Set a class’s weekly timetable from a day until a day: its slots (a weekday, a start and an end in the tenant’s time zone, the teacher — one of the class’s teachers, the caller by default — and the room). It gives a lesson for each slot on every school day of the class’s calendar (holidays and days outside a term are skipped); each lesson with a room reserves it. Lessons that already began stay; later ones of the old timetable go and give their rooms back. Refused when a teacher teaches elsewhere then (teacher_clash) or a room is taken (room_clash), naming the first clash. A teacher of the class or a manager. Refused when the revision moved on (0: the first).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        revision: REVISION,
        from: DAY,
        until: DAY,
        slots: arr(slotIn, { maxItems: L.maxSlots }),
      },
      ['tenantId', 'classId', 'revision', 'from', 'until', 'slots'],
    ),
    output: obj(
      {
        timetable,
        meetings: int({ minimum: 0 }),
        replaced: int({ minimum: 0 }),
        skippedDays: int({ minimum: 0 }),
      },
      ['timetable', 'meetings', 'replaced', 'skippedDays'],
    ),
    errors: [...changes],
    emits: ['TimetableChanged'],
    expectedRevision: true,
    examples: [
      {
        title: 'Maths on Monday and Thursday mornings in room 12',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          revision: 0,
          from: '2027-01-11',
          until: '2027-06-15',
          slots: [
            { weekday: 1, starts: '08:15', ends: '09:00', resourceId: 'rs_room012' },
            { weekday: 4, starts: '10:10', ends: '10:55', resourceId: 'rs_room012' },
          ],
        },
      },
    ],
    nextActions: ['class.get_timetable', 'plan.schedule_steps'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'class.get_timetable',
    context: 'C4',
    summary:
      'A week (or any span up to 62 days) of lessons: the caller’s own (the classes they learn or teach in and the lessons they teach) by default; a class’s (its members and the managers; with its timetable), a teacher’s (themselves and the tenant’s staff) or a room’s (any member). Each lesson with its day and times in the tenant’s time zone, the exact instants, its teacher and its room.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, from: DAY, to: DAY, ...viewIn }, ['tenantId', 'from', 'to']),
    output: obj(
      {
        view: oneOf([...VIEWS]),
        timeZone: str(),
        from: DAY,
        to: DAY,
        meetings: arr(meeting),
        timetable,
      },
      ['view', 'timeZone', 'from', 'to', 'meetings'],
    ),
    errors: [...errors],
    examples: [
      { title: 'My week', audience: 'learner', input: { tenantId: 'tn_abc123', from: '2027-01-11', to: '2027-01-17' } },
      {
        title: 'Room 12 this week',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', from: '2027-01-11', to: '2027-01-17', resourceId: 'rs_room012' },
      },
    ],
    nextActions: ['class.export_ics'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'class.export_ics',
    context: 'C4',
    summary:
      'The same lessons as class.get_timetable as an iCalendar file (RFC 5545, times in UTC) to import into a calendar app once. A calendar that stays up to date is a feed of its own (integ.get_feed_url).',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, from: DAY, to: DAY, ...viewIn }, ['tenantId', 'from', 'to']),
    output: obj({ filename: str(), contentType: oneOf(['text/calendar']), ics: str(), count: int({ minimum: 0 }) }, [
      'filename',
      'contentType',
      'ics',
      'count',
    ]),
    errors: [...errors],
    examples: [
      { title: 'My lessons into my calendar', audience: 'teacher', input: { tenantId: 'tn_abc123', from: '2027-01-11', to: '2027-02-28' } },
    ],
    runs: 'server',
    mcp: true,
  }),
];
