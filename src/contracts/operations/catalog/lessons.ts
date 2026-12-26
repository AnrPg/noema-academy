/**
 * A class at work (plan S1-CLS, docs/adr/081), context C4, on the server (noema-api): its standing groups (by hand, or
 * proposed by the app from the gradebook, each with its reason), its video links (a link to an outside meeting app), its
 * live lessons (a question to every device in the room, up to MAX_LIVE_DEVICES, the answers arriving on one shared state
 * with a version) and its attendance (marks per lesson, QR check-in, a guardian's excuse, a summary). The tenant's switch
 * `lessons` (docs/adr/016) governs them all: off, they are refused with the reason switched_off and the data stays.
 * Running a class is a teacher's own act, so changes are not served to agents over MCP; the reads are.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import {
  ATTENDANCE_MARKS,
  ATTENDANCE_STATUSES,
  CLASS_GROUP_ID_PATTERN,
  EXCUSE_ID_PATTERN,
  EXCUSE_KINDS,
  GROUP_REASONS,
  GROUP_STRATEGIES,
  JOIN_CODE_PATTERN,
  LESSON_ID_PATTERN,
  LESSON_LIMITS as L,
  LIVE_QUESTION_ID_PATTERN,
  LIVE_QUESTION_KINDS,
  LIVE_QUESTION_STATES,
  LIVE_SESSION_ID_PATTERN,
  LIVE_STATUSES,
  MAX_GROUP_SIZE,
  MAX_LIVE_DEVICES,
  QR_CODE_PATTERN,
  VIDEO_LINK_ID_PATTERN,
  VIDEO_PROVIDERS,
} from '../../lessons.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const GROUP_ID = str({ pattern: CLASS_GROUP_ID_PATTERN });
const LINK_ID = str({ pattern: VIDEO_LINK_ID_PATTERN });
const SESSION_ID = str({ pattern: LIVE_SESSION_ID_PATTERN });
const QUESTION_ID = str({ pattern: LIVE_QUESTION_ID_PATTERN });
const LESSON_ID = str({ pattern: LESSON_ID_PATTERN });
const EXCUSE_ID = str({ pattern: EXCUSE_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const REVISION = int({ minimum: 1 });
const BP = int({ minimum: 0, maximum: 10_000 });
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const STAFF = ['admin', 'teacher'] as const;
const READERS = ['admin', 'teacher', 'learner', 'agent'] as const;
const errors = ['state.not_found', 'input.constraint'] as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

// ── groups ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const reason = obj(
  {
    strategy: oneOf([...GROUP_STRATEGIES]),
    code: oneOf([...GROUP_REASONS]),
    outcome: str({ minLength: 1, maxLength: 200 }),
    low: BP,
    high: BP,
  },
  ['strategy', 'code'],
);
const MEMBERS = arr(PERSON, { minItems: 1, maxItems: MAX_GROUP_SIZE });
const group = obj(
  {
    id: GROUP_ID,
    classId: CLASS_ID,
    number: int({ minimum: 1 }),
    name: str(),
    members: arr(PERSON),
    origin: oneOf(['teacher', 'proposal']),
    reason,
    status: oneOf(['active', 'dissolved']),
    formedBy: PERSON,
    formedAt: WHEN,
    updatedAt: WHEN,
    dissolvedAt: WHEN,
    revision: REVISION,
  },
  ['id', 'classId', 'number', 'members', 'origin', 'status', 'formedAt', 'revision'],
);
const proposed = obj({ members: arr(PERSON), reason }, ['members', 'reason']);

// ── video links ─────────────────────────────────────────────────────────────────────────────────────────────────────
const link = obj(
  {
    id: LINK_ID,
    classId: CLASS_ID,
    url: str(),
    provider: oneOf([...VIDEO_PROVIDERS]),
    title: str(),
    from: WHEN,
    to: WHEN,
    standing: bool(),
    status: oneOf(['active', 'removed']),
    addedBy: PERSON,
    addedAt: WHEN,
    removedAt: WHEN,
  },
  ['id', 'classId', 'url', 'provider', 'standing', 'status', 'addedAt'],
);

// ── live lessons ────────────────────────────────────────────────────────────────────────────────────────────────────
const question = obj(
  {
    id: QUESTION_ID,
    number: int({ minimum: 1 }),
    kind: oneOf([...LIVE_QUESTION_KINDS]),
    prompt: str(),
    options: arr(str()),
    state: oneOf([...LIVE_QUESTION_STATES]),
    correct: str(),
    tolerance: num(),
    askedAt: WHEN,
    closedAt: WHEN,
  },
  ['id', 'number', 'kind', 'prompt', 'state', 'askedAt'],
);
const session = obj(
  {
    sessionId: SESSION_ID,
    classId: CLASS_ID,
    status: oneOf([...LIVE_STATUSES]),
    joinCode: str({ pattern: JOIN_CODE_PATTERN }),
    videoLinkId: LINK_ID,
    startedAt: WHEN,
    endedAt: WHEN,
    version: int({ minimum: 1 }),
    maxDevices: int(),
  },
  ['sessionId', 'classId', 'status', 'startedAt', 'version'],
);
const liveBoard = obj(
  {
    sessionId: SESSION_ID,
    classId: CLASS_ID,
    status: oneOf([...LIVE_STATUSES]),
    version: int({ minimum: 1 }),
    unchanged: bool(),
    pollMs: int({ minimum: 0 }),
    joinCode: str({ pattern: JOIN_CODE_PATTERN }),
    videoLinkId: LINK_ID,
    startedAt: WHEN,
    endedAt: WHEN,
    devices: int({ minimum: 0, maximum: MAX_LIVE_DEVICES }),
    maxDevices: int(),
    joined: bool(),
    questions: int({ minimum: 0 }),
    question,
    answered: int({ minimum: 0 }),
    counts: arr(obj({ answer: str(), count: int({ minimum: 0 }), right: bool() }, ['count'])),
    myAnswer: obj({ answer: str(), answeredAt: WHEN, right: bool() }, ['answer', 'answeredAt']),
    answers: arr(obj({ learnerId: PERSON, answer: str(), answeredAt: WHEN, right: bool() }, ['learnerId', 'answer', 'answeredAt'])),
    waiting: arr(PERSON),
    notJoined: arr(PERSON),
  },
  ['sessionId', 'classId', 'status', 'version'],
);

// ── attendance ──────────────────────────────────────────────────────────────────────────────────────────────────────
const lesson = obj(
  {
    id: LESSON_ID,
    classId: CLASS_ID,
    startsAt: WHEN,
    title: str(),
    lateAfterMinutes: int({ minimum: 0 }),
    checkInUntil: WHEN,
    revision: REVISION,
  },
  ['id', 'classId', 'startsAt', 'lateAfterMinutes', 'revision'],
);
const markIn = obj(
  {
    learnerId: PERSON,
    mark: oneOf([...ATTENDANCE_MARKS]),
    minutesLate: int({ minimum: 0, maximum: 600 }),
    note: text(L.maxNote),
  },
  ['learnerId', 'mark'],
);
const markOut = obj(
  {
    learnerId: PERSON,
    lessonId: LESSON_ID,
    lessonAt: WHEN,
    mark: oneOf([...ATTENDANCE_MARKS]),
    status: oneOf([...ATTENDANCE_STATUSES, 'unmarked']),
    minutesLate: int(),
    note: str(),
    source: oneOf(['teacher', 'qr']),
    markedAt: WHEN,
    excuseId: EXCUSE_ID,
  },
  ['learnerId', 'status'],
);
const summary = obj(
  {
    lessons: int({ minimum: 0 }),
    present: int({ minimum: 0 }),
    late: int({ minimum: 0 }),
    absent: int({ minimum: 0 }),
    excused: int({ minimum: 0 }),
    rate: BP,
  },
  ['lessons', 'present', 'late', 'absent', 'excused'],
);
const excuse = obj(
  {
    id: EXCUSE_ID,
    classId: CLASS_ID,
    learnerId: PERSON,
    from: WHEN,
    to: WHEN,
    kind: oneOf([...EXCUSE_KINDS]),
    note: str(),
    givenBy: PERSON,
    givenAt: WHEN,
  },
  ['id', 'classId', 'learnerId', 'from', 'to', 'kind', 'givenBy', 'givenAt'],
);
const LESSON_AT = { lessonId: LESSON_ID, startsAt: WHEN };

export const LESSON_OPERATIONS: readonly OperationDescriptor[] = [
  // ── groups ────────────────────────────────────────────────────────────────────────────────────────────────────────
  query({
    name: 'class.list_groups',
    context: 'C4',
    summary:
      'A class’s standing groups, by number, each with how it was formed (by the teacher, or from the app’s proposal with its reason). Its teachers, the managers and whoever oversees the class see them all; a learner sees the group they are in. With dissolved: the dissolved ones too.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, dissolved: bool() }, ['tenantId', 'classId']),
    output: obj({ classId: CLASS_ID, groups: arr(group), ungrouped: arr(PERSON) }, ['classId', 'groups']),
    errors: [...errors],
    examples: [{ title: 'The groups of 2B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    nextActions: ['class.create_group', 'class.auto_group', 'class.update_group'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'class.auto_group',
    context: 'C4',
    summary: `Groups the app proposes from what the class's learners know (its gradebook), each with its reason: mixed (each group spans the levels; with an outcome, each has someone who masters it), same_gap (those weakest in the same outcome together; no gap and no grades yet apart) or random. About size learners a group (2 to ${String(MAX_GROUP_SIZE)}). With preview (the default) nothing changes: it answers the proposal and its seed. Without it, the proposal of that seed is formed — refused (group_overlap) when a learner is in an active group already, unless replace dissolves the class's active groups first. A teacher of the class or a manager.`,
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        strategy: oneOf([...GROUP_STRATEGIES]),
        size: int({ minimum: 2, maximum: MAX_GROUP_SIZE }),
        outcome: str({ minLength: 1, maxLength: 200 }),
        seed: str({ pattern: '^[A-Za-z0-9_-]{1,64}$' }),
        preview: bool(),
        replace: bool(),
      },
      ['tenantId', 'classId', 'strategy', 'size'],
    ),
    output: obj(
      { classId: CLASS_ID, seed: str(), preview: bool(), proposal: arr(proposed), groups: arr(group), dissolved: arr(GROUP_ID) },
      ['classId', 'seed', 'preview'],
    ),
    errors: [...errors],
    emits: ['GroupFormed', 'GroupDissolved'],
    examples: [
      {
        title: 'Propose mixed groups of four',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', strategy: 'mixed', size: 4 },
      },
    ],
    nextActions: ['class.list_groups'],
    runs: 'server',
  }),
  command({
    name: 'class.create_group',
    context: 'C4',
    summary: `Form a class's standing group by hand: 1 to ${String(MAX_GROUP_SIZE)} of its learners, a name if you like; each learner in one active group of the class (group_overlap). A teacher of the class or a manager.`,
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, members: MEMBERS, name: text(L.maxGroupName) }, [
      'tenantId',
      'classId',
      'members',
    ]),
    output: group,
    errors: [...errors],
    emits: ['GroupFormed'],
    examples: [
      {
        title: 'Anna, Babis and Chloe',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', members: ['p_anna', 'p_babis', 'p_chloe'], name: 'Table 1' },
      },
    ],
    nextActions: ['class.list_groups'],
    runs: 'server',
  }),
  command({
    name: 'class.update_group',
    context: 'C4',
    summary:
      'Change a standing group (its name, its members) or dissolve it (status dissolved; nothing changes after). At its revision. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        groupId: GROUP_ID,
        revision: REVISION,
        name: str({ maxLength: L.maxGroupName }),
        members: MEMBERS,
        status: oneOf(['dissolved']),
      },
      ['tenantId', 'classId', 'groupId', 'revision'],
    ),
    output: group,
    errors: [...changes],
    emits: ['GroupChanged', 'GroupDissolved'],
    expectedRevision: true,
    examples: [
      {
        title: 'Dissolve table 1',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', groupId: 'cg_abc123', revision: 1, status: 'dissolved' },
      },
    ],
    nextActions: ['class.list_groups'],
    runs: 'server',
  }),
  // ── video links ───────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'class.attach_video_link',
    context: 'C4',
    summary:
      'Attach a link to a meeting in an outside app (Zoom, Meet, Teams, Webex, Jitsi, BigBlueButton, Whereby or another, an https address): the class’s standing link (one at a time) or, with from and to (12 hours at most), one lesson’s. The app only links to it; it hosts, records and streams nothing. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        url: str({ minLength: 9, maxLength: L.maxUrl }),
        title: text(L.maxLinkTitle),
        from: WHEN,
        to: WHEN,
      },
      ['tenantId', 'classId', 'url'],
    ),
    output: link,
    errors: [...errors],
    emits: ['VideoLinkAttached'],
    examples: [
      {
        title: 'The class’s Meet room',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', url: 'https://meet.google.com/abc-defg-hij' },
      },
    ],
    nextActions: ['class.list_video_links', 'class.start_live'],
    runs: 'server',
  }),
  query({
    name: 'class.list_video_links',
    context: 'C4',
    summary:
      'A class’s video links: its standing link first, then the dated ones by start (with removed: the removed ones too). Its members, the managers and whoever oversees the class.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, removed: bool() }, ['tenantId', 'classId']),
    output: obj({ classId: CLASS_ID, links: arr(link) }, ['classId', 'links']),
    errors: [...errors],
    examples: [{ title: 'Where 2B meets online', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'class.remove_video_link',
    context: 'C4',
    summary:
      'Remove a class’s video link (it stays in the class’s history as removed). Removing it again changes nothing. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, linkId: LINK_ID }, ['tenantId', 'classId', 'linkId']),
    output: link,
    errors: [...errors],
    emits: ['VideoLinkRemoved'],
    idempotent: true,
    examples: [
      { title: 'Remove the old room', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', linkId: 'vl_abc123' } },
    ],
    runs: 'server',
  }),
  // ── live lessons ──────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'class.start_live',
    context: 'C4',
    summary: `Start a live lesson in a class: a six-digit join code for the devices in the room (up to ${String(MAX_LIVE_DEVICES)}), and the class's video link for those at home if you name one. One open live lesson a class (live_running). A teacher of the class or a manager.`,
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, videoLinkId: LINK_ID }, ['tenantId', 'classId']),
    output: session,
    errors: [...errors],
    emits: ['LiveSessionStarted'],
    examples: [{ title: 'Go live in 2B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    nextActions: ['class.push_question', 'class.get_live_board', 'class.end_live'],
    runs: 'server',
  }),
  query({
    name: 'class.get_join_info',
    context: 'C4',
    summary:
      'How to join a class’s open live lesson: by the class, or by the join code a learner types. The session, its class and title, its join code and the video link for those at home. A member of the class, a manager or whoever oversees it.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, code: str({ pattern: JOIN_CODE_PATTERN }) }, ['tenantId']),
    output: obj(
      {
        live: bool(),
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        classTitle: str(),
        joinCode: str({ pattern: JOIN_CODE_PATTERN }),
        devices: int({ minimum: 0 }),
        maxDevices: int(),
        joined: bool(),
        video: link,
      },
      ['live'],
    ),
    errors: [...errors],
    sensitiveInput: true,
    examples: [{ title: 'Join with the code on the board', audience: 'learner', input: { tenantId: 'tn_abc123', code: '482913' } }],
    nextActions: ['class.join_live'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'class.join_live',
    context: 'C4',
    summary: `A learner's device joins the class's open live lesson (once; joining again changes nothing); at most ${String(MAX_LIVE_DEVICES)} devices (live_full). A learner of the class.`,
    audiences: ['learner'],
    input: obj({ tenantId: TENANT_ID, sessionId: SESSION_ID }, ['tenantId', 'sessionId']),
    output: liveBoard,
    errors: [...errors],
    emits: ['LiveDeviceJoined'],
    idempotent: true,
    examples: [{ title: 'Join', audience: 'learner', input: { tenantId: 'tn_abc123', sessionId: 'lv_abc123' } }],
    nextActions: ['class.get_live_board', 'class.submit_live_answer'],
    runs: 'server',
  }),
  command({
    name: 'class.push_question',
    context: 'C4',
    summary: `Send a question to every device of the live lesson: one option of ${String(L.minOptions)} to ${String(L.maxOptions)}, a number (with a tolerance) or a short text; the right answer if you like (never for a text). An open question before it closes. A teacher of the class or a manager.`,
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        sessionId: SESSION_ID,
        kind: oneOf([...LIVE_QUESTION_KINDS]),
        prompt: text(L.maxPrompt),
        options: arr(text(L.maxOption), { maxItems: L.maxOptions }),
        correct: num(),
        tolerance: num({ minimum: 0 }),
      },
      ['tenantId', 'sessionId', 'kind', 'prompt'],
    ),
    output: liveBoard,
    errors: [...errors],
    emits: ['LiveQuestionPushed', 'LiveQuestionClosed'],
    examples: [
      {
        title: 'Which is a prime?',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          sessionId: 'lv_abc123',
          kind: 'choice',
          prompt: 'Which is a prime?',
          options: ['9', '11', '15'],
          correct: 1,
        },
      },
    ],
    nextActions: ['class.get_live_board', 'class.close_question'],
    runs: 'server',
  }),
  command({
    name: 'class.close_question',
    context: 'C4',
    summary:
      'Move the live question on: closed (no more answers) or revealed (every device sees the counts and the right answer). Never back. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, sessionId: SESSION_ID, questionId: QUESTION_ID, state: oneOf(['closed', 'revealed']) }, [
      'tenantId',
      'sessionId',
      'questionId',
      'state',
    ]),
    output: liveBoard,
    errors: [...errors],
    emits: ['LiveQuestionClosed'],
    idempotent: true,
    examples: [
      {
        title: 'Show the answers',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', sessionId: 'lv_abc123', questionId: 'lq_abc123', state: 'revealed' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'class.submit_live_answer',
    context: 'C4',
    summary: `Answer the live question from a joined device: an option's index, a number, or a short text (${String(L.maxTextAnswer)} characters at most). It may change while the question is open. A learner of the class.`,
    audiences: ['learner'],
    input: obj(
      { tenantId: TENANT_ID, sessionId: SESSION_ID, questionId: QUESTION_ID, answer: str({ minLength: 1, maxLength: L.maxTextAnswer }) },
      ['tenantId', 'sessionId', 'questionId', 'answer'],
    ),
    output: liveBoard,
    errors: [...errors],
    emits: ['LiveAnswerSubmitted'],
    examples: [
      {
        title: 'The second option',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', sessionId: 'lv_abc123', questionId: 'lq_abc123', answer: '1' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'class.get_live_board',
    context: 'C4',
    summary:
      'The live lesson’s shared state, as every device reads it: the current question, how many answered, the counts (the teacher always; every device once revealed), a learner’s own answer; the teacher also sees each answer and who has not answered or joined. With since (the version a device has): unchanged and nothing more while nothing moved. pollMs says when to ask again.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, sessionId: SESSION_ID, since: int({ minimum: 0 }) }, ['tenantId', 'sessionId']),
    output: liveBoard,
    errors: [...errors],
    examples: [{ title: 'Anything new?', audience: 'learner', input: { tenantId: 'tn_abc123', sessionId: 'lv_abc123', since: 7 } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'class.end_live',
    context: 'C4',
    summary:
      'End the live lesson: its open question closes, no device joins or answers after; what was asked and answered stays. Ending it again changes nothing. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, sessionId: SESSION_ID }, ['tenantId', 'sessionId']),
    output: liveBoard,
    errors: [...errors],
    emits: ['LiveSessionEnded'],
    idempotent: true,
    examples: [{ title: 'End it', audience: 'teacher', input: { tenantId: 'tn_abc123', sessionId: 'lv_abc123' } }],
    runs: 'server',
  }),
  // ── attendance ────────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'class.record_attendance',
    context: 'C4',
    summary:
      'Mark who is present, late (with the minutes) or absent at a lesson of the class; the lesson by its id, or by when it starts (its sheet opens with the first marks, with a title and after how many minutes a check-in is late). A new mark replaces the learner’s earlier one. An absence a guardian excused reads as excused. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        ...LESSON_AT,
        title: text(L.maxLessonTitle),
        lateAfterMinutes: int({ minimum: 0, maximum: 240 }),
        marks: arr(markIn, { maxItems: 200 }),
      },
      ['tenantId', 'classId', 'marks'],
    ),
    output: obj({ lesson, marks: arr(markOut), summary }, ['lesson', 'marks', 'summary']),
    errors: [...errors],
    emits: ['AttendanceRecorded'],
    examples: [
      {
        title: 'Babis is absent',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          startsAt: '2027-01-11T08:15:00Z',
          marks: [{ learnerId: 'p_babis', mark: 'absent' }],
        },
      },
    ],
    nextActions: ['class.get_attendance', 'class.open_check_in'],
    runs: 'server',
  }),
  command({
    name: 'class.open_check_in',
    context: 'C4',
    summary: `Open a lesson's QR check-in for some minutes (1 to ${String(L.maxCheckInMinutes)}; 0 closes it): the board shows a code that changes every 30 seconds, and learners scan it to mark themselves present (late after the lesson's threshold). The lesson by its id or by when it starts (its sheet opens). A teacher of the class or a manager.`,
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        ...LESSON_AT,
        minutes: int({ minimum: 0, maximum: L.maxCheckInMinutes }),
        title: text(L.maxLessonTitle),
        lateAfterMinutes: int({ minimum: 0, maximum: 240 }),
      },
      ['tenantId', 'classId', 'minutes'],
    ),
    output: obj({ lesson, code: str({ pattern: QR_CODE_PATTERN }), payload: str(), changesAt: WHEN }, ['lesson']),
    errors: [...errors],
    emits: ['CheckInOpened'],
    examples: [
      {
        title: 'Check-in for ten minutes',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', lessonId: 'al_abc123', minutes: 10 },
      },
    ],
    nextActions: ['class.get_check_in_code'],
    runs: 'server',
  }),
  query({
    name: 'class.get_check_in_code',
    context: 'C4',
    summary:
      'The QR check-in code the board shows now, what the QR holds (payload), and when it changes; while the check-in is open. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, lessonId: LESSON_ID }, ['tenantId', 'classId', 'lessonId']),
    output: obj(
      { lessonId: LESSON_ID, open: bool(), code: str({ pattern: QR_CODE_PATTERN }), payload: str(), changesAt: WHEN, checkInUntil: WHEN },
      ['lessonId', 'open'],
    ),
    errors: [...errors],
    examples: [
      { title: 'The code now', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', lessonId: 'al_abc123' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'class.check_in_qr',
    context: 'C4',
    summary:
      'A learner checks in with the code of the QR on the board (the one shown now or just before): present, or late after the lesson’s threshold; it never overrides a teacher’s present or late. Checking in again changes nothing. A learner of the class.',
    audiences: ['learner'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, lessonId: LESSON_ID, code: str({ pattern: QR_CODE_PATTERN }) }, [
      'tenantId',
      'classId',
      'lessonId',
      'code',
    ]),
    output: markOut,
    errors: [...errors],
    emits: ['AttendanceRecorded'],
    idempotent: true,
    examples: [
      {
        title: 'Scan the board',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', lessonId: 'al_abc123', code: '9f86d081' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'class.excuse_absence',
    context: 'C4',
    summary: `Excuse a learner's absences from a class from one moment to another (${String(L.maxExcuseDays)} days at most): illness, an appointment, family or other, with a note if you like. Every absence in that span reads as excused, marked before or after; the marks themselves stay. A guardian of the learner, a teacher of the class or a manager.`,
    audiences: ['guardian', ...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        learnerId: PERSON,
        from: WHEN,
        to: WHEN,
        kind: oneOf([...EXCUSE_KINDS]),
        note: text(L.maxExcuseNote),
      },
      ['tenantId', 'classId', 'learnerId', 'from', 'to', 'kind'],
    ),
    output: obj({ excuse, excused: int({ minimum: 0 }) }, ['excuse', 'excused']),
    errors: [...errors],
    emits: ['AbsenceExcused'],
    examples: [
      {
        title: 'Ill on Monday',
        audience: 'guardian',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          learnerId: 'p_babis',
          from: '2027-01-11T00:00:00Z',
          to: '2027-01-12T00:00:00Z',
          kind: 'illness',
        },
      },
    ],
    nextActions: ['class.get_attendance'],
    runs: 'server',
  }),
  query({
    name: 'class.get_attendance',
    context: 'C4',
    summary:
      'Attendance: with lessonId, one lesson’s sheet (every learner of the class, marked or not); otherwise the class’s lessons from from to to (the last 30 days unless given) with a summary per learner and for the class (present, late, absent, excused, the share present). Its teachers, the managers and whoever oversees the class read it all; a learner their own; a guardian their child’s (with learnerId).',
    audiences: ['guardian', ...READERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, lessonId: LESSON_ID, learnerId: PERSON, from: WHEN, to: WHEN }, [
      'tenantId',
      'classId',
    ]),
    output: obj(
      {
        classId: CLASS_ID,
        from: WHEN,
        to: WHEN,
        lesson,
        lessons: arr(lesson),
        marks: arr(markOut),
        learners: arr(obj({ learnerId: PERSON, summary }, ['learnerId', 'summary'])),
        summary,
        excuses: arr(excuse),
      },
      ['classId', 'marks', 'summary'],
    ),
    errors: [...errors],
    examples: [{ title: 'This month in 2B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
];
