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
  MAX_REPORT_MESSAGE,
  REPORT_ID_PATTERN,
  REPORT_STATUSES,
} from '../../tutoring.ts';
import {
  CHARGE_FOR,
  CURRENCY_PATTERN,
  ENTRY_KINDS,
  LEDGER_ID_PATTERN,
  MAX_AMOUNT,
  MAX_DESCRIPTION,
  MAX_PACKAGE_LESSONS,
  MAX_REFERENCE,
  PACKAGE_ID_PATTERN,
  PAYMENT_METHODS,
} from '../../payments.ts';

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
  chargePercent: int({ minimum: 0, maximum: 100 }),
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
const myClient = obj(
  {
    id: CLIENT_ID,
    tenantId: TENANT_ID,
    tutorId: PERSON,
    learnerId: PERSON,
    name: str({ minLength: 1, maxLength: MAX_CLIENT_NAME }),
    payer: oneOf(PAYERS),
    guardianId: PERSON,
    createdAt: WHEN,
    nextBooking: booking,
  },
  ['id', 'tenantId', 'tutorId', 'learnerId', 'name', 'payer', 'createdAt'],
);

const AMOUNT = int({ minimum: 0, maximum: MAX_AMOUNT });
const PAID = int({ minimum: 1, maximum: MAX_AMOUNT });
const CURRENCY = str({ pattern: CURRENCY_PATTERN });
const DESCRIPTION = str({ maxLength: MAX_DESCRIPTION });
const ENTRY_ID = str({ pattern: LEDGER_ID_PATTERN });
const PACKAGE_ID = str({ pattern: PACKAGE_ID_PATTERN });
const ENTRY_PROPS = {
  id: ENTRY_ID,
  clientId: CLIENT_ID,
  kind: oneOf(ENTRY_KINDS),
  category: oneOf([...CHARGE_FOR, ...PAYMENT_METHODS]),
  amount: AMOUNT,
  currency: CURRENCY,
  bookingId: BOOKING_ID,
  packageId: PACKAGE_ID,
  paymentId: ENTRY_ID,
  provider: str({ minLength: 1, maxLength: 40 }),
  providerRef: str({ maxLength: MAX_REFERENCE }),
  description: DESCRIPTION,
  recordedBy: PERSON,
  recordedAt: WHEN,
};
const ENTRY_REQUIRED = ['id', 'clientId', 'kind', 'category', 'amount', 'currency', 'provider', 'recordedBy', 'recordedAt'];
const entry = obj(ENTRY_PROPS, ENTRY_REQUIRED);
const lessonPackage = obj(
  {
    id: PACKAGE_ID,
    clientId: CLIENT_ID,
    lessons: int({ minimum: 1, maximum: MAX_PACKAGE_LESSONS }),
    left: int({ minimum: 0, maximum: MAX_PACKAGE_LESSONS }),
    amount: AMOUNT,
    currency: CURRENCY,
    boughtAt: WHEN,
    expiresAt: WHEN,
  },
  ['id', 'clientId', 'lessons', 'left', 'amount', 'currency', 'boughtAt'],
);
const balance = obj({ currency: CURRENCY, charged: int(), paid: int(), refunded: int(), owed: int() }, [
  'currency',
  'charged',
  'paid',
  'refunded',
  'owed',
]);
const REPORT_ID = str({ pattern: REPORT_ID_PATTERN });
const figures = obj(
  {
    lessons: int({ minimum: 0 }),
    minutes: int({ minimum: 0 }),
    cancelled: int({ minimum: 0 }),
    lateCancelled: int({ minimum: 0 }),
    upcoming: int({ minimum: 0 }),
    balances: arr(obj({ currency: CURRENCY, owed: int() }, ['currency', 'owed'])),
  },
  ['lessons', 'minutes', 'cancelled', 'lateCancelled', 'upcoming', 'balances'],
);
const report = obj(
  {
    id: REPORT_ID,
    tenantId: TENANT_ID,
    tutorId: PERSON,
    clientId: CLIENT_ID,
    from: WHEN,
    to: WHEN,
    figures,
    message: str({ maxLength: MAX_REPORT_MESSAGE }),
    status: oneOf(REPORT_STATUSES),
    recipients: arr(PERSON),
    createdAt: WHEN,
    sentAt: WHEN,
  },
  ['id', 'tenantId', 'tutorId', 'clientId', 'from', 'to', 'figures', 'status', 'createdAt'],
);
const moved = obj({ status: oneOf(['settled', 'pending']), entry, providerRef: str({ maxLength: MAX_REFERENCE }) }, ['status']);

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
  query({
    name: 'tutor.list_my_clients',
    context: 'C12',
    summary:
      'Your own private lessons in the tenant, as a learner or as a guardian: each client record whose learner you are or are the guardian of, with its tutor and its next lesson. Never the tutor’s notes.',
    audiences: ['learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ items: arr(myClient, { maxItems: 200 }) }, ['items']),
    errors: ['state.not_found'],
    nextActions: ['tutor.get_client', 'tutor.find_slots', 'tutor.cancel'],
    examples: [{ title: 'My lessons', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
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
    name: 'tutor.get_availability',
    context: 'C12',
    summary:
      'A tutor’s weekly hours and cancellation policy as saved (yours, without a tutor): any member of the tenant reads them. When none are saved yet (`saved` false), the tenant’s settings give the lesson’s length, the free time to cancel and the time zone, with no window. `defaults` always holds the policy and time zone a new week starts from (from the tenant’s settings), saved or not.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, tutorId: PERSON }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        tutorId: PERSON,
        timeZone: ZONE,
        rules: arr(rule, { maxItems: MAX_RULES }),
        ...POLICY,
        setAt: WHEN,
        saved: bool(),
        defaults: obj({ timeZone: ZONE, ...POLICY }, ['timeZone', ...Object.keys(POLICY)]),
      },
      ['tenantId', 'tutorId', 'timeZone', 'rules', ...Object.keys(POLICY), 'saved', 'defaults'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tutor.set_availability'],
    examples: [{ title: 'My hours', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tutor.list_bookings',
    context: 'C12',
    summary: `Your lessons as a tutor between two times (at most ${String(62)} days), confirmed and cancelled, each with its client’s name: one read for a week of your calendar.`,
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, from: WHEN, to: WHEN }, ['tenantId', 'from', 'to']),
    output: obj(
      { items: arr(obj({ ...BOOKING_PROPS, clientName: str({ minLength: 1, maxLength: MAX_CLIENT_NAME }) }, BOOKING_REQUIRED)) },
      ['items'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tutor.cancel', 'tutor.record_charge'],
    examples: [
      {
        title: 'This week',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', from: '2027-01-11T00:00:00Z', to: '2027-01-18T00:00:00Z' },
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
      'Cancel a booking: its tutor, its learner or their guardian. When the learner’s side cancels after the free time of the tutor’s policy, it is late and the policy’s share of the lesson is charged, as the policy says at that moment; a tutor’s cancelling is never late. Once the lesson has started, only its tutor cancels it.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, bookingId: BOOKING_ID, reason: str({ maxLength: MAX_REASON }) }, ['tenantId', 'bookingId']),
    output: obj({ ...BOOKING_PROPS, chargePercent: int({ minimum: 0, maximum: 100 }), already: bool() }, [
      ...BOOKING_REQUIRED,
      'chargePercent',
      'already',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['BookingCancelled'],
    idempotent: true,
    examples: [{ title: 'Ill today', audience: 'learner', input: { tenantId: 'tn_abc123', bookingId: 'bk_abc123', reason: 'Ill' } }],
    runs: 'server',
  }),
  command({
    name: 'tutor.record_charge',
    context: 'C12',
    summary:
      'Charge a client of yours, as their tutor: a lesson (its booking; with no amount, the package that expires first covers it), a late cancelling (its booking cancelled late; with no amount, your policy’s share of the lesson’s price), or something else. Amounts are whole minor units (cents) with the currency. A booking is charged once; nothing is changed later, a mistake is put right by a payment or a refund.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        clientId: CLIENT_ID,
        for: oneOf(['lesson', 'late_cancel', 'other']),
        bookingId: BOOKING_ID,
        amount: AMOUNT,
        currency: CURRENCY,
        lessonPrice: AMOUNT,
        description: DESCRIPTION,
      },
      ['tenantId', 'clientId', 'for'],
    ),
    output: obj({ ...ENTRY_PROPS, packageLeft: int({ minimum: 0, maximum: MAX_PACKAGE_LESSONS }) }, ENTRY_REQUIRED),
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['ChargeRecorded'],
    nextActions: ['tutor.get_balance', 'tutor.record_payment'],
    examples: [
      {
        title: 'Monday’s lesson, 25 euros',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', for: 'lesson', bookingId: 'bk_abc123', amount: 2500, currency: 'EUR' },
      },
      {
        title: 'A lesson of the package',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', for: 'lesson', bookingId: 'bk_abc123' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.add_package',
    context: 'C12',
    summary:
      'Sell a client of yours a package of lessons at one price (charged now), with an optional expiry. Each lesson charged without an amount then uses up one of them.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        clientId: CLIENT_ID,
        lessons: int({ minimum: 1, maximum: MAX_PACKAGE_LESSONS }),
        amount: AMOUNT,
        currency: CURRENCY,
        expiresAt: WHEN,
      },
      ['tenantId', 'clientId', 'lessons', 'amount', 'currency'],
    ),
    output: obj({ package: lessonPackage, charge: entry }, ['package', 'charge']),
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['ChargeRecorded'],
    nextActions: ['tutor.record_payment'],
    examples: [
      {
        title: 'Ten lessons for 220 euros',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', lessons: 10, amount: 22000, currency: 'EUR' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.record_payment',
    context: 'C12',
    summary:
      'A payment from a client of yours, through a payment provider: `manual` (the default) records money you received yourself, in cash, by bank transfer or on your own card terminal. Settled, it is in the ledger; pending, the provider will confirm it later.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        clientId: CLIENT_ID,
        amount: PAID,
        currency: CURRENCY,
        method: oneOf(PAYMENT_METHODS),
        provider: str({ minLength: 1, maxLength: 40 }),
        reference: str({ maxLength: MAX_REFERENCE }),
        description: DESCRIPTION,
      },
      ['tenantId', 'clientId', 'amount', 'currency', 'method'],
    ),
    output: moved,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['PaymentRecorded', 'PaymentPending'],
    nextActions: ['tutor.get_balance', 'tutor.refund'],
    examples: [
      {
        title: '50 euros in cash',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', amount: 5000, currency: 'EUR', method: 'cash' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.refund',
    context: 'C12',
    summary:
      'Give back a payment of a client of yours, all that is left of it or a part, through the provider that took it. Never more than was paid.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID, paymentId: ENTRY_ID, amount: PAID, description: DESCRIPTION }, [
      'tenantId',
      'clientId',
      'paymentId',
    ]),
    output: moved,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['RefundRecorded', 'PaymentPending'],
    nextActions: ['tutor.get_balance'],
    examples: [
      {
        title: '20 euros back',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', clientId: 'ct_abc123', paymentId: 'le_abc123', amount: 2000 },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'tutor.get_balance',
    context: 'C12',
    summary:
      'A client’s balance with their tutor, per currency (charged, paid, refunded and owed; owed below zero is credit), their lesson packages with the lessons left, and every entry of the ledger, oldest first. The tutor, the client’s learner, a paying guardian and the tenant’s managers read it.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID }, ['tenantId', 'clientId']),
    output: obj({ clientId: CLIENT_ID, balances: arr(balance), packages: arr(lessonPackage), entries: arr(entry) }, [
      'clientId',
      'balances',
      'packages',
      'entries',
    ]),
    errors: ['state.not_found'],
    examples: [{ title: 'What Ana owes', audience: 'guardian', input: { tenantId: 'tn_abc123', clientId: 'ct_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'tutor.preview_progress_report',
    context: 'C12',
    summary:
      'Preview a progress report to a client of yours, as their tutor: the period’s lessons held and their minutes, cancellings (late ones among them), lessons still to come and what is owed, with your message. It is kept as a draft that only you read; send it with tutor.send_progress_report.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID, from: WHEN, to: WHEN, message: str({ maxLength: MAX_REPORT_MESSAGE }) }, [
      'tenantId',
      'clientId',
      'from',
      'to',
    ]),
    output: report,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['ReportPreviewed'],
    nextActions: ['tutor.send_progress_report'],
    examples: [
      {
        title: 'December, with a word to the parents',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          clientId: 'ct_abc123',
          from: '2027-12-01T00:00:00Z',
          to: '2028-01-01T00:00:00Z',
          message: 'Fractions are much better now.',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tutor.send_progress_report',
    context: 'C12',
    summary:
      'Send a report you previewed, as it is, to the client’s learner and the guardian who pays: they are notified and read it in the app. Sent once and never changed. Refused when the lessons or the money it describes changed since the preview: preview it again.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, reportId: REPORT_ID }, ['tenantId', 'reportId']),
    output: report,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['ReportSent'],
    examples: [{ title: 'Send it', audience: 'teacher', input: { tenantId: 'tn_abc123', reportId: 'rp_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tutor.get_report',
    context: 'C12',
    summary:
      'A progress report, or a client’s reports, newest first. The tutor reads their drafts too; the client’s learner, their guardian and the tenant’s managers read the sent ones.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, reportId: REPORT_ID, clientId: CLIENT_ID }, ['tenantId']),
    output: obj({ report, reports: arr(report) }, []),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'The reports on Ana', audience: 'guardian', input: { tenantId: 'tn_abc123', clientId: 'ct_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tutor.get_calendar',
    context: 'C12',
    summary:
      'An iCalendar (.ics) file of lessons, to import into a calendar: with a client, that client’s lessons (its tutor, its learner, a guardian, a manager); without, your own lessons as a tutor, each named by its client. Each event is named by `title` when given (in your own words). From 30 days back to 180 ahead unless given, at most 366 days.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, clientId: CLIENT_ID, from: WHEN, to: WHEN, title: str({ minLength: 1, maxLength: 200 }) }, [
      'tenantId',
    ]),
    output: obj({ events: int({ minimum: 0 }), ics: str() }, ['events', 'ics']),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'My lessons', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
];
