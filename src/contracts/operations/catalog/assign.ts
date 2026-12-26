/**
 * Assignments, part 1 (plan A1-ASG, docs/adr/035), context C7, on the server (noema-api). Making, publishing and
 * adjusting an assignment are a teacher's own acts, so they are not served to agents over MCP; reading what is due is.
 * Claude may only draft one from a lesson (assign.draft_from_lesson, docs/adr/041), which a person of the class publishes.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import {
  ASSIGNMENT_ID_PATTERN,
  ITEM_ID_PATTERN,
  LATE_POLICY_KINDS,
  MAX_ASSIGNMENT_TITLE,
  MAX_ESTIMATE_MINUTES,
  MAX_EXTRA_DAYS,
  MAX_INSTRUCTIONS,
  MAX_ITEMS,
  MAX_POINTS,
  MAX_RECIPIENTS,
  PACK_ID_PATTERN,
  WORK_KINDS,
} from '../../assignments.ts';
import { LOAD_MEASURES } from '../../workload.ts';
import {
  CLIENT_KEY_PATTERN,
  MAX_PART_BYTES,
  MAX_PART_NAME,
  MAX_PARTS,
  MAX_REASON,
  MAX_VERSIONS,
  MAX_TEXT,
  SUBMIT_BODY_BYTES,
  PART_ID_PATTERN,
  PART_KINDS,
  SUBMISSION_ID_PATTERN,
} from '../../submissions.ts';
import { MAX_PEER_COMMENT, MAX_REVIEWS_EACH, PEER_REVIEW_ID_PATTERN } from '../../peer.ts';
import { GROUP_ID_PATTERN, MAX_GROUP_NAME, MAX_GROUP_SIZE, MAX_GROUPS } from '../../groups.ts';
import {
  ANCHOR_KINDS,
  COMMENT_ID_PATTERN,
  GRADE_ID_PATTERN,
  MAX_COMMENT,
  MAX_CRITERIA,
  MAX_GRADE_COMMENT,
  MAX_LEVEL_POINTS,
  MAX_LEVEL_TEXT,
  MAX_LEVELS,
  MAX_RUBRIC_TEXT,
  MIN_LEVELS,
  RUBRIC_KEY_PATTERN,
} from '../../feedback.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ASSIGNMENT_ID = str({ pattern: ASSIGNMENT_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const ITEMS = arr(str({ pattern: ITEM_ID_PATTERN }), { minItems: 1, maxItems: MAX_ITEMS });
const PCT = int({ minimum: 1, maximum: 100 });

const latePolicy = obj({ kind: oneOf(LATE_POLICY_KINDS), perDay: PCT, max: PCT }, ['kind']);
const source = obj(
  {
    kind: oneOf(['pack', 'bank']),
    packId: str({ pattern: PACK_ID_PATTERN }),
    chapter: { type: ['integer', 'null'], minimum: 1 },
    section: { type: ['string', 'null'] },
    items: arr(str()),
  },
  ['kind', 'items'],
);
const PHASE = oneOf(['draft', 'open', 'late', 'closed']);
/** a teacher's view, or a learner's (their own due time and items, the phase; never who else it went to) */
const ASSIGNMENT_PROPS = {
  id: ASSIGNMENT_ID,
  tenantId: TENANT_ID,
  classId: CLASS_ID,
  title: str({ minLength: 1, maxLength: MAX_ASSIGNMENT_TITLE }),
  instructions: str({ maxLength: MAX_INSTRUCTIONS }),
  source,
  learners: arr(PERSON),
  dueAt: WHEN,
  classDueAt: WHEN,
  latePolicy,
  points: int({ minimum: 1, maximum: MAX_POINTS }),
  /** the teacher's estimate in minutes, and homework or a test (the homework load, S1-ASG) */
  estimatedMinutes: int({ minimum: 1, maximum: MAX_ESTIMATE_MINUTES }),
  workKind: oneOf(WORK_KINDS),
  status: oneOf(['draft', 'published']),
  phase: PHASE,
  adjusted: bool(),
  /** the learner is excused from it: not required of them */
  excused: bool(),
  createdBy: str(),
  createdAt: WHEN,
  publishedAt: WHEN,
  /** drafted by an agent (docs/adr/041): the call it came from, and who approved it by publishing it */
  aiDraft: obj({ ref: str(), approvedBy: str(), approvedAt: WHEN }, ['ref']),
};
const ASSIGNMENT_REQUIRED = [
  'id',
  'tenantId',
  'classId',
  'title',
  'instructions',
  'source',
  'dueAt',
  'latePolicy',
  'status',
  'createdBy',
  'createdAt',
];
const assignment = obj(ASSIGNMENT_PROPS, ASSIGNMENT_REQUIRED);
const common = {
  tenantId: TENANT_ID,
  classId: CLASS_ID,
  title: str({ minLength: 1, maxLength: MAX_ASSIGNMENT_TITLE }),
  instructions: str({ maxLength: MAX_INSTRUCTIONS }),
  learners: arr(PERSON, { minItems: 1, maxItems: MAX_RECIPIENTS }),
  dueAt: WHEN,
  latePolicy,
  points: int({ minimum: 1, maximum: MAX_POINTS }),
  estimatedMinutes: int({ minimum: 1, maximum: MAX_ESTIMATE_MINUTES }),
  workKind: oneOf(WORK_KINDS),
};
const ref = obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID }, ['tenantId', 'assignmentId']);
const forLearner = obj({ learnerId: PERSON, ...ASSIGNMENT_PROPS }, ['learnerId', ...ASSIGNMENT_REQUIRED]);

