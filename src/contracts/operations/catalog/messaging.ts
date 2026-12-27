/**
 * A school's announcements and conversations (plan TH1-COMM, docs/adr/082), context C11, on the server (noema-api). The
 * tenant's switch `comm` (docs/adr/016) governs them: off, they are refused with the reason switched_off and the data
 * stays. None is served to agents over MCP: what reaches a learner or a family is written and sent by a person.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { UNIT_ID_PATTERN } from '../../school.ts';
import {
  ANNOUNCE_AUDIENCES,
  ANNOUNCE_SCOPES,
  ANNOUNCEMENT_ID_PATTERN,
  ANNOUNCEMENT_STATUSES,
  COMM_LIMITS as L,
  COMM_RULES,
  CONVERSATION_ID_PATTERN,
  GUARDIAN_CONTACTS,
  MESSAGE_ID_PATTERN,
  MINOR_CONTACTS,
} from '../../messaging.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ANNOUNCEMENT_ID = str({ pattern: ANNOUNCEMENT_ID_PATTERN });
const CONVERSATION_ID = str({ pattern: CONVERSATION_ID_PATTERN });
const MESSAGE_ID = str({ pattern: MESSAGE_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const CURSOR = str({ maxLength: 120 });
const REVISION = int({ minimum: 1 });
const text = (max: number): ReturnType<typeof str> => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const scope = oneOf([...ANNOUNCE_SCOPES]);
const audience = arr(oneOf([...ANNOUNCE_AUDIENCES]), { minItems: 1, maxItems: ANNOUNCE_AUDIENCES.length });
const STAFF = ['admin', 'teacher'] as const;
const EVERYONE = ['admin', 'teacher', 'learner', 'guardian'] as const;

const announcement = obj(
  {
    id: ANNOUNCEMENT_ID,
    tenantId: TENANT_ID,
    scope,
    unitId: UNIT_ID,
    classId: CLASS_ID,
    audience,
    title: str(),
    body: str(),
    status: oneOf([...ANNOUNCEMENT_STATUSES]),
    sendAt: WHEN,
    publishedAt: WHEN,
    cancelledAt: WHEN,
    recipients: int({ minimum: 0 }),
    createdBy: PERSON,
    createdAt: WHEN,
    updatedAt: WHEN,
    /** the person may still change or cancel it (scheduled, and theirs to manage) */
    editable: bool(),
    revision: REVISION,
  },
  ['id', 'tenantId', 'scope', 'audience', 'title', 'body', 'status', 'sendAt', 'recipients', 'createdBy', 'createdAt', 'revision'],
);

const ruleInForce = obj(
  {
    code: oneOf(['staff', 'adult', 'minor', 'guardian', 'peers', 'none']),
    allowed: bool(),
    rule: oneOf([...COMM_RULES]),
    contact: oneOf([...MINOR_CONTACTS, 'none']),
    by: oneOf(['school', 'guardian']),
    guardianSees: bool(),
    observers: arr(PERSON),
    outsideSchoolHours: oneOf(['allowed']),
  },
  ['code', 'allowed', 'guardianSees', 'observers', 'outsideSchoolHours'],
);

const message = obj({ id: MESSAGE_ID, conversationId: CONVERSATION_ID, authorId: PERSON, body: str(), createdAt: WHEN, mine: bool() }, [
  'id',
  'conversationId',
  'authorId',
  'body',
  'createdAt',
  'mine',
]);

const conversation = obj(
  {
    id: CONVERSATION_ID,
    tenantId: TENANT_ID,
    /** the other person (for a guardian who watches: the staff member), and the ward a watching guardian reads it for */
    with: PERSON,
    parties: arr(PERSON, { minItems: 2, maxItems: 2 }),
    /** the person reads it as a guardian of the learner, not as one of its two */
    watching: bool(),
    classId: CLASS_ID,
    lastMessageAt: WHEN,
    unread: int({ minimum: 0 }),
    rule: ruleInForce,
  },
  ['id', 'tenantId', 'with', 'parties', 'watching', 'lastMessageAt', 'unread', 'rule'],
);

