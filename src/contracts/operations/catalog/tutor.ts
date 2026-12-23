/**
 * Private tutoring, part 1 (plan T1-TUT, docs/adr/042), context C12, on the server (noema-api): a tutor's clients and
 * notes, availability and cancellation policy, free slots, bookings and cancelling. A tutor's own acts are not served
 * to agents; finding free slots is.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  BOOKING_ID_PATTERN,
  CLIENT_ID_PATTERN,
  MAX_CLIENT_NAME,
  MAX_NOTE,
  MAX_REASON,
  MAX_RULES,
  NOTE_ID_PATTERN,
  PAYERS,
  WALL_TIME_PATTERN,
} from '../../tutoring.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const CLIENT_ID = str({ pattern: CLIENT_ID_PATTERN });
const BOOKING_ID = str({ pattern: BOOKING_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const ZONE = str({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_+/-]+$' });
const WALL = str({ pattern: WALL_TIME_PATTERN });

const client = obj(
  {
    id: CLIENT_ID,
    tenantId: TENANT_ID,
    tutorId: PERSON,
    learnerId: PERSON,
    name: str({ minLength: 1, maxLength: MAX_CLIENT_NAME }),
    payer: oneOf(PAYERS),
    guardianId: PERSON,
    createdAt: WHEN,
  },
  ['id', 'tenantId', 'tutorId', 'learnerId', 'name', 'payer', 'createdAt'],
);
const note = obj(
  { id: str({ pattern: NOTE_ID_PATTERN }), clientId: CLIENT_ID, text: str({ minLength: 1, maxLength: MAX_NOTE }), writtenAt: WHEN },
  ['id', 'clientId', 'text', 'writtenAt'],
);
const rule = obj({ day: int({ minimum: 1, maximum: 7 }), start: WALL, end: WALL }, ['day', 'start', 'end']);
const POLICY = {
  lessonMinutes: int({ minimum: 15, maximum: 240 }),
  bufferMinutes: int({ minimum: 0, maximum: 120 }),
  noticeHours: int({ minimum: 0, maximum: 168 }),
  horizonDays: int({ minimum: 1, maximum: 365 }),
  freeCancelHours: int({ minimum: 0, maximum: 168 }),
  lateCancelPercent: int({ minimum: 0, maximum: 100 }),
};
const availability = obj(
  { tenantId: TENANT_ID, tutorId: PERSON, timeZone: ZONE, rules: arr(rule, { maxItems: MAX_RULES }), ...POLICY, setAt: WHEN },
  ['tenantId', 'tutorId', 'timeZone', 'rules', ...Object.keys(POLICY), 'setAt'],
);
const slot = obj({ startsAt: WHEN, endsAt: WHEN }, ['startsAt', 'endsAt']);
const BOOKING_PROPS = {
  id: BOOKING_ID,
  tenantId: TENANT_ID,
  tutorId: PERSON,
  clientId: CLIENT_ID,
  learnerId: PERSON,
  startsAt: WHEN,
  endsAt: WHEN,
  status: oneOf(['confirmed', 'cancelled']),
  bookedBy: PERSON,
  bookedAt: WHEN,
  cancelledBy: PERSON,
  cancelledAt: WHEN,
  late: bool(),
  reason: str({ maxLength: MAX_REASON }),
};
const BOOKING_REQUIRED = [
  'id',
  'tenantId',
  'tutorId',
  'clientId',
  'learnerId',
  'startsAt',
  'endsAt',
  'status',
  'bookedBy',
  'bookedAt',
  'late',
];
const booking = obj(BOOKING_PROPS, BOOKING_REQUIRED);

export const TUTOR_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'tutor.add_client',
    context: 'C12',
    summary:
      'A client of yours, as a tutor (a teacher or a manager of the tenant): a learner of the tenant, the name you call them, and who pays, the learner or their guardian. Once per learner.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        learnerId: PERSON,
        name: str({ minLength: 1, maxLength: MAX_CLIENT_NAME }),
        payer: oneOf(PAYERS),
        guardianId: PERSON,
      },
      ['tenantId', 'learnerId', 'name'],
    ),
    output: client,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ClientAdded'],
    nextActions: ['tutor.book', 'tutor.note'],
    examples: [
      {
        title: 'Ana, paid by her mother',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', learnerId: 'u_ana', name: 'Ana', payer: 'guardian', guardianId: 'u_maria' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'tutor.get_client',
    context: 'C12',
    summary:
      'A client, with its coming bookings, and your notes when you are its tutor; without a client, your clients as a tutor. The client’s learner and their guardian read it too, never the notes.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID }, ['tenantId']),
    output: obj({ client, clients: arr(client), notes: arr(note), bookings: arr(booking) }, []),
    errors: ['state.not_found'],
    examples: [{ title: 'My clients', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'tutor.note',
    context: 'C12',
    summary: 'A note on a client of yours. Only you read your notes.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID, text: str({ minLength: 1, maxLength: MAX_NOTE }) }, [
      'tenantId',
      'clientId',
      'text',
    ]),
    output: note,
    errors: ['state.not_found'],
    emits: ['ClientNoteAdded'],
    examples: [
      { title: 'After the lesson', audience: 'teacher', input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', text: 'Fractions next.' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.set_availability',
    context: 'C12',
    summary:
      'Your weekly hours as a tutor, as wall-clock times in your time zone (a 17:00 lesson stays at 17:00 when summer time starts or ends), the lesson’s length, the pause after it, the least notice, how far ahead learners book, and your cancellation policy: free until so many hours before, later this percent of the lesson is charged. Replaces the earlier one.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, timeZone: ZONE, rules: arr(rule, { maxItems: MAX_RULES }), ...POLICY }, [
      'tenantId',
      'timeZone',
      'rules',
      'lessonMinutes',
    ]),
    output: availability,
    errors: ['input.constraint', 'state.not_found'],
    emits: ['TutorAvailabilitySet'],
    idempotent: true,
    nextActions: ['tutor.find_slots'],
    examples: [
      {
        title: 'Weekday afternoons, 60-minute lessons',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          timeZone: 'Europe/Athens',
          rules: [
            { day: 1, start: '16:00', end: '20:00' },
            { day: 3, start: '16:00', end: '20:00' },
          ],
          lessonMinutes: 60,
          bufferMinutes: 10,
          noticeHours: 12,
          freeCancelHours: 24,
          lateCancelPercent: 50,
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'tutor.find_slots',
    context: 'C12',
    summary: `A tutor’s free slots between two times (at most ${String(62)} days), worked out from their weekly hours in their time zone, the lesson’s length and pause, their notice and horizon, and their bookings. Any member of the tenant.`,
    audiences: ['teacher', 'admin', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, tutorId: PERSON, from: WHEN, to: WHEN }, ['tenantId', 'tutorId', 'from', 'to']),
    output: obj({ tutorId: PERSON, timeZone: ZONE, lessonMinutes: int(), slots: arr(slot) }, [
      'tutorId',
      'timeZone',
      'lessonMinutes',
      'slots',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tutor.book'],
    examples: [
      {
        title: 'Next week',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', tutorId: 'u_tutor', from: '2027-01-11T00:00:00Z', to: '2027-01-18T00:00:00Z' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.book',
    context: 'C12',
    summary:
      'Book a lesson of a client: its tutor at any time, the client’s learner or their guardian at a free slot. Two bookings of the same tutor never overlap: the second is refused, however close together they come.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID, startsAt: WHEN, minutes: int({ minimum: 15, maximum: 240 }) }, [
      'tenantId',
      'clientId',
      'startsAt',
    ]),
    output: booking,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['BookingConfirmed'],
    nextActions: ['tutor.cancel'],
    examples: [
      {
        title: 'Monday at five',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', startsAt: '2027-01-11T15:00:00Z' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.cancel',
    context: 'C12',
    summary:
      'Cancel a booking: its tutor, its learner or their guardian. When the learner’s side cancels after the free time of the tutor’s policy, it is late and the policy’s share of the lesson is charged; a tutor’s cancelling is never late.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, bookingId: BOOKING_ID, reason: str({ maxLength: MAX_REASON }) }, ['tenantId', 'bookingId']),
    output: obj({ ...BOOKING_PROPS, chargePercent: int({ minimum: 0, maximum: 100 }), already: bool() }, [
      ...BOOKING_REQUIRED,
      'chargePercent',
      'already',
    ]),
    errors: ['state.not_found'],
    emits: ['BookingCancelled'],
    idempotent: true,
    examples: [{ title: 'Ill today', audience: 'learner', input: { tenantId: 'tn_abc123', bookingId: 'bk_abc123', reason: 'Ill' } }],
    runs: 'server',
  }),
];