const SUBMISSION_ID = str({ pattern: SUBMISSION_ID_PATTERN });
const PART_ID = str({ pattern: PART_ID_PATTERN });
const part = obj(
  {
    id: PART_ID,
    kind: oneOf(PART_KINDS),
    name: str({ minLength: 1, maxLength: MAX_PART_NAME }),
    mime: str(),
    size: int({ minimum: 1, maximum: MAX_PART_BYTES }),
    status: oneOf(['pending', 'uploaded']),
    createdAt: WHEN,
    uploadedAt: WHEN,
    url: str(),
  },
  ['id', 'kind', 'name', 'mime', 'size', 'status', 'createdAt'],
);
const result = obj({ item: str({ pattern: ITEM_ID_PATTERN }), correct: bool() }, ['item', 'correct']);
const SUBMISSION_PROPS = {
  id: SUBMISSION_ID,
  tenantId: TENANT_ID,
  classId: CLASS_ID,
  assignmentId: ASSIGNMENT_ID,
  learnerId: PERSON,
  status: oneOf(['started', 'submitted']),
  startedAt: WHEN,
  text: str({ maxLength: MAX_TEXT }),
  results: arr(result),
  parts: arr(part),
  receivedAt: WHEN,
  deviceAt: WHEN,
  submittedAt: WHEN,
  timeSource: oneOf(['device', 'server']),
  offline: bool(),
  late: bool(),
  penalty: int({ minimum: 0, maximum: 100 }),
  version: int({ minimum: 1, maximum: MAX_VERSIONS }),
  dueAt: WHEN,
  groupId: str({ pattern: GROUP_ID_PATTERN }),
  members: arr(PERSON, { minItems: 1, maxItems: MAX_GROUP_SIZE }),
};
const VERSION = int({ minimum: 1, maximum: MAX_VERSIONS });
/** a version handed in before the work was asked for again */
const earlierVersion = obj(
  {
    version: VERSION,
    text: str({ maxLength: MAX_TEXT }),
    results: arr(result),
    parts: arr(part),
    receivedAt: WHEN,
    submittedAt: WHEN,
    timeSource: oneOf(['device', 'server']),
    offline: bool(),
    late: bool(),
    penalty: int({ minimum: 0, maximum: 100 }),
    reopenedAt: WHEN,
    reason: str({ maxLength: MAX_REASON }),
  },
  ['version', 'text', 'results', 'parts', 'offline', 'late', 'penalty', 'reopenedAt', 'reason'],
);
const SUBMISSION_REQUIRED = [
  'id',
  'tenantId',
  'classId',
  'assignmentId',
  'learnerId',
  'status',
  'startedAt',
  'text',
  'results',
  'parts',
  'offline',
  'late',
  'penalty',
  'version',
];
const submission = obj({ ...SUBMISSION_PROPS, versions: arr(earlierVersion) }, [...SUBMISSION_REQUIRED, 'versions']);
const submissionOnce = obj({ ...SUBMISSION_PROPS, already: bool() }, [...SUBMISSION_REQUIRED, 'already']);

