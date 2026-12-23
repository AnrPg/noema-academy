/**
 * Assignments, part 1 (plan A1-ASG, docs/adr/035), context C7, on the server (noema-api). Making, publishing and
 * adjusting an assignment are a teacher's own acts, so they are not served to agents over MCP; reading what is due is.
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
  MAX_EXTRA_DAYS,
  MAX_INSTRUCTIONS,
  MAX_ITEMS,
  MAX_POINTS,
  MAX_RECIPIENTS,
  PACK_ID_PATTERN,
} from '../../assignments.ts';
import {
  CLIENT_KEY_PATTERN,
  MAX_PART_BYTES,
  MAX_PART_NAME,
  MAX_PARTS,
  MAX_TEXT,
  PART_ID_PATTERN,
  PART_KINDS,
  SUBMISSION_ID_PATTERN,
} from '../../submissions.ts';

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
  status: oneOf(['draft', 'published']),
  phase: PHASE,
  adjusted: bool(),
  createdBy: str(),
  createdAt: WHEN,
  publishedAt: WHEN,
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
};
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
];
const submission = obj(SUBMISSION_PROPS, SUBMISSION_REQUIRED);
const submissionOnce = obj({ ...SUBMISSION_PROPS, already: bool() }, [...SUBMISSION_REQUIRED, 'already']);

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
    name: 'assign.publish',
    context: 'C7',
    summary:
      'Publish a draft: the learners it goes to see it and are told (in the app, and by e-mail or push as they chose). Publishing again changes nothing. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: ref,
    output: obj({ ...ASSIGNMENT_PROPS, already: bool(), recipients: int({ minimum: 0 }) }, [...ASSIGNMENT_REQUIRED, 'already']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['AssignmentPublished'],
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
    summary: `A learner’s own version of an assignment: other items, and up to ${String(MAX_EXTRA_DAYS)} extra days. Only what changes is kept, never why. Setting it again replaces it. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        assignmentId: ASSIGNMENT_ID,
        learnerId: PERSON,
        items: ITEMS,
        extraDays: int({ minimum: 0, maximum: MAX_EXTRA_DAYS }),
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
      'What a learner has to hand in, in the tenant, the soonest due first: published assignments addressed to them in classes they are in, with their own due time, items and phase (closed ones only with includeClosed). The learner themselves; a teacher for the classes they run; a manager.',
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
      'A submission with its parts and links to read the uploaded ones (valid for 10 minutes): your own, or a learner’s for a teacher of the class or a manager (on record in the audit log).',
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
      'Where each learner of an assignment stands: no work, started or handed in, with the time that counted and which clock gave it, offline, late and the penalty. A teacher of the class or a manager.',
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
              dueAt: WHEN,
              submissionId: SUBMISSION_ID,
              parts: int({ minimum: 0 }),
              submittedAt: WHEN,
              timeSource: oneOf(['device', 'server']),
              offline: bool(),
              late: bool(),
              penalty: int({ minimum: 0, maximum: 100 }),
            },
            ['learnerId', 'status', 'dueAt'],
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
];
