/**
 * Office hours, their bookings and the staff's public profiles (plan S1-OFF, docs/adr/088), contexts C11 and C12, on the
 * server (noema-api). The tenant's switch `office` (docs/adr/016) governs them: off, they are refused with the reason
 * switched_off, a profile's link shows nothing, and the data stays. None is served to agents over MCP: bookings are made
 * by people, and a profile shows what its person chose.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { RESOURCE_ID_PATTERN, UNIT_ID_PATTERN, DAY_PATTERN } from '../../school.ts';
import { WALL_TIME_PATTERN } from '../../tutoring.ts';
import {
  CANCEL_CAUSES,
  DAY_CLOSURES,
  OFFICE_BOOKING_ID_PATTERN,
  OFFICE_BOOKING_STATUSES,
  OFFICE_LIMITS as L,
  PLACE_KINDS,
  PROFILE_AUDIENCES,
  PROFILE_LEVELS,
  PROFILE_PARTS,
  PROFILE_TOKEN_PATTERN,
  SLOT_STATES,
} from '../../office.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const RESOURCE_ID = str({ pattern: RESOURCE_ID_PATTERN });
const BOOKING_ID = str({ pattern: OFFICE_BOOKING_ID_PATTERN });
const TOKEN = str({ pattern: PROFILE_TOKEN_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DATE = str({ pattern: DAY_PATTERN });
const WALL = str({ pattern: WALL_TIME_PATTERN });
const REVISION = int({ minimum: 1 });
const STAFF = ['admin', 'teacher'] as const;
const EVERYONE = ['admin', 'teacher', 'learner', 'guardian'] as const;
const text = (max: number): ReturnType<typeof str> => str({ minLength: 1, maxLength: max, pattern: '\\S' });

const place = obj(
  {
    kind: oneOf([...PLACE_KINDS]),
    resourceId: RESOURCE_ID,
    /** the room's name (kind room), as the school calls it */
    roomName: str(),
    /** the call's address (kind video): shown to the person and to those who booked */
    url: str({ maxLength: 2000 }),
  },
  ['kind'],
);
const window = obj(
  {
    day: int({ minimum: 1, maximum: 7 }),
    start: WALL,
    end: WALL,
    slotMinutes: int({ minimum: L.minSlotMinutes, maximum: L.maxSlotMinutes }),
    capacity: int({ minimum: 1, maximum: L.maxCapacity }),
    place,
  },
  ['day', 'start', 'end', 'slotMinutes', 'capacity', 'place'],
);
const exception = obj({ on: DATE, start: WALL, end: WALL }, ['on']);
const officeHours = obj(
  {
    tenantId: TENANT_ID,
    staffId: PERSON,
    unitId: UNIT_ID,
    timeZone: str(),
    windows: arr(window),
    exceptions: arr(exception),
    noticeHours: int({ minimum: 0 }),
    horizonDays: int({ minimum: 1 }),
    publishedAt: WHEN,
    revision: REVISION,
  },
  ['tenantId', 'staffId', 'timeZone', 'windows', 'exceptions', 'noticeHours', 'horizonDays', 'publishedAt', 'revision'],
);
const booking = obj(
  {
    id: BOOKING_ID,
    tenantId: TENANT_ID,
    staffId: PERSON,
    attendeeId: PERSON,
    bookedBy: PERSON,
    /** the person reads it as a guardian of the learner under 18 it is for */
    watching: bool(),
    startsAt: WHEN,
    endsAt: WHEN,
    capacity: int({ minimum: 1 }),
    place,
    note: str(),
    status: oneOf([...OFFICE_BOOKING_STATUSES]),
    bookedAt: WHEN,
    cancelledBy: PERSON,
    cancelledAt: WHEN,
    cause: oneOf([...CANCEL_CAUSES]),
    reason: str(),
    rescheduledFrom: BOOKING_ID,
    rescheduledTo: BOOKING_ID,
  },
  ['id', 'tenantId', 'staffId', 'attendeeId', 'bookedBy', 'watching', 'startsAt', 'endsAt', 'capacity', 'place', 'status', 'bookedAt'],
);
const slot = obj(
  {
    startsAt: WHEN,
    endsAt: WHEN,
    capacity: int({ minimum: 1 }),
    taken: int({ minimum: 0 }),
    left: int({ minimum: 0 }),
    state: oneOf([...SLOT_STATES]),
    place,
    /** the person's own booking of it (state mine) */
    bookingId: BOOKING_ID,
  },
  ['startsAt', 'endsAt', 'capacity', 'taken', 'left', 'state', 'place'],
);
const day = obj({ date: DATE, weekday: int({ minimum: 1, maximum: 7 }), closed: oneOf([...DAY_CLOSURES]), slots: arr(slot) }, [
  'date',
  'weekday',
  'slots',
]);
const level = oneOf([...PROFILE_LEVELS]);
const levels = obj(Object.fromEntries(PROFILE_PARTS.map(p => [p, level])), []);
const profileView = open(
  'The parts the reader may see, by name: name, role {roles, title}, photo, subjects, bio, officeHours (true: read it with comm.get_office_hours; through a link, the days and times), contact (true: write through comm.send_message), email, phone, qualifications, languages, classes {term, list}.',
);
const errors = ['state.not_found', 'input.constraint'] as const;

