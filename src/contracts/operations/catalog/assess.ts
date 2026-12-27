/**
 * A school's exams (plan S1-ASM, docs/adr/087), on the server (noema-api), contexts C8 and C3: exams of a term with their
 * day, rooms and duration, a list and a calendar (assess.create, schedule, get, list, get_calendar); the item bank
 * (add_items, list_items, share_items); the blueprint and the check of its gaps (define_blueprint, check_blueprint); the
 * delivery and the variants with their comparability (configure_delivery, generate_variants, preview_variant,
 * compare_variants, get_variant_report); accommodations from the student record (apply_accommodations,
 * get_effective_accommodations; enrol.set_accommodation is in catalog/enrolment.ts); oral and practical sheets
 * (start_oral, mark_criterion, get_oral_sheet). The tenant's switch `exams` (docs/adr/016) governs them all: off, they are
 * refused with the reason switched_off and the data stays. Only people change any of it: an agent's call is refused
 * (reason person_acts), so nothing an AI made reaches a learner without a person.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { DAY_PATTERN, PERIOD_ID_PATTERN, RESOURCE_ID_PATTERN, UNIT_ID_PATTERN } from '../../school.ts';
import { ACCOMMODATION_KINDS, CONSTRUCTS, ENROL_ID } from '../../enrolment.ts';
import { MAX_CRITERIA, MAX_LEVELS, MAX_LEVEL_POINTS, MAX_LEVEL_TEXT, MAX_RUBRIC_TEXT, RUBRIC_KEY_PATTERN } from '../../feedback.ts';
import { OUTCOME_ID_PATTERN } from '../../planning.ts';
import {
  EXAM_ID_PATTERN,
  EXAM_ITEM_ID_PATTERN,
  EXAM_KINDS,
  EXAM_LIMITS as L,
  EXAM_STATUSES,
  FAMILY_PATTERN,
  ITEM_KINDS,
  ITEM_STATUSES,
  PARAM_NAME_PATTERN,
  SHEETS,
  SITTING_STATUSES,
  TAG_PATTERN,
  VARIANT_ID_PATTERN,
  VARIANT_MODES,
  VARIANT_PER,
} from '../../exams.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const EXAM_ID = str({ pattern: EXAM_ID_PATTERN });
const ITEM_ID = str({ pattern: EXAM_ITEM_ID_PATTERN });
const VARIANT_ID = str({ pattern: VARIANT_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const TERM_ID = str({ pattern: PERIOD_ID_PATTERN });
const ROOM_ID = str({ pattern: RESOURCE_ID_PATTERN });
const OUTCOME_ID = str({ pattern: OUTCOME_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const DAY = str({ pattern: DAY_PATTERN });
const CLOCK = str({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const KEY = str({ pattern: RUBRIC_KEY_PATTERN });
const LEVEL = str({ minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9_.:-]+$' });
const STAFF = ['admin', 'teacher'] as const;
const READERS = ['admin', 'teacher', 'learner', 'guardian', 'agent'] as const;
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const errors = ['state.not_found', 'input.constraint'] as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

const rubric = arr(
  obj(
    {
      id: KEY,
      title: text(MAX_RUBRIC_TEXT),
      levels: arr(
        obj(
          {
            id: KEY,
            label: text(MAX_RUBRIC_TEXT),
            points: num({ minimum: 0, maximum: MAX_LEVEL_POINTS }),
            description: str({ maxLength: MAX_LEVEL_TEXT }),
          },
          ['id', 'label', 'points'],
        ),
        { minItems: 2, maxItems: MAX_LEVELS },
      ),
    },
    ['id', 'title', 'levels'],
  ),
  { maxItems: MAX_CRITERIA },
);
const exam = obj(
  {
    id: EXAM_ID,
    tenantId: TENANT_ID,
    termId: TERM_ID,
    classId: CLASS_ID,
    unitId: UNIT_ID,
    title: str(),
    kind: oneOf([...EXAM_KINDS]),
    measures: arr(oneOf([...CONSTRUCTS])),
    minutes: int({ minimum: 1 }),
    day: DAY,
    starts: CLOCK,
    startsAt: WHEN,
    endsAt: WHEN,
    timeZone: str(),
    rooms: arr(ROOM_ID),
    status: oneOf([...EXAM_STATUSES]),
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'termId', 'title', 'kind', 'measures', 'minutes', 'rooms', 'status', 'revision'],
);
const cell = obj({ outcomeId: OUTCOME_ID, level: LEVEL, count: int({ minimum: 1, maximum: L.maxCount }) }, ['outcomeId', 'level', 'count']);
const blueprint = obj(
  {
    dimension: LEVEL,
    levels: arr(LEVEL, { minItems: 1, maxItems: 20 }),
    cells: arr(cell, { minItems: 1, maxItems: L.maxCells }),
    unitId: UNIT_ID,
  },
  ['levels', 'cells'],
);
const oralCheck = obj(
  { minutes: int({ minimum: 1, maximum: L.maxCheckMinutes }), percent: int({ minimum: 1, maximum: 100 }), criteria: rubric },
  ['minutes', 'percent'],
);
const delivery = obj(
  {
    mode: oneOf([...VARIANT_MODES]),
    per: oneOf([...VARIANT_PER]),
    seats: int({ minimum: 1, maximum: L.maxVariants }),
    tolerance: int({ minimum: 0, maximum: L.maxTolerance }),
    shuffleItems: bool(),
    shuffleOptions: bool(),
    tools: arr(text(80), { maxItems: 10 }),
    oralCheck,
    releaseAfterApproval: bool(),
  },
  [],
);
const sittingView = obj(
  {
    learnerId: PERSON,
    classId: CLASS_ID,
    variantId: VARIANT_ID,
    variantNumber: int({ minimum: 1 }),
    minutes: int({ minimum: 1 }),
    roomId: ROOM_ID,
    accommodated: bool(),
    comparable: bool(),
    pending: bool(),
    oralCheck: bool(),
    status: oneOf([...SITTING_STATUSES]),
    revision: int({ minimum: 1 }),
  },
  ['learnerId', 'minutes', 'accommodated', 'comparable', 'pending', 'oralCheck', 'status', 'revision'],
);
const params = arr(
  obj({ name: str({ pattern: PARAM_NAME_PATTERN }), min: int(), max: int(), step: int({ minimum: 1 }) }, ['name', 'min', 'max']),
  { maxItems: L.maxParams },
);
const levelsOf = arr(obj({ dimension: LEVEL, value: LEVEL }, ['dimension', 'value']), { minItems: 1, maxItems: 6 });
const content = {
  kind: oneOf([...ITEM_KINDS]),
  stem: text(L.maxStem),
  options: arr(text(L.maxOption), { maxItems: L.maxOptions }),
  key: str({ maxLength: L.maxKey }),
  points: num({ minimum: 0.5, maximum: 100 }),
  outcomes: arr(OUTCOME_ID, { minItems: 1, maxItems: L.maxOutcomesPerItem }),
  levels: levelsOf,
  difficulty: int({ minimum: 1, maximum: 5 }),
  params,
  tags: arr(str({ pattern: TAG_PATTERN }), { maxItems: L.maxTags }),
};
const bankItem = obj(
  {
    id: ITEM_ID,
    unitId: UNIT_ID,
    sharedWith: arr(UNIT_ID),
    family: str({ pattern: FAMILY_PATTERN }),
    status: oneOf([...ITEM_STATUSES]),
    version: int({ minimum: 1 }),
    ...content,
    updatedAt: WHEN,
  },
  ['id', 'sharedWith', 'status', 'version', 'kind', 'stem', 'points', 'outcomes', 'levels', 'difficulty'],
);
const gap = obj(
  {
    outcomeId: OUTCOME_ID,
    level: LEVEL,
    count: int(),
    available: int({ minimum: 0 }),
    families: int({ minimum: 0 }),
    needed: int({ minimum: 0 }),
    short: int({ minimum: 0 }),
    unfilled: int({ minimum: 0, description: 'places no variant can fill: the families it could use are needed by other cells' }),
    points: arr(obj({ points: num(), count: int({ minimum: 1 }), families: int({ minimum: 0 }) }, ['points', 'count', 'families']), {
      description: 'the cell’s share of the marks every variant carries: how many places take items of each points value',
    }),
  },
  ['outcomeId', 'level', 'count', 'available', 'families', 'needed', 'short', 'unfilled', 'points'],
);
const variantItem = obj(
  {
    position: int({ minimum: 1 }),
    itemId: ITEM_ID,
    version: int({ minimum: 1 }),
    outcomeId: OUTCOME_ID,
    level: LEVEL,
    difficulty: int({ minimum: 1, maximum: 5 }),
    points: num(),
    family: str(),
    stem: str(),
    options: arr(str()),
    key: str(),
    kind: oneOf([...ITEM_KINDS]),
    values: { type: 'object', description: 'a parametric item’s values: name → whole number' },
  },
  ['position', 'itemId', 'version', 'outcomeId', 'level', 'difficulty', 'points'],
);
const variantSummary = obj(
  {
    id: VARIANT_ID,
    number: int({ minimum: 1 }),
    generation: int({ minimum: 1 }),
    items: int({ minimum: 0 }),
    difficulty: int(),
    points: num(),
    cellsMatch: bool(),
    learners: arr(PERSON),
  },
  ['id', 'number', 'generation', 'items', 'difficulty', 'points', 'cellsMatch'],
);
const report = obj(
  {
    examId: EXAM_ID,
    generation: int({ minimum: 0 }),
    variants: arr(variantSummary),
    bankDifficulty: int(),
    spread: int({ minimum: 0 }),
    pointsSpread: num({ minimum: 0, description: 'how far apart the variants’ total points are (0: all carry the same marks)' }),
    tolerance: int({ minimum: 0 }),
    cellsMatch: bool(),
    comparable: bool(),
    distinct: int({ minimum: 0 }),
  },
  ['examId', 'generation', 'variants', 'spread', 'pointsSpread', 'tolerance', 'cellsMatch', 'comparable', 'distinct'],
);
const applied = obj(
  {
    accommodationId: str({ pattern: ENROL_ID.accommodation }),
    kind: oneOf([...ACCOMMODATION_KINDS]),
    extraTimePercent: int(),
    textScalePercent: int(),
    breakMinutesPerHour: int(),
    constructs: arr(oneOf([...CONSTRUCTS])),
    changesWhatIsMeasured: bool(),
    decision: oneOf(['applied', 'pending', 'declined']),
    decidedBy: PERSON,
    decidedAt: WHEN,
  },
  ['accommodationId', 'kind', 'constructs', 'changesWhatIsMeasured', 'decision'],
);
const effective = obj(
  {
    examId: EXAM_ID,
    examTitle: str(),
    day: DAY,
    learnerId: PERSON,
    minutes: int({ minimum: 1 }),
    roomId: ROOM_ID,
    accommodated: bool(),
    comparable: bool(),
    pending: bool(),
    accommodations: arr(applied),
    recorded: bool(),
  },
  ['examId', 'learnerId', 'minutes', 'accommodated', 'comparable', 'pending', 'accommodations'],
);
const markView = obj({ criterion: KEY, level: KEY, points: num(), note: str(), markedBy: PERSON, markedAt: WHEN }, [
  'criterion',
  'level',
  'points',
  'note',
  'markedAt',
]);
const sheetView = obj(
  {
    examId: EXAM_ID,
    sheet: oneOf([...SHEETS]),
    criteria: rubric,
    learners: arr(
      obj(
        {
          learnerId: PERSON,
          started: bool(),
          startedAt: WHEN,
          marks: arr(markView),
          points: num(),
          complete: bool(),
          comparable: bool(),
        },
        ['learnerId', 'started', 'marks', 'points', 'complete', 'comparable'],
      ),
    ),
    maxPoints: num(),
  },
  ['examId', 'sheet', 'criteria', 'learners', 'maxPoints'],
);

export const ASSESS_OPERATIONS: readonly OperationDescriptor[] = [
  // ── exams of a term ────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.create',
    context: 'C8',
    summary:
      'Set an exam of a term of the school’s calendar: written, oral or practical, for a class (or every class below a unit), what it measures (reading, writing, calculation… — an accommodation that alters one of these waits for a person’s decision), its duration and, for an oral or practical exam, its rubric (criteria × levels). A teacher of the class, a role allowing learner.assess in the unit, or a manager. It is a draft until it is scheduled.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        termId: TERM_ID,
        classId: CLASS_ID,
        unitId: UNIT_ID,
        title: text(L.maxTitle),
        kind: oneOf([...EXAM_KINDS]),
        measures: arr(oneOf([...CONSTRUCTS]), { maxItems: CONSTRUCTS.length }),
        minutes: int({ minimum: 1, maximum: L.maxMinutes }),
        rubric,
      },
      ['tenantId', 'termId', 'title', 'kind', 'minutes'],
    ),
    output: obj({ exam }, ['exam']),
    errors: [...errors],
    emits: ['AssessmentCreated'],
    idempotent: false,
    examples: [
      {
        title: 'The maths test of the spring term',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          termId: 'cp_spring27',
          classId: 'cl_abc123',
          title: 'Fractions test',
          kind: 'written',
          measures: ['calculation'],
          minutes: 45,
        },
      },
    ],
    nextActions: ['assess.schedule', 'assess.define_blueprint'],
    runs: 'server',
  }),
  command({
    name: 'assess.schedule',
    context: 'C8',
    summary:
      'Give an exam its day and start (a wall-clock time of the tenant’s zone, inside its term, on a school day) and its rooms, which are reserved for the exam with the longest extra time of its learners (no room is double-booked: room_clash names the clash). Again: the new day and rooms, the old reservations given back; cancel: the exam is called off and gives its rooms back. Refused when the revision moved on.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        revision: int({ minimum: 1 }),
        day: DAY,
        starts: CLOCK,
        rooms: arr(ROOM_ID, { maxItems: L.maxRooms }),
        cancel: bool(),
      },
      ['tenantId', 'examId', 'revision'],
    ),
    output: obj({ exam }, ['exam']),
    errors: [...changes],
    emits: ['AssessmentScheduled'],
    expectedRevision: true,
    examples: [
      {
        title: 'Thursday at nine in room 12',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', examId: 'ex_abc123', revision: 1, day: '2027-03-18', starts: '09:00', rooms: ['rs_room012'] },
      },
    ],
    nextActions: ['assess.get_calendar', 'assess.apply_accommodations'],
    runs: 'server',
  }),
  query({
    name: 'assess.get',
    context: 'C8',
    summary:
      'An exam: its header (every member of the tenant reads when and where); for its staff also its blueprint, delivery, rubric, the variants’ comparability and each learner’s sitting (variant, minutes, room, whether accommodated and comparable). A learner gets their own sitting.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID }, ['tenantId', 'examId']),
    output: obj(
      {
        exam,
        staff: bool(),
        blueprint,
        delivery,
        rubric,
        planRevision: int({ minimum: 1 }),
        generation: int({ minimum: 0 }),
        sittings: arr(sittingView),
      },
      ['exam', 'staff', 'sittings'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'The fractions test', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'assess.list',
    context: 'C8',
    summary:
      'The exams of a list view: of a term, a class or a unit (and every unit below it), of a kind, scheduled in a span of days; by start, the unscheduled last. Every member reads the headers; a learner sees their classes’ exams.',
    audiences: [...READERS],
    input: obj(
      { tenantId: TENANT_ID, termId: TERM_ID, classId: CLASS_ID, unitId: UNIT_ID, kind: oneOf([...EXAM_KINDS]), from: DAY, to: DAY },
      ['tenantId'],
    ),
    output: obj({ timeZone: str(), exams: arr(exam) }, ['timeZone', 'exams']),
    errors: [...errors],
    examples: [{ title: 'The exams of the spring term', audience: 'admin', input: { tenantId: 'tn_abc123', termId: 'cp_spring27' } }],
    nextActions: ['assess.get_calendar'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'assess.get_calendar',
    context: 'C8',
    summary:
      'The exams of a calendar view: day by day (up to 400 days) in the tenant’s zone, each with its start, end, rooms and kind; the caller’s own (the classes they learn or teach in) by default, or a class’s, a unit’s (and below), a room’s.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, from: DAY, to: DAY, classId: CLASS_ID, unitId: UNIT_ID, roomId: ROOM_ID }, [
      'tenantId',
      'from',
      'to',
    ]),
    output: obj(
      {
        timeZone: str(),
        from: DAY,
        to: DAY,
        days: arr(obj({ day: DAY, exams: arr(exam) }, ['day', 'exams'])),
      },
      ['timeZone', 'from', 'to', 'days'],
    ),
    errors: [...errors],
    examples: [
      { title: 'My exams this term', audience: 'learner', input: { tenantId: 'tn_abc123', from: '2027-01-11', to: '2027-06-15' } },
    ],
    runs: 'server',
    mcp: true,
  }),
  // ── the item bank ──────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.add_items',
    context: 'C8',
    summary:
      'Add items to the bank of a unit (or the whole school), or a new version of items already there (itemId: the item at its current version). Each is tagged with the tenant’s learning outcomes and its level along the taxonomy (cognitive-process → apply), a difficulty from 1 to 5, an isomorph family, and for a parametric item its parameters ({{name}} in its stem). Staff of the tenant; people only, never an agent. A variant keeps the version it used.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        items: arr(
          obj({ itemId: ITEM_ID, version: int({ minimum: 1 }), family: str({ pattern: FAMILY_PATTERN }), retire: bool(), ...content }, []),
          {
            minItems: 1,
            maxItems: L.maxItemsPerCall,
          },
        ),
      },
      ['tenantId', 'items'],
    ),
    output: obj({ items: arr(bankItem) }, ['items']),
    errors: [...changes],
    emits: ['ItemsAdded'],
    idempotent: false,
    bulkBody: true,
    examples: [
      {
        title: 'Two items on adding fractions',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          unitId: 'ou_maths01',
          items: [
            {
              kind: 'short',
              stem: 'Work out {{a}}/7 + 2/7.',
              key: '({{a}}+2)/7',
              points: 2,
              outcomes: ['lo_frac0001'],
              levels: [{ dimension: 'cognitive-process', value: 'apply' }],
              difficulty: 2,
              family: 'frac-add-same',
              params: [{ name: 'a', min: 1, max: 4, step: 1 }],
            },
            {
              kind: 'open',
              stem: 'Explain why 1/2 + 1/3 is not 2/5.',
              key: 'Common denominator; adding parts of different wholes.',
              points: 4,
              outcomes: ['lo_frac0001'],
              levels: [{ dimension: 'cognitive-process', value: 'understand' }],
              difficulty: 3,
            },
          ],
        },
      },
    ],
    nextActions: ['assess.check_blueprint', 'assess.share_items'],
    runs: 'server',
  }),
  query({
    name: 'assess.list_items',
    context: 'C8',
    summary:
      'The bank as seen from a class or a unit: the items its unit and every unit above it keep, and those shared with any of them, with their current version; filtered by outcome, level, family or tag. Staff only (learners never read an item).',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        unitId: UNIT_ID,
        outcomeId: OUTCOME_ID,
        level: LEVEL,
        family: str({ pattern: FAMILY_PATTERN }),
        tag: str({ pattern: TAG_PATTERN }),
        retired: bool(),
      },
      ['tenantId'],
    ),
    output: obj({ items: arr(bankItem) }, ['items']),
    errors: [...errors],
    examples: [
      {
        title: 'What we have on fractions',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', outcomeId: 'lo_frac0001' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'assess.share_items',
    context: 'C8',
    summary:
      'Share items of the bank with other units (each reaches every class below it), or stop sharing them. Whoever made the item, a role allowing learner.assess in its unit, or a manager; the units shared with are the caller’s to assess in.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        itemIds: arr(ITEM_ID, { minItems: 1, maxItems: L.maxItemsPerCall }),
        add: arr(UNIT_ID, { maxItems: L.maxShares }),
        remove: arr(UNIT_ID, { maxItems: L.maxShares }),
      },
      ['tenantId', 'itemIds'],
    ),
    output: obj({ items: arr(bankItem) }, ['items']),
    errors: [...changes],
    emits: ['ItemsShared'],
    examples: [
      {
        title: 'Our fractions items for the other year group',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', itemIds: ['xi_abc123'], add: ['ou_year02'] },
      },
    ],
    runs: 'server',
  }),
  // ── the blueprint ──────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.define_blueprint',
    context: 'C8',
    summary:
      'Define an exam’s blueprint: a grid of the tenant’s learning outcomes × levels of a taxonomy dimension (cognitive-process unless named), each cell with the number of items it needs. Every variant fills every cell. The exam’s staff; a change drops the variants drawn so far (generate them again); refused once the exam has begun or when the revision moved on.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, revision: int({ minimum: 1 }), blueprint }, [
      'tenantId',
      'examId',
      'revision',
      'blueprint',
    ]),
    output: obj({ examId: EXAM_ID, blueprint, revision: int({ minimum: 1 }) }, ['examId', 'blueprint', 'revision']),
    errors: [...changes],
    emits: ['BlueprintDefined'],
    expectedRevision: true,
    examples: [
      {
        title: 'Two items applying fractions, one explaining them',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          examId: 'ex_abc123',
          revision: 1,
          blueprint: {
            levels: ['understand', 'apply'],
            cells: [
              { outcomeId: 'lo_frac0001', level: 'apply', count: 2 },
              { outcomeId: 'lo_frac0001', level: 'understand', count: 1 },
            ],
          },
        },
      },
    ],
    nextActions: ['assess.check_blueprint'],
    runs: 'server',
  }),
  query({
    name: 'assess.check_blueprint',
    context: 'C8',
    summary:
      'The grid view of an exam’s blueprint against the bank it draws on: for each cell the items needed, those available and their isomorph families, and how many short; `variants` (default: one per learner or seat) asks for enough families that variants differ. The exam’s staff. Every variant is drawn to one marks plan: each cell’s share of it (`points`: how many places take items of each points value) and the `total` every variant carries.',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, variants: int({ minimum: 1, maximum: L.maxVariants }) }, ['tenantId', 'examId']),
    output: obj(
      {
        examId: EXAM_ID,
        levels: arr(LEVEL),
        outcomes: arr(obj({ id: OUTCOME_ID, code: str(), text: str() }, ['id'])),
        cells: arr(gap),
        complete: bool(),
        distinct: bool(),
        total: num({ minimum: 0, description: 'the marks every variant carries (absent while the bank cannot fill the blueprint)' }),
        variants: int({ minimum: 1 }),
      },
      ['examId', 'levels', 'outcomes', 'cells', 'complete', 'distinct', 'variants'],
    ),
    errors: [...errors],
    examples: [{ title: 'Is the bank big enough?', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } }],
    nextActions: ['assess.add_items', 'assess.generate_variants'],
    runs: 'server',
    mcp: true,
  }),
  // ── delivery and variants ──────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.configure_delivery',
    context: 'C8',
    summary:
      'How an exam is delivered: variants by selection from the bank or with parametric items’ own values, one per learner or per seat, the tolerance of their difficulties (hundredths of a step), shuffling of items and options, the tools allowed, and the short oral check that stands in for proctoring (its minutes, how many learners in a hundred, its rubric). Results are released only after a person approves them. The exam’s staff; a change drops the variants drawn so far (generate them again); refused once the exam has begun or when the revision moved on.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, revision: int({ minimum: 1 }), delivery }, [
      'tenantId',
      'examId',
      'revision',
      'delivery',
    ]),
    output: obj({ examId: EXAM_ID, delivery, revision: int({ minimum: 1 }) }, ['examId', 'delivery', 'revision']),
    errors: [...changes],
    emits: ['DeliveryConfigured'],
    expectedRevision: true,
    examples: [
      {
        title: 'One variant each, a five-minute oral check for a fifth of the class',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          examId: 'ex_abc123',
          revision: 2,
          delivery: {
            mode: 'parametric',
            per: 'learner',
            tolerance: 50,
            oralCheck: {
              minutes: 5,
              percent: 20,
              criteria: [
                {
                  id: 'explains',
                  title: 'Explains their own answer',
                  levels: [
                    { id: 'no', label: 'Not yet', points: 0 },
                    { id: 'yes', label: 'Yes', points: 2 },
                  ],
                },
              ],
            },
          },
        },
      },
    ],
    nextActions: ['assess.generate_variants'],
    runs: 'server',
  }),
  command({
    name: 'assess.generate_variants',
    context: 'C8',
    summary:
      'Draw the exam’s variants from its blueprint and the bank: one per learner (or seat), each from the exam’s seed and the learner, so the same seed always gives the same variant; every variant fills every cell with items of different families, and the draw keeps each variant’s mean difficulty nearest the bank’s. Refused (not_comparable) when the variants would differ by more than the tolerance; bank_short names the cells the bank cannot fill. Each learner gets a sitting; the oral check’s learners are chosen by the seed. The exam’s staff; before the exam starts. Each draw is a matching of cells to families, so the variants are drawn whenever the bank can fill the blueprint; every variant also carries the same total points, or the generation is refused (points_unequal). Every variant is drawn to one marks plan (the check’s `points` per cell), so the totals are equal whenever the bank can fill the blueprint.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, revision: int({ minimum: 1 }) }, ['tenantId', 'examId', 'revision']),
    output: obj({ report, sittings: int({ minimum: 0 }), oralChecks: int({ minimum: 0 }) }, ['report', 'sittings', 'oralChecks']),
    errors: [...changes],
    emits: ['VariantsGenerated'],
    expectedRevision: true,
    timeoutMs: 30_000,
    costClass: 'medium',
    examples: [
      { title: 'A variant for each learner', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123', revision: 3 } },
    ],
    nextActions: ['assess.get_variant_report', 'assess.compare_variants'],
    runs: 'server',
  }),
  query({
    name: 'assess.preview_variant',
    context: 'C8',
    summary:
      'One variant as it is printed: its items in order with their stems (a parametric item’s values filled in), options in the variant’s order, the answer key, points, outcome, level and difficulty. The exam’s staff only. While a blind marking of the exam is open, its markers read no link between a learner and a variant: no paper by learner (blind_marking), no learners of a variant.',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, variantId: VARIANT_ID, learnerId: PERSON }, ['tenantId', 'examId']),
    output: obj({ examId: EXAM_ID, variant: variantSummary, items: arr(variantItem) }, ['examId', 'variant', 'items']),
    errors: [...errors],
    examples: [
      { title: 'Maria’s paper', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123', learnerId: 'p_maria' } },
    ],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'assess.compare_variants',
    context: 'C8',
    summary:
      'Two variants side by side, cell by cell of the blueprint: the items each puts in a cell, their difficulties and points, and the difference of their mean difficulties against the tolerance. The exam’s staff only.',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, a: VARIANT_ID, b: VARIANT_ID }, ['tenantId', 'examId', 'a', 'b']),
    output: obj(
      {
        examId: EXAM_ID,
        a: variantSummary,
        b: variantSummary,
        cells: arr(
          obj({ outcomeId: OUTCOME_ID, level: LEVEL, a: arr(variantItem), b: arr(variantItem), same: int({ minimum: 0 }) }, [
            'outcomeId',
            'level',
            'a',
            'b',
            'same',
          ]),
        ),
        difference: int({ minimum: 0 }),
        tolerance: int({ minimum: 0 }),
        comparable: bool(),
      },
      ['examId', 'a', 'b', 'cells', 'difference', 'tolerance', 'comparable'],
    ),
    errors: [...errors],
    examples: [
      {
        title: 'Variant 1 against variant 2',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', examId: 'ex_abc123', a: 'xv_abc123', b: 'xv_abc124' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'assess.get_variant_report',
    context: 'C8',
    summary:
      'The comparability report of an exam’s variants: each variant’s items, mean difficulty and points and whether it fills every cell; how far apart they are (spread) against the tolerance, and how many differ. The exam’s staff only.',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID }, ['tenantId', 'examId']),
    output: report,
    errors: [...errors],
    examples: [{ title: 'Are the variants fair?', audience: 'admin', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  // ── accommodations ─────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.apply_accommodations',
    context: 'C8',
    summary:
      'Apply the learners’ accommodations to an exam, read from their student records (S1-ENR) as they hold on its day: extra time and rest breaks lengthen their minutes, a separate room is theirs (roomId, reserved), a reader, a scribe, larger text… An accommodation that changes nothing the exam measures is applied at once; one that does (a reader in a reading test) waits for a person: decisions apply it — and the result is flagged not comparable — or decline it. The exam’s staff, who may read the learners’ accommodations (a teacher of their class, support staff, a manager).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        learnerIds: arr(PERSON, { maxItems: L.maxVariants }),
        decisions: arr(
          obj(
            {
              learnerId: PERSON,
              accommodationId: str({ pattern: ENROL_ID.accommodation }),
              decision: oneOf(['apply', 'decline']),
              roomId: ROOM_ID,
            },
            ['learnerId', 'accommodationId', 'decision'],
          ),
          { maxItems: L.maxVariants },
        ),
      },
      ['tenantId', 'examId'],
    ),
    output: obj({ examId: EXAM_ID, sittings: arr(effective) }, ['examId', 'sittings']),
    errors: [...changes, 'dependency.unavailable'],
    emits: ['AccommodationApplied'],
    examples: [
      { title: 'Apply what the records say', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } },
      {
        title: 'Maria’s reader in the reading test: yes, flagged',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          examId: 'ex_abc123',
          decisions: [{ learnerId: 'p_maria', accommodationId: 'ac_abc123', decision: 'apply' }],
        },
      },
    ],
    nextActions: ['assess.get_effective_accommodations'],
    runs: 'server',
  }),
  query({
    name: 'assess.get_effective_accommodations',
    context: 'C8',
    summary:
      'The accommodations in effect, per exam (examId: every learner’s sitting) or per learner (learnerId: each of their exams of a span): the minutes, the room, each accommodation with what it changes of what is measured and its decision, and whether the result is comparable. The exam’s staff who may read accommodations; a learner and their guardians their own.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerId: PERSON, from: DAY, to: DAY }, ['tenantId']),
    output: obj({ view: oneOf(['exam', 'learner']), sittings: arr(effective) }, ['view', 'sittings']),
    errors: [...errors, 'dependency.unavailable'],
    examples: [
      { title: 'Who has what in Thursday’s test', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } },
      {
        title: 'Maria’s exams this term',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', learnerId: 'p_maria', from: '2027-01-11', to: '2027-06-15' },
      },
    ],
    runs: 'server',
  }),
  // ── oral and practical sheets ──────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.start_oral',
    context: 'C8',
    summary:
      'Start a learner’s oral or practical exam (sheet exam), or the short oral check of a written one (sheet check): the sheet opens with the rubric, and the learner’s sitting is under way. The exam’s staff.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerId: PERSON, sheet: oneOf([...SHEETS]) }, ['tenantId', 'examId', 'learnerId']),
    output: sheetView,
    errors: [...errors],
    emits: ['OralStarted'],
    examples: [
      { title: 'Maria’s oral now', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123', learnerId: 'p_maria' } },
    ],
    nextActions: ['assess.mark_criterion'],
    runs: 'server',
  }),
  command({
    name: 'assess.mark_criterion',
    context: 'C8',
    summary:
      'Record levels of the rubric for a learner, criterion by criterion, with a note: each with the time it was given on the device (markedAt), so marks taken without a network are sent later and the latest of each criterion wins (an older one is reported as superseded). The exam’s staff.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        learnerId: PERSON,
        sheet: oneOf([...SHEETS]),
        marks: arr(obj({ criterion: KEY, level: KEY, note: str({ maxLength: L.maxNote }), markedAt: WHEN }, ['criterion', 'level']), {
          minItems: 1,
          maxItems: L.maxMarksPerCall,
        }),
      },
      ['tenantId', 'examId', 'learnerId', 'marks'],
    ),
    output: obj({ sheet: sheetView, kept: int({ minimum: 0 }), superseded: arr(KEY) }, ['sheet', 'kept', 'superseded']),
    errors: [...errors],
    emits: ['CriterionMarked'],
    examples: [
      {
        title: 'Fluent, with a note',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          examId: 'ex_abc123',
          learnerId: 'p_maria',
          marks: [{ criterion: 'fluency', level: 'good', note: 'Hesitated on the past tense', markedAt: '2027-03-18T09:12:00Z' }],
        },
      },
    ],
    nextActions: ['assess.get_oral_sheet'],
    runs: 'server',
  }),
  query({
    name: 'assess.get_oral_sheet',
    context: 'C8',
    summary:
      'The rubric table of an oral or practical exam (or the oral check): criteria × levels, and for each learner (or one) the level and note given per criterion, their points and whether every criterion is marked. The exam’s staff; a learner and their guardians their own.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerId: PERSON, sheet: oneOf([...SHEETS]) }, ['tenantId', 'examId']),
    output: sheetView,
    errors: [...errors],
    examples: [{ title: 'The oral’s sheet', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
];