const schoolRules = obj(
  {
    tenantId: TENANT_ID,
    learnersMayMessageLearners: bool(),
    learnersMayStart: bool(),
    minorContact: oneOf([...MINOR_CONTACTS]),
    outsideSchoolHours: oneOf(['allowed']),
    revision: int({ minimum: 0 }),
  },
  ['tenantId', 'learnersMayMessageLearners', 'learnersMayStart', 'minorContact', 'outsideSchoolHours', 'revision'],
);
const guardianRules = obj({ wardId: PERSON, staffContact: oneOf([...GUARDIAN_CONTACTS]), peers: bool(), sees: bool() }, [
  'wardId',
  'staffContact',
  'peers',
  'sees',
]);

const errors = ['state.not_found', 'input.constraint'] as const;
/** what the person who approves an agent's announcement reads of it (review S2-R2-05): whom it goes to, and its text */
const ANNOUNCEMENT_READ = ['scope', 'unitId', 'classId', 'audience', 'title', 'body'] as const;
const target = {
  tenantId: TENANT_ID,
  scope,
  unitId: UNIT_ID,
  classId: CLASS_ID,
  audience,
  title: text(L.maxTitle),
  body: text(L.maxBody),
};

export const MESSAGING_OPERATIONS: readonly OperationDescriptor[] = [
  // ── announcements ────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'comm.announce',
    context: 'C11',
    summary:
      'Send an announcement now: to the school, a unit (and every unit below it) or a class, and there to its staff, its learners and/or the guardians of those learners. A manager, whoever holds announcement.publish in that unit or above it, or a teacher of the class. Each recipient is told in the app (and by e-mail or push as they chose, after their quiet hours). An agent’s call waits until a person approves that very call (human oversight): nothing an AI writes reaches people without a person’s approval.',
    audiences: [...STAFF],
    input: obj(target, ['tenantId', 'scope', 'audience', 'title', 'body']),
    output: announcement,
    errors: [...errors],
    emits: ['AnnouncementPublished'],
    idempotent: false,
    risk: { aiActHighRisk: false, humanOversight: 'approve', approverReads: ANNOUNCEMENT_READ },
    examples: [
      {
        title: 'The school closes early on Friday',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          scope: 'school',
          audience: ['staff', 'learners', 'guardians'],
          title: 'Early closing on Friday',
          body: 'Lessons end at 12:00 on Friday 5 March.',
        },
      },
    ],
    nextActions: ['comm.list_announcements'],
    runs: 'server',
  }),
  command({
    name: 'comm.schedule_announcement',
    context: 'C11',
    summary:
      'Schedule an announcement for a time to come (at least a minute ahead, at most a year), or change one that is still scheduled (with its revision): its time, recipients, title or text. It goes by itself when its time comes; until then it can be changed or cancelled. An agent’s call waits until a person approves that very call (human oversight): nothing an AI writes reaches people without a person’s approval.',
    audiences: [...STAFF],
    input: obj({ ...target, announcementId: ANNOUNCEMENT_ID, revision: REVISION, sendAt: WHEN }, ['tenantId', 'sendAt']),
    output: announcement,
    errors: [...errors, 'state.stale_revision'],
    emits: ['AnnouncementScheduled'],
    idempotent: false,
    risk: { aiActHighRisk: false, humanOversight: 'approve', approverReads: [...ANNOUNCEMENT_READ, 'announcementId', 'sendAt'] },
    expectedRevision: true,
    examples: [
      {
        title: 'A reminder to 2B’s families on Monday morning',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          scope: 'class',
          classId: 'cl_2b000001',
          audience: ['guardians'],
          title: 'Museum visit',
          body: 'Please sign the form for Wednesday’s visit.',
          sendAt: '2027-03-01T08:00:00+02:00',
        },
      },
    ],
    nextActions: ['comm.cancel_announcement', 'comm.list_announcements'],
    runs: 'server',
  }),
  command({
    name: 'comm.cancel_announcement',
    context: 'C11',
    summary: 'Cancel a scheduled announcement before it goes. Cancelling twice changes nothing.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, announcementId: ANNOUNCEMENT_ID }, ['tenantId', 'announcementId']),
    output: announcement,
    errors: [...errors],
    emits: ['AnnouncementCancelled'],
    idempotent: true,
    examples: [{ title: 'Not needed after all', audience: 'teacher', input: { tenantId: 'tn_abc123', announcementId: 'an_abc12345' } }],
    runs: 'server',
  }),
  query({
    name: 'comm.list_announcements',
    context: 'C11',
    summary:
      'Announcements, newest first, in pages: those that reached you (received), and those you may manage — yours, your unit’s, your class’s, all of them for a manager — in every state (managed). Without a choice, both.',
    audiences: [...EVERYONE],
    input: obj(
      {
        tenantId: TENANT_ID,
        received: bool(),
        managed: bool(),
        cursor: CURSOR,
        limit: int({ minimum: 1, maximum: 100 }),
      },
      ['tenantId'],
    ),
    output: obj({ announcements: arr(announcement), next: CURSOR }, ['announcements']),
    errors: ['state.not_found'],
    pagination: 'cursor',
    examples: [{ title: 'What the school said', audience: 'guardian', input: { tenantId: 'tn_abc123', received: true } }],
    runs: 'server',
  }),
  query({
    name: 'comm.get_announcement',
    context: 'C11',
    summary: 'One announcement you may read (one that reached you, or one you may manage).',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, announcementId: ANNOUNCEMENT_ID }, ['tenantId', 'announcementId']),
    output: announcement,
    errors: ['state.not_found'],
    examples: [{ title: 'Open it', audience: 'learner', input: { tenantId: 'tn_abc123', announcementId: 'an_abc12345' } }],
    runs: 'server',
  }),
  // ── conversations ────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'comm.send_message',
    context: 'C11',
    summary:
      'Write to a person of the school: in a conversation of yours, or to someone (the conversation of the two of you is started the first time). The school’s rules and, for a learner under 18, their guardians’ decide who may write to whom; the rule in force comes back with the conversation, and a refusal names it. At most 4000 characters, 30 messages a minute; any hour of the day. An agent’s call waits until a person approves that very call (human oversight): nothing an AI writes reaches people without a person’s approval.',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, conversationId: CONVERSATION_ID, to: PERSON, classId: CLASS_ID, body: text(L.maxBody) }, [
      'tenantId',
      'body',
    ]),
    output: obj({ conversation, message, started: bool() }, ['conversation', 'message', 'started']),
    errors: [...errors],
    emits: ['MessageSent'],
    idempotent: false,
    risk: { aiActHighRisk: false, humanOversight: 'approve', approverReads: ['to', 'conversationId', 'classId', 'body'] },
    examples: [
      {
        title: 'A question to the maths teacher',
        audience: 'guardian',
        input: { tenantId: 'tn_abc123', to: 'p_teacher1', body: 'Could we talk about the test on Thursday?' },
      },
    ],
    nextActions: ['comm.get_conversation'],
    runs: 'server',
  }),
  query({
    name: 'comm.list_conversations',
    context: 'C11',
    summary:
      'Your conversations in the school, newest message first, in pages: each with the other person, how many messages you have not read and the rule in force (shown on top of it). A guardian also sees their ward’s conversations with staff (watching), unless they opted out.',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, cursor: CURSOR, limit: int({ minimum: 1, maximum: 100 }) }, ['tenantId']),
    output: obj({ conversations: arr(conversation), next: CURSOR }, ['conversations']),
    errors: ['state.not_found'],
    pagination: 'cursor',
    examples: [{ title: 'My messages', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'comm.get_conversation',
    context: 'C11',
    summary:
      'One conversation: its rule in force, and its messages newest first, in pages. To see whether you may write to someone before you do, give `with` (a person) instead: the rule in force between you, and the conversation if there is one.',
    audiences: [...EVERYONE],
    input: obj(
      {
        tenantId: TENANT_ID,
        conversationId: CONVERSATION_ID,
        with: PERSON,
        cursor: CURSOR,
        limit: int({ minimum: 1, maximum: 100 }),
      },
      ['tenantId'],
    ),
    output: obj({ conversation, rule: ruleInForce, messages: arr(message), next: CURSOR }, ['rule', 'messages']),
    errors: ['state.not_found'],
    pagination: 'cursor',
    examples: [{ title: 'Read it', audience: 'learner', input: { tenantId: 'tn_abc123', conversationId: 'cn_abc12345' } }],
    runs: 'server',
  }),
  command({
    name: 'comm.mark_conversation_read',
    context: 'C11',
    summary: 'Mark a conversation read up to now (a mark only moves forward).',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, conversationId: CONVERSATION_ID }, ['tenantId', 'conversationId']),
    output: obj({ conversationId: CONVERSATION_ID, readAt: WHEN }, ['conversationId', 'readAt']),
    errors: ['state.not_found'],
    emits: ['ConversationRead'],
    idempotent: true,
    examples: [{ title: 'Read', audience: 'learner', input: { tenantId: 'tn_abc123', conversationId: 'cn_abc12345' } }],
    runs: 'server',
  }),
  // ── rules ────────────────────────────────────────────────────────────────────────────────────────────────────────
  query({
    name: 'comm.get_messaging_rules',
    context: 'C11',
    summary:
      'The school’s rules for conversations (every member reads them) and, for a guardian, their own rules for each ward of theirs (the defaults where they set none).',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ school: schoolRules, wards: arr(guardianRules) }, ['school', 'wards']),
    errors: ['state.not_found'],
    examples: [{ title: 'The rules', audience: 'guardian', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'comm.set_messaging_rules',
    context: 'C11',
    summary:
      'Set the school’s rules for conversations (a manager): whether learners may write to other learners of their classes, whether learners may start a conversation with staff (they may always answer), and who on the staff may converse with a learner under 18 (their teachers, or any staff; a guardian may narrow it). What you leave out stays as it was.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        learnersMayMessageLearners: bool(),
        learnersMayStart: bool(),
        minorContact: oneOf([...MINOR_CONTACTS]),
        revision: int({ minimum: 0 }),
      },
      ['tenantId'],
    ),
    output: schoolRules,
    errors: [...errors, 'state.stale_revision'],
    emits: ['MessagingRulesSet'],
    idempotent: true,
    expectedRevision: true,
    examples: [{ title: 'Any staff may write to minors', audience: 'admin', input: { tenantId: 'tn_abc123', minorContact: 'staff' } }],
    runs: 'server',
  }),
  command({
    name: 'comm.set_guardian_rules',
    context: 'C11',
    summary:
      'As a guardian, set your rules for a ward under 18: who on the staff may converse with them (as the school says, their teachers only, or nobody — then staff write to you), whether they may converse with other learners, and whether you see their conversations with staff (on by default). They only ever narrow the school’s rules. What you leave out stays as it was.',
    audiences: ['guardian'],
    input: obj(
      {
        tenantId: TENANT_ID,
        wardId: PERSON,
        staffContact: oneOf([...GUARDIAN_CONTACTS]),
        peers: bool(),
        sees: bool(),
      },
      ['tenantId', 'wardId'],
    ),
    output: guardianRules,
    errors: [...errors],
    emits: ['GuardianMessagingRulesSet'],
    idempotent: true,
    examples: [
      { title: 'I do not need to read them', audience: 'guardian', input: { tenantId: 'tn_abc123', wardId: 'p_child1', sees: false } },
    ],
    runs: 'server',
  }),
];