export const OFFICE_OPERATIONS: readonly OperationDescriptor[] = [
  // ── office hours ───────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'comm.publish_office_hours',
    context: 'C11',
    summary:
      'Publish your office hours (a member of the staff): weekly windows on your clock, each cut into slots of a length for a number of people, in a room of the school or behind a link to a video call in an outside app; days off; the notice you want and how far ahead people may book. The school’s calendar holds (no slot on holidays, on days that are not school days, or outside its terms). A booking whose slot is gone is cancelled and its people told. Replaces what you published (give the revision you read).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        timeZone: str({ minLength: 1, maxLength: 64 }),
        windows: arr(
          obj(
            {
              day: int({ minimum: 1, maximum: 7 }),
              start: WALL,
              end: WALL,
              slotMinutes: int({ minimum: L.minSlotMinutes, maximum: L.maxSlotMinutes }),
              capacity: int({ minimum: 1, maximum: L.maxCapacity }),
              place: obj({ kind: oneOf([...PLACE_KINDS]), resourceId: RESOURCE_ID, url: str({ minLength: 8, maxLength: 2000 }) }, ['kind']),
            },
            ['day', 'start', 'end', 'slotMinutes', 'place'],
          ),
          { maxItems: L.maxWindows },
        ),
        exceptions: arr(exception, { maxItems: L.maxExceptions }),
        noticeHours: int({ minimum: 0, maximum: L.maxNoticeHours }),
        horizonDays: int({ minimum: 1, maximum: L.maxHorizonDays }),
        revision: REVISION,
      },
      ['tenantId', 'windows'],
    ),
    output: obj({ officeHours, withdrawn: arr(BOOKING_ID) }, ['officeHours', 'withdrawn']),
    errors: [...errors, 'state.stale_revision'],
    emits: ['OfficeHoursPublished', 'SlotCancelled'],
    idempotent: true,
    expectedRevision: true,
    examples: [
      {
        title: 'Tuesday afternoons in room 12, 15 minutes each',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          timeZone: 'Europe/Athens',
          windows: [
            { day: 2, start: '14:00', end: '16:00', slotMinutes: 15, capacity: 1, place: { kind: 'room', resourceId: 'rs_room012' } },
          ],
          noticeHours: 12,
        },
      },
    ],
    nextActions: ['comm.find_slots'],
    runs: 'server',
  }),
  query({
    name: 'comm.get_office_hours',
    context: 'C11',
    summary:
      'A member of the staff’s office hours (yours without staffId): their windows, days off, notice and horizon. Links to video calls are shown only to the person; others see them on their bookings.',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, staffId: PERSON }, ['tenantId']),
    output: officeHours,
    errors: ['state.not_found'],
    examples: [
      { title: 'When does the maths teacher see families?', audience: 'guardian', input: { tenantId: 'tn_abc123', staffId: 'p_teacher1' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'comm.find_slots',
    context: 'C11',
    summary:
      'The week grid of a member of the staff’s office hours: each day of the week that holds `date` (the school’s week), with why it is closed (holiday, not a school day, outside the term, a day off) or its slots — how many places each has left and whether you may book it (open, full, past, within the notice, beyond the horizon, or yours already).',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, staffId: PERSON, date: DATE }, ['tenantId', 'staffId']),
    output: obj({ staffId: PERSON, timeZone: str(), weekStart: DATE, days: arr(day, { minItems: 7, maxItems: 7 }) }, [
      'staffId',
      'timeZone',
      'weekStart',
      'days',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'This week', audience: 'learner', input: { tenantId: 'tn_abc123', staffId: 'p_teacher1', date: '2027-01-12' } }],
    nextActions: ['comm.book_slot'],
    runs: 'server',
  }),
  // ── bookings ───────────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'comm.book_slot',
    context: 'C11',
    summary:
      'Book a slot of a member of the staff’s office hours: for yourself, or as a guardian for a ward of yours (forId). Who may book whom follows the school’s rules for conversations (for a learner under 18, also their guardians’); a learner’s guardians see the booking unless they opted out. One place in a slot; never two bookings of yours at once.',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, staffId: PERSON, startsAt: WHEN, endsAt: WHEN, forId: PERSON, note: str({ maxLength: L.maxNote }) }, [
      'tenantId',
      'staffId',
      'startsAt',
      'endsAt',
    ]),
    output: booking,
    errors: [...errors],
    emits: ['SlotBooked'],
    idempotent: false,
    examples: [
      {
        title: 'A parent books the maths teacher for their child',
        audience: 'guardian',
        input: {
          tenantId: 'tn_abc123',
          staffId: 'p_teacher1',
          startsAt: '2027-01-12T14:00:00+02:00',
          endsAt: '2027-01-12T14:15:00+02:00',
          forId: 'p_child1',
          note: 'The test on fractions',
        },
      },
    ],
    nextActions: ['comm.list_bookings'],
    runs: 'server',
  }),
  command({
    name: 'comm.cancel_slot',
    context: 'C11',
    summary:
      'Cancel a booking before it starts: its member of the staff (any time), the person it is for, whoever booked it, or a guardian of theirs. The other side is told. A booking already cancelled is refused (not_confirmed).',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, bookingId: BOOKING_ID, reason: str({ maxLength: L.maxReason }) }, ['tenantId', 'bookingId']),
    output: booking,
    errors: [...errors],
    emits: ['SlotCancelled'],
    idempotent: false,
    examples: [{ title: 'We cannot come', audience: 'guardian', input: { tenantId: 'tn_abc123', bookingId: 'ob_abc12345' } }],
    runs: 'server',
  }),
  command({
    name: 'comm.reschedule_slot',
    context: 'C11',
    summary:
      'Move a booking to another slot of the same office hours, in one step: the new slot is booked and the old one given back, or nothing changes.',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, bookingId: BOOKING_ID, startsAt: WHEN, endsAt: WHEN }, [
      'tenantId',
      'bookingId',
      'startsAt',
      'endsAt',
    ]),
    output: obj({ booking, replaced: booking }, ['booking', 'replaced']),
    errors: [...errors],
    emits: ['SlotRescheduled'],
    idempotent: false,
    examples: [
      {
        title: 'Half an hour later',
        audience: 'learner',
        input: {
          tenantId: 'tn_abc123',
          bookingId: 'ob_abc12345',
          startsAt: '2027-01-12T14:30:00+02:00',
          endsAt: '2027-01-12T14:45:00+02:00',
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'comm.list_bookings',
    context: 'C11',
    summary:
      'Bookings of office hours you may read that overlap a span (at most 92 days): yours as the member of the staff, the person it is for or the one who booked, and — as a guardian — your ward’s, unless you opted out of reading their conversations. A manager reads a staff member’s (staffId).',
    audiences: [...EVERYONE],
    input: obj({ tenantId: TENANT_ID, from: WHEN, to: WHEN, staffId: PERSON, cancelled: bool() }, ['tenantId', 'from', 'to']),
    output: obj({ bookings: arr(booking) }, ['bookings']),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      { title: 'My week', audience: 'teacher', input: { tenantId: 'tn_abc123', from: '2027-01-11T00:00:00Z', to: '2027-01-18T00:00:00Z' } },
    ],
    runs: 'server',
  }),
  // ── the public profile ─────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'tutor.publish_profile',
    context: 'C12',
    summary:
      'Set your public profile (a member of the staff): each part’s value and who sees it — off, the school (staff and learners), the families too, or anyone with the profile’s link. Everything is off until you switch it on, except your name and role, which the school sees; a personal e-mail or phone only if you switch it on (contact otherwise goes through the app). Parts: name, role (title), photo, subjects, bio, officeHours, contact, email, phone, qualifications, languages, classes (those you teach now, refreshed on every publish). resetLink makes a new link. What you leave out stays as it was.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        levels,
        name: text(L.maxName),
        title: str({ maxLength: L.maxTitle }),
        photo: str({ maxLength: L.maxPhoto }),
        subjects: arr(text(L.maxItem), { maxItems: L.maxItems }),
        bio: str({ maxLength: L.maxBio }),
        email: str({ maxLength: L.maxEmail }),
        phone: str({ maxLength: L.maxPhone }),
        qualifications: arr(text(L.maxItem), { maxItems: L.maxItems }),
        languages: arr(str({ maxLength: 35 }), { maxItems: L.maxItems }),
        resetLink: bool(),
        revision: REVISION,
      },
      ['tenantId'],
    ),
    output: obj(
      {
        tenantId: TENANT_ID,
        personId: PERSON,
        levels,
        values: open('Every part’s value as you set it (also those that are off).'),
        link: TOKEN,
        preview: obj({ school: profileView, families: profileView, public: profileView }, ['school', 'families', 'public']),
        publishedAt: WHEN,
        revision: REVISION,
      },
      ['tenantId', 'personId', 'levels', 'values', 'preview', 'publishedAt', 'revision'],
    ),
    errors: [...errors, 'state.stale_revision'],
    emits: ['ProfilePublished'],
    idempotent: true,
    expectedRevision: true,
    examples: [
      {
        title: 'Show families my subjects and office hours',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          subjects: ['Mathematics'],
          levels: { subjects: 'families', officeHours: 'families', contact: 'families' },
        },
      },
    ],
    nextActions: ['tutor.get_public_profile'],
    runs: 'server',
  }),
  query({
    name: 'tutor.get_public_profile',
    context: 'C12',
    anonymous: true,
    summary:
      'A member of the staff’s public profile: in the school (tenantId and personId), the parts you may see; through its link (token), before anyone is signed in, its public parts. For your own, `as` previews what an audience sees (school, families, public). Your own also comes with `own`: every part’s level and value, the link and the revision a change names.',
    audiences: ['public', ...EVERYONE],
    input: obj({ tenantId: TENANT_ID, personId: PERSON, token: TOKEN, as: oneOf([...PROFILE_AUDIENCES]) }, []),
    output: obj(
      {
        tenantId: TENANT_ID,
        personId: PERSON,
        audience: oneOf([...PROFILE_AUDIENCES]),
        profile: profileView,
        /** one's own profile: what tutor.publish_profile answers, without its previews */
        own: obj({ levels, values: open('Every part’s value as you set it (also those that are off).'), link: TOKEN, revision: REVISION }, [
          'levels',
          'values',
          'revision',
        ]),
      },
      ['personId', 'audience', 'profile'],
    ),
    errors: ['state.not_found'],
    examples: [
      { title: 'The maths teacher', audience: 'guardian', input: { tenantId: 'tn_abc123', personId: 'p_teacher1' } },
      { title: 'Through the link', audience: 'public', input: { token: 'pp_abcdefghijklmnop' } },
    ],
    runs: 'server',
  }),
];