const KEY = str({ pattern: RUBRIC_KEY_PATTERN });
const POINTS = { type: 'number', minimum: 0, maximum: MAX_LEVEL_POINTS } as const;
const level = obj(
  {
    id: KEY,
    label: str({ minLength: 1, maxLength: MAX_RUBRIC_TEXT }),
    points: POINTS,
    description: str({ maxLength: MAX_LEVEL_TEXT }),
  },
  ['id', 'label', 'points'],
);
const criterion = obj(
  {
    id: KEY,
    title: str({ minLength: 1, maxLength: MAX_RUBRIC_TEXT }),
    levels: arr(level, { minItems: MIN_LEVELS, maxItems: MAX_LEVELS }),
  },
  ['id', 'title', 'levels'],
);
const CRITERIA = arr(criterion, { minItems: 1, maxItems: MAX_CRITERIA });
const rubric = obj(
  { assignmentId: ASSIGNMENT_ID, criteria: CRITERIA, maxPoints: { type: 'number', minimum: 0 }, setBy: str(), setAt: WHEN },
  ['assignmentId', 'criteria', 'maxPoints', 'setBy', 'setAt'],
);
const choiceIn = obj({ criterion: KEY, level: KEY, comment: str({ maxLength: MAX_LEVEL_TEXT }) }, ['criterion', 'level']);
const GRADE_PROPS = {
  id: str({ pattern: GRADE_ID_PATTERN }),
  submissionId: SUBMISSION_ID,
  learnerId: PERSON,
  choices: arr(
    obj({ criterion: KEY, level: KEY, title: str(), label: str(), points: { type: 'number' }, comment: str() }, ['criterion', 'level']),
  ),
  comment: str({ maxLength: MAX_GRADE_COMMENT }),
  points: { type: 'number', minimum: 0 },
  maxPoints: { type: 'number', minimum: 0 },
  penalty: int({ minimum: 0, maximum: 100 }),
  final: { type: 'number', minimum: 0 },
  scaled: { type: 'number', minimum: 0 },
  outOf: int({ minimum: 1, maximum: MAX_POINTS }),
  gradedBy: str(),
  gradedAt: WHEN,
  version: VERSION,
};
const GRADE_REQUIRED = [
  'id',
  'submissionId',
  'learnerId',
  'choices',
  'comment',
  'points',
  'maxPoints',
  'penalty',
  'final',
  'gradedBy',
  'gradedAt',
  'version',
];
const grade = obj(GRADE_PROPS, GRADE_REQUIRED);
const FRACTION = { type: 'number', minimum: 0, maximum: 1 } as const;
const anchor = obj(
  {
    kind: oneOf(ANCHOR_KINDS),
    start: int({ minimum: 0 }),
    end: int({ minimum: 1 }),
    partId: PART_ID,
    page: { type: ['integer', 'null'], minimum: 1 },
    x: FRACTION,
    y: FRACTION,
    w: FRACTION,
    h: FRACTION,
    startMs: int({ minimum: 0 }),
    endMs: { type: ['integer', 'null'], minimum: 1 },
  },
  ['kind'],
);
const comment = obj(
  { id: str({ pattern: COMMENT_ID_PATTERN }), submissionId: SUBMISSION_ID, anchor, body: str(), by: str(), at: WHEN, version: VERSION },
  ['id', 'submissionId', 'anchor', 'body', 'by', 'at', 'version'],
);

const PEER_REVIEW_ID = str({ pattern: PEER_REVIEW_ID_PATTERN });
const PEER_REVIEW_PROPS = {
  id: PEER_REVIEW_ID,
  submissionId: SUBMISSION_ID,
  status: oneOf(['assigned', 'submitted']),
  anonymous: bool(),
  reviewerId: PERSON,
  choices: arr(
    obj({ criterion: KEY, level: KEY, title: str(), label: str(), points: { type: 'number' }, comment: str() }, ['criterion', 'level']),
  ),
  comment: str({ maxLength: MAX_PEER_COMMENT }),
  submittedAt: WHEN,
};
const PEER_REVIEW_REQUIRED = ['id', 'submissionId', 'status', 'anonymous', 'choices', 'comment'];
const peerReview = obj(PEER_REVIEW_PROPS, PEER_REVIEW_REQUIRED);

export const ASSIGN_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'assign.create_from_pack',
    context: 'C7',
    summary:
      'A draft assignment for a class from a study pack: the whole pack, a chapter, a section of it or chosen exercises; to the whole class or some of its learners, due at a time, with a late policy (accept by default). A teacher of the class or a manager; publish it with assign.publish.',
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        ...common,
        packId: str({ pattern: PACK_ID_PATTERN }),
        chapter: int({ minimum: 1, maximum: 999 }),
        section: str({ pattern: '^[A-Za-z0-9_.-]{1,80}$' }),
        exercises: ITEMS,
      },
      ['tenantId', 'classId', 'title', 'dueAt', 'packId'],
    ),
    output: assignment,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentCreated'],
    nextActions: ['assign.preview', 'assign.publish'],
    examples: [
      {
        title: 'Chapter 3 for Friday',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          title: 'Newton’s laws: practice',
          packId: 'phys-mechanics',
          chapter: 3,
          dueAt: '2027-01-15T18:00:00Z',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.create_from_bank',
    context: 'C7',
    summary:
      'A draft assignment for a class from items of a bank, to the whole class or some of its learners, due at a time. A teacher of the class or a manager; publish it with assign.publish.',
    audiences: ['admin', 'teacher'],
    input: obj({ ...common, items: ITEMS }, ['tenantId', 'classId', 'title', 'dueAt', 'items']),
    output: assignment,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentCreated'],
    nextActions: ['assign.preview', 'assign.publish'],
    examples: [
      {
        title: 'Five questions for two learners',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          title: 'Catch-up set',
          items: ['bank:q1', 'bank:q2', 'bank:q3', 'bank:q4', 'bank:q5'],
          learners: ['u_ana', 'u_ben'],
          dueAt: '2027-01-20T18:00:00Z',
          latePolicy: { kind: 'penalty', perDay: 10, max: 50 },
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.draft_from_lesson',
    context: 'C7',
    summary:
      'Claude drafts an assignment for a class from a lesson of a study pack (its chapter, a section of it, chosen exercises) with instructions it wrote. It stays a draft and waits in the oversight queue: only a teacher of the class or a manager publishes it (assign.publish), which approves it; Claude cannot. Run as a teacher of the class or a manager.',
    audiences: ['agent', 'teacher', 'admin'],
    input: obj(
      {
        ...common,
        packId: str({ pattern: PACK_ID_PATTERN }),
        chapter: int({ minimum: 1, maximum: 999 }),
        section: str({ pattern: '^[A-Za-z0-9_.-]{1,80}$' }),
        exercises: ITEMS,
      },
      ['tenantId', 'classId', 'title', 'dueAt', 'packId', 'chapter'],
    ),
    output: assignment,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentDrafted'],
    // not a high-risk use (it neither evaluates nor steers a learner); a person approves it before learners see it
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    nextActions: ['assign.preview', 'assign.publish'],
    examples: [
      {
        title: 'Homework from today’s lesson',
        audience: 'agent',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          title: 'Practice: Newton’s second law',
          instructions: 'Work through the five exercises; show each step.',
          packId: 'phys-mechanics',
          chapter: 3,
          exercises: ['e3.1', 'e3.4', 'e3.7', 'e3.9', 'e3.12'],
          dueAt: '2027-01-15T18:00:00Z',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.publish',
    context: 'C7',
    summary:
      'Publish a draft: the learners it goes to see it and are told (in the app, and by e-mail or push as they chose). Publishing again changes nothing. A teacher of the class or a manager; a draft Claude made is published only by a person, which approves it. Work that takes a learner over a homework load limit (assign.check_workload) is published only with acknowledgeOverLimit: true, and that is recorded (input.constraint, rule over_load_limit, otherwise).',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, acknowledgeOverLimit: bool() }, ['tenantId', 'assignmentId']),
    output: obj(
      {
        ...ASSIGNMENT_PROPS,
        already: bool(),
        recipients: int({ minimum: 0 }),
        /** published over a load limit, acknowledged: how many learners, which days and measures */
        overLimit: obj(
          {
            learners: int({ minimum: 1 }),
            days: arr(str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
            measures: arr(oneOf(LOAD_MEASURES)),
          },
          ['learners', 'days', 'measures'],
        ),
      },
      [...ASSIGNMENT_REQUIRED, 'already'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentPublished', 'AssignmentPublishedOverLimit'],
    idempotent: true,
    nextActions: ['assign.list_assignees'],
    examples: [{ title: 'Send it', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'assign.set_late_policy',
    context: 'C7',
    summary:
      'What a submission after the due time gets: accept (taken as is), penalty (the grade loses perDay percent for each day or part of one, at most max percent) or closed (refused). A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, policy: latePolicy }, ['tenantId', 'assignmentId', 'policy']),
    output: assignment,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LatePolicySet'],
    idempotent: true,
    examples: [
      {
        title: '10% a day, at most 30%',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', policy: { kind: 'penalty', perDay: 10, max: 30 } },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.set_variant_for',
    context: 'C7',
    summary: `A learner’s own version of an assignment: other items, and up to ${String(MAX_EXTRA_DAYS)} extra days. Only what changes is kept, never why. Setting it again replaces it. A teacher of the class or a manager. Excused: the assignment is not required of this learner, so it leaves their pending work (not late, not missing).`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        learnerId: PERSON,
        items: ITEMS,
        extraDays: int({ minimum: 0, maximum: MAX_EXTRA_DAYS }),
        excused: bool(),
      },
      ['tenantId', 'assignmentId', 'learnerId'],
    ),
    output: forLearner,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentVariantSet'],
    idempotent: true,
    examples: [
      {
        title: 'Two more days and easier items',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', learnerId: 'u_ana', items: ['bank:q1e', 'bank:q2e'], extraDays: 2 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.grant_extension',
    context: 'C7',
    summary:
      'A later due time for one learner (later than their current one); a newer extension replaces an earlier one. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, learnerId: PERSON, dueAt: WHEN }, [
      'tenantId',
      'assignmentId',
      'learnerId',
      'dueAt',
    ]),
    output: forLearner,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ExtensionGranted'],
    examples: [
      {
        title: 'Until Monday',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', learnerId: 'u_ana', dueAt: '2027-01-18T18:00:00Z' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.preview',
    context: 'C7',
    summary:
      'An assignment as a learner will see it: as the class gets it, or as one learner gets it (their variant and extension). A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, learnerId: PERSON }, ['tenantId', 'assignmentId']),
    output: obj({ learnerId: PERSON, ...ASSIGNMENT_PROPS }, ASSIGNMENT_REQUIRED),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      { title: 'As Ana sees it', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', learnerId: 'u_ana' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.list_assignees',
    context: 'C7',
    summary:
      'Who an assignment goes to: the class’s current learners it is addressed to, each with their own due time and phase, whether they have a variant, and an extension. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: ref,
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        assignees: arr(
          obj({ learnerId: PERSON, dueAt: WHEN, phase: PHASE, variant: bool(), extendedTo: WHEN }, [
            'learnerId',
            'dueAt',
            'phase',
            'variant',
          ]),
        ),
      },
      ['assignmentId', 'assignees'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Who has it', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'assign.list_for_class',
    context: 'C7',
    summary:
      'A class’s assignments, the newest due first: all of them (drafts too) for its teachers and the tenant’s managers; for a learner, those published to them, with their own due time and phase.',
    audiences: ['admin', 'teacher', 'learner', 'agent'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId', 'classId']),
    output: obj({ assignments: arr(assignment) }, ['assignments']),
    errors: ['state.not_found'],
    examples: [{ title: 'The class’s work', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'assign.get_due_for',
    context: 'C7',
    summary:
      'What a learner has to hand in, in the tenant, the soonest due first: published assignments addressed to them in classes they are in, with their own due time, items and phase (closed ones only with includeClosed). The learner themselves; a teacher for the classes they run; a manager. Work due more than 60 days ago is left out, as on the pending-work board; with includeClosed, the 500 newest.',
    audiences: ['admin', 'teacher', 'learner', 'agent'],
    input: obj({ tenantId: TENANT_ID, learnerId: PERSON, includeClosed: bool() }, ['tenantId']),
    output: obj({ learnerId: PERSON, assignments: arr(assignment) }, ['learnerId', 'assignments']),
    errors: ['state.not_found'],
    examples: [{ title: 'What is due', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'assign.start_submission',
    context: 'C7',
    summary:
      'Start your work on an assignment published to you (sending a part or handing in starts it too). Starting again answers with the work as it is. Refused once the assignment no longer takes work.',
    audiences: ['learner'],
    input: ref,
    output: submissionOnce,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['SubmissionStarted'],
    idempotent: true,
    nextActions: ['assign.upload_part', 'assign.submit'],
    examples: [{ title: 'Start', audience: 'learner', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'assign.upload_part',
    context: 'C7',
    summary: `Announce a part of your work (a file, a photo or a recording, up to 250 MB, at most ${String(MAX_PARTS)}) and get a signed, resumable (TUS) upload to send it straight to the file store within two hours: chunks of chunkSize bytes to endpoint, with the token in the x-signature header. Name the part in assign.submit once it is sent.`,
    audiences: ['learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        kind: oneOf(PART_KINDS),
        name: str({ minLength: 1, maxLength: MAX_PART_NAME }),
        mime: str({ pattern: '^[a-z0-9.+-]+/[a-z0-9.+-]+$', maxLength: 120 }),
        size: int({ minimum: 1, maximum: MAX_PART_BYTES }),
      },
      ['tenantId', 'assignmentId', 'kind', 'name', 'mime', 'size'],
    ),
    output: obj(
      {
        submissionId: SUBMISSION_ID,
        part,
        upload: obj(
          {
            endpoint: str(),
            bucket: str(),
            path: str(),
            token: str(),
            expiresAt: WHEN,
            chunkSize: int({ minimum: 1 }),
          },
          ['endpoint', 'bucket', 'path', 'token', 'expiresAt', 'chunkSize'],
        ),
      },
      ['submissionId', 'part', 'upload'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['PartUploaded'],
    nextActions: ['assign.submit'],
    examples: [
      {
        title: 'A photo of the worksheet',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', kind: 'photo', name: 'page1.jpg', mime: 'image/jpeg', size: 2400000 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.submit',
    context: 'C7',
    summary:
      'Hand in your work, once: text, the results of the items scored on your device, and the parts you sent (each must have arrived, no larger than announced). Work done offline is handed in when back online with deviceAt, the time you pressed hand in; it counts when believable (not after the arrival, at most 72 hours before it, not before the assignment was published), otherwise the arrival counts. Sending it again with the same clientKey answers as the first time. The late policy decides: late with a penalty, or refused once closed.',
    audiences: ['learner'],
    // a body of its own size, its largest valid input with a margin, not a person's 250 MiB (src/interfaces/body.ts,
    // docs/adr/029, phase-3 review R4-01)
    maxBodyBytes: SUBMIT_BODY_BYTES,
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        clientKey: str({ pattern: CLIENT_KEY_PATTERN }),
        deviceAt: WHEN,
        text: str({ maxLength: MAX_TEXT }),
        results: arr(result, { maxItems: MAX_ITEMS }),
        partIds: arr(PART_ID, { maxItems: MAX_PARTS }),
      },
      ['tenantId', 'assignmentId', 'clientKey'],
    ),
    output: submissionOnce,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['SubmissionStarted', 'SubmissionReceived'],
    idempotent: true,
    examples: [
      {
        title: 'Handed in on the train',
        audience: 'learner',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          clientKey: 'k7Hq2mXr9pLw',
          deviceAt: '2027-01-15T17:40:00Z',
          results: [
            { item: 'e1', correct: true },
            { item: 'e2', correct: false },
          ],
          partIds: ['sp_abc123'],
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.get_submission',
    context: 'C7',
    summary:
      'A submission with its parts and links to read the uploaded ones (valid for 10 minutes), and the versions handed in before the work was asked for again: your own, or a learner’s for a teacher of the class or a manager (on record in the audit log).',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, learnerId: PERSON }, ['tenantId', 'assignmentId']),
    output: submission,
    errors: ['state.not_found'],
    examples: [
      { title: 'Ana’s work', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', learnerId: 'u_ana' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.list_submissions',
    context: 'C7',
    summary:
      'Where each learner of an assignment stands: no work, started or handed in, with the time that counted and which clock gave it, offline, late and the penalty. A teacher of the class or a manager. excused: the teacher excused the learner from it.',
    audiences: ['admin', 'teacher', 'agent'],
    input: ref,
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        submissions: arr(
          obj(
            {
              learnerId: PERSON,
              status: oneOf(['none', 'started', 'submitted']),
              excused: bool(),
              dueAt: WHEN,
              submissionId: SUBMISSION_ID,
              groupId: str({ pattern: GROUP_ID_PATTERN }),
              version: VERSION,
              parts: int({ minimum: 0 }),
              submittedAt: WHEN,
              timeSource: oneOf(['device', 'server']),
              offline: bool(),
              late: bool(),
              penalty: int({ minimum: 0, maximum: 100 }),
            },
            ['learnerId', 'status', 'excused'],
          ),
        ),
      },
      ['assignmentId', 'submissions'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Who handed in', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'assign.set_rubric',
    context: 'C7',
    summary: `An assignment’s rubric: up to ${String(MAX_CRITERIA)} criteria, each with 2 to 10 levels worth points (in halves). It may be set again until work is graded with it; then it stays as it is. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, criteria: CRITERIA }, ['tenantId', 'assignmentId', 'criteria']),
    output: rubric,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['RubricSet'],
    idempotent: true,
    nextActions: ['assign.publish', 'assign.grade_with_rubric'],
    examples: [
      {
        title: 'Two criteria',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          criteria: [
            {
              id: 'reasoning',
              title: 'Reasoning',
              levels: [
                { id: 'missing', label: 'Missing', points: 0 },
                { id: 'partial', label: 'Partial', points: 2 },
                { id: 'full', label: 'Full', points: 4 },
              ],
            },
            {
              id: 'units',
              title: 'Units',
              levels: [
                { id: 'wrong', label: 'Wrong', points: 0 },
                { id: 'right', label: 'Right', points: 1 },
              ],
            },
          ],
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.get_rubric',
    context: 'C7',
    summary:
      'An assignment’s rubric, so a learner sees how their work will be graded: for a learner it was published to, a teacher of the class or a manager.',
    audiences: ['admin', 'teacher', 'learner', 'agent'],
    input: ref,
    output: rubric,
    errors: ['state.not_found'],
    examples: [{ title: 'How it is graded', audience: 'learner', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'assign.grade_with_rubric',
    context: 'C7',
    summary:
      'Grade a learner’s handed-in work with the assignment’s rubric: one level for every criterion, a comment on each if you like, and one on the whole. The points, the late penalty and what is left are worked out from the rubric, never typed in. Grading again adds a grade; the newest counts. The learner is told once. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        learnerId: PERSON,
        choices: arr(choiceIn, { minItems: 1, maxItems: MAX_CRITERIA }),
        comment: str({ maxLength: MAX_GRADE_COMMENT }),
      },
      ['tenantId', 'assignmentId', 'learnerId', 'choices'],
    ),
    output: obj({ ...GRADE_PROPS, regraded: bool() }, [...GRADE_REQUIRED, 'regraded']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['SubmissionGraded'],
    examples: [
      {
        title: 'Good reasoning, units missing',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          learnerId: 'u_ana',
          choices: [
            { criterion: 'reasoning', level: 'full' },
            { criterion: 'units', level: 'wrong', comment: 'Newtons, not kilograms.' },
          ],
          comment: 'Clear steps throughout.',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.comment_inline',
    context: 'C7',
    summary:
      'A comment in a learner’s work, anchored to a stretch of its text (characters start to end), a region of a photo or a page (fractions of its width and height), or a moment of a recording; on the version handed in last, or an earlier one named. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        learnerId: PERSON,
        anchor,
        body: str({ minLength: 1, maxLength: MAX_COMMENT }),
        version: VERSION,
      },
      ['tenantId', 'assignmentId', 'learnerId', 'anchor', 'body'],
    ),
    output: comment,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['InlineCommentAdded'],
    examples: [
      {
        title: 'On the second line of a photo',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          learnerId: 'u_ana',
          anchor: { kind: 'region', partId: 'sp_abc123', page: null, x: 0.1, y: 0.2, w: 0.6, h: 0.08 },
          body: 'The sign flips here.',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.form_groups',
    context: 'C7',
    summary: `Form an assignment's groups of the learners it is for: by hand (each learner in one group, 1 to ${String(MAX_GROUP_SIZE)} a group, a name if you like) or at random of about a size. A group hands in one submission, which every member reads, and its grade goes to every member; learners in no group work on their own. Forming them again replaces them, an empty list ends group work, until work on it has started. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        groups: arr(
          obj({ name: str({ minLength: 1, maxLength: MAX_GROUP_NAME }), members: arr(PERSON, { minItems: 1, maxItems: MAX_GROUP_SIZE }) }, [
            'members',
          ]),
          { maxItems: MAX_GROUPS },
        ),
        size: int({ minimum: 1, maximum: MAX_GROUP_SIZE }),
      },
      ['tenantId', 'assignmentId'],
    ),
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        groups: arr(
          obj(
            {
              id: str({ pattern: GROUP_ID_PATTERN }),
              number: int({ minimum: 1, maximum: MAX_GROUPS }),
              name: str(),
              members: arr(PERSON),
            },
            ['id', 'number', 'members'],
          ),
        ),
      },
      ['assignmentId', 'groups'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['GroupsFormed'],
    examples: [
      {
        title: 'Two by hand',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          groups: [{ name: 'Lab A', members: ['u_ana', 'u_ben'] }, { members: ['u_cleo', 'u_dan', 'u_eve'] }],
        },
      },
      { title: 'At random, in threes', audience: 'teacher', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', size: 3 } },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.assign_peer_reviews',
    context: 'C7',
    summary: `Ask the learners who handed in work to review each other's: 1 to ${String(MAX_REVIEWS_EACH)} reviews of each piece of handed-in work, in a shuffled ring, never of their own or their group's. Anonymous to the authors unless you say otherwise (you always see who wrote them). The reviewers are told. Once per assignment. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      { tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, perWork: int({ minimum: 1, maximum: MAX_REVIEWS_EACH }), anonymous: bool() },
      ['tenantId', 'assignmentId', 'perWork'],
    ),
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        reviews: int({ minimum: 0 }),
        perWork: int({ minimum: 1, maximum: MAX_REVIEWS_EACH }),
        anonymous: bool(),
      },
      ['assignmentId', 'reviews', 'perWork', 'anonymous'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['PeerReviewsAssigned'],
    examples: [
      {
        title: 'Two reviews each, anonymous',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123', perWork: 2 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assign.submit_peer_review',
    context: 'C7',
    summary:
      'Submit your review of a classmate’s work you were asked to review: one level of the assignment’s rubric for every criterion (when it has one, with a comment on each if you like) and a comment on the whole. Once. It is your opinion, never a grade.',
    audiences: ['learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        reviewId: PEER_REVIEW_ID,
        choices: arr(choiceIn, { maxItems: MAX_CRITERIA }),
        comment: str({ maxLength: MAX_PEER_COMMENT }),
      },
      ['tenantId', 'assignmentId', 'reviewId'],
    ),
    output: peerReview,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['PeerReviewSubmitted'],
    examples: [
      {
        title: 'Clear, units missing',
        audience: 'learner',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          reviewId: 'pr_abc123',
          choices: [
            { criterion: 'reasoning', level: 'full' },
            { criterion: 'units', level: 'wrong' },
          ],
          comment: 'Easy to follow; add the units.',
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.get_peer_feedback',
    context: 'C7',
    summary:
      'Peer review of an assignment: the reviews submitted on your work (without who wrote them when anonymous), and the work you were asked to review, with your reviews of it (links to its parts valid for 10 minutes). A teacher of the class or a manager reads a learner’s, every review with who wrote it.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, learnerId: PERSON }, ['tenantId', 'assignmentId']),
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        learnerId: PERSON,
        rubric,
        received: arr(peerReview),
        toReview: arr(
          obj(
            {
              ...PEER_REVIEW_PROPS,
              work: obj(
                {
                  text: str({ maxLength: MAX_TEXT }),
                  results: arr(result),
                  parts: arr(
                    obj({ id: PART_ID, kind: oneOf(PART_KINDS), name: str(), mime: str(), size: int({ minimum: 1 }), url: str() }, [
                      'id',
                      'kind',
                      'name',
                      'mime',
                      'size',
                    ]),
                  ),
                },
                ['text', 'results', 'parts'],
              ),
            },
            PEER_REVIEW_REQUIRED,
          ),
        ),
      },
      ['assignmentId', 'learnerId', 'received', 'toReview'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'What my classmates said', audience: 'learner', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'assign.request_resubmission',
    context: 'C7',
    summary: `Ask a learner to hand in their work again: what they handed in stays as an earlier version, with its grades and comments, and they work on the next one, with its own parts, due when you say (or with no due time: never late). The learner is told. At most ${String(MAX_VERSIONS)} versions. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        learnerId: PERSON,
        reason: str({ maxLength: MAX_REASON }),
        dueAt: WHEN,
      },
      ['tenantId', 'assignmentId', 'learnerId'],
    ),
    output: obj(
      { assignmentId: ASSIGNMENT_ID, submissionId: SUBMISSION_ID, learnerId: PERSON, version: VERSION, reason: str(), dueAt: WHEN },
      ['assignmentId', 'submissionId', 'learnerId', 'version', 'reason'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ResubmissionRequested'],
    examples: [
      {
        title: 'Units again, by Friday',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          assignmentId: 'as_abc123',
          learnerId: 'u_ana',
          reason: 'Redo questions 2 and 3 with units.',
          dueAt: '2026-03-06T16:00:00.000Z',
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assign.get_feedback',
    context: 'C7',
    summary:
      'The feedback on a piece of work: the rubric, the grade that counts (each criterion’s level and comment, the points, the late penalty, the points on the assignment’s scale) and the comments in the work. Your own, or a learner’s for a teacher of the class or a manager (who also see earlier grades). A learner reading their own also gets the grade as an event for their learning log (tutor.exercise_graded) when their share contract with the class names that kind and covers the pack.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj({ tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, learnerId: PERSON }, ['tenantId', 'assignmentId']),
    output: obj(
      {
        assignmentId: ASSIGNMENT_ID,
        submissionId: SUBMISSION_ID,
        learnerId: PERSON,
        rubric,
        grade,
        history: arr(grade),
        comments: arr(comment),
        /** the learner's own: the grade as an event of their learning log, when their share contract lets it through */
        logEvent: obj(
          {
            type: oneOf(['tutor.exercise_graded']),
            id: str(),
            subject: str(),
            item: str(),
            hlc: str(),
            data: obj({ ok: bool(), score: { type: 'number', minimum: 0, maximum: 1 } }, ['ok', 'score']),
          },
          ['type', 'id', 'subject', 'item', 'hlc', 'data'],
        ),
      },
      ['assignmentId', 'submissionId', 'learnerId', 'comments'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'My feedback', audience: 'learner', input: { tenantId: 'tn_abc123', assignmentId: 'as_abc123' } }],
    runs: 'server',
  }),
];
