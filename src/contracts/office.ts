/**
 * Office hours, their bookings and the public profile of the staff (plan S1-OFF, docs/adr/086), contexts C11 and C12,
 * shared by the operations' schemas (catalog/office.ts), the OfficeStore port and its adapters, and the communication
 * and tutoring features.
 *
 *  · Office hours: a member of the staff's weekly windows, as wall-clock times on their own clock (src/features/tutoring/
 *    domain/zone.ts, T1-TUT), each cut into slots of a length, each slot for a number of people (capacity), at a place —
 *    a room of the school (S1-HIER's resources) or a link to a video call in an outside app (the app hosts no video).
 *    Exceptions take a day (or part of one) off. The school's calendar is kept (S1-HIER): no slot on a holiday or on a day
 *    that is not a school day, and, when the calendar has terms, none outside them.
 *  · A booking holds a place in one slot for one person (the attendee): a learner for themselves, a guardian for
 *    themselves or for a ward of theirs, a member of the staff for themselves. Who may book whom follows the rules of the
 *    school's conversations (TH1-COMM, docs/adr/082): what may not be written may not be booked. A booking of a learner
 *    under 18 is read by their guardians as their conversations with staff are, unless a guardian opted out.
 *    The database refuses a person two bookings at once and a one-person slot two people (exclusion constraints, as the
 *    rooms' reservations), and more people than a slot takes (a check under a lock).
 *  · The public profile of a member of the staff: their name and role, and only the parts they switch on, each for an
 *    audience: the school (its staff and learners), the families too (its guardians), or anyone with the profile's link.
 *    Nothing is shown until they switch it on, except their name and role to the school; a personal e-mail address or
 *    phone number never, unless they switch it on themselves. Contact goes through the app's conversations.
 */

export const OFFICE_BOOKING_ID_PATTERN = '^ob_[A-Za-z0-9_-]{6,64}$';
/** a profile's link: who has it reads the parts the person made public */
export const PROFILE_TOKEN_PATTERN = '^pp_[A-Za-z0-9_-]{16,64}$';

export const OFFICE_LIMITS = Object.freeze({
  /** weekly windows per person */
  maxWindows: 40,
  /** a slot's length, in minutes */
  minSlotMinutes: 5,
  maxSlotMinutes: 240,
  maxCapacity: 50,
  maxExceptions: 200,
  /** how far ahead a learner may book (days), and the least notice (hours) */
  maxHorizonDays: 180,
  maxNoticeHours: 14 * 24,
  /** what the person booking writes about the meeting */
  maxNote: 500,
  maxReason: 500,
  /** the longest span list_bookings reads */
  maxRangeDays: 92,
  /** a reminder goes this long before (the worker, docs/adr/086) */
  remindAheadMs: 24 * 3600_000,
  /** profile parts */
  maxName: 120,
  maxTitle: 120,
  maxBio: 2000,
  maxItems: 20,
  maxItem: 200,
  maxEmail: 254,
  maxPhone: 32,
  maxPhoto: 500,
});

/** Where a slot is held: a room of the school, or a video call in an outside app (an https link). */
export const PLACE_KINDS = ['room', 'video'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface OfficePlace {
  readonly kind: PlaceKind;
  /** a room (kind room): a resource of S1-HIER */
  readonly resourceId: string | null;
  /** the call's address (kind video): only its bookers and the person read it */
  readonly url: string | null;
}

/** A weekly window: ISO weekday, wall-clock start and end, cut into slots of `slotMinutes` for `capacity` people each. */
export interface OfficeWindow {
  readonly day: number;
  readonly start: string;
  readonly end: string;
  readonly slotMinutes: number;
  readonly capacity: number;
  readonly place: OfficePlace;
}

/** A day off (start and end null: the whole day), or part of it, as wall-clock times. */
export interface OfficeException {
  readonly on: string;
  readonly start: string | null;
  readonly end: string | null;
}

export interface OfficeHours {
  readonly tenantId: string;
  readonly staffId: string;
  /** the unit whose calendar holds (and every unit above it); null: the school's root */
  readonly unitId: string | null;
  /** IANA time zone of the windows */
  readonly timeZone: string;
  readonly windows: readonly OfficeWindow[];
  readonly exceptions: readonly OfficeException[];
  /** the least notice before a slot, and how far ahead it may be booked */
  readonly noticeHours: number;
  readonly horizonDays: number;
  readonly publishedAt: number;
  readonly revision: number;
}

export const OFFICE_BOOKING_STATUSES = ['confirmed', 'cancelled'] as const;
export type OfficeBookingStatus = (typeof OFFICE_BOOKING_STATUSES)[number];

/** Why a booking ended: cancelled by someone, moved to another slot, or its slot was taken away. */
export const CANCEL_CAUSES = ['cancelled', 'rescheduled', 'withdrawn'] as const;
export type CancelCause = (typeof CANCEL_CAUSES)[number];

export interface OfficeBooking {
  readonly id: string;
  readonly tenantId: string;
  readonly staffId: string;
  /** who comes */
  readonly attendeeId: string;
  /** who booked: the attendee, or a guardian of theirs */
  readonly bookedBy: string;
  /** the attendee when a learner under 18 (their guardians read it unless they opted out), else null */
  readonly minorId: string | null;
  /** epoch ms, [startsAt, endsAt) */
  readonly startsAt: number;
  readonly endsAt: number;
  /** the slot's capacity when it was booked */
  readonly capacity: number;
  readonly place: OfficePlace;
  readonly note: string;
  readonly status: OfficeBookingStatus;
  readonly bookedAt: number;
  readonly cancelledBy: string | null;
  readonly cancelledAt: number | null;
  readonly cause: CancelCause | null;
  readonly reason: string;
  /** the booking it replaced, or the one that replaced it (reschedule) */
  readonly rescheduledFrom: string | null;
  readonly rescheduledTo: string | null;
}

/** How many confirmed bookings each span of a person's slots holds (no names: every member reads it, to book). */
export interface SlotLoad {
  readonly startsAt: number;
  readonly endsAt: number;
  readonly taken: number;
}

/* ── the public profile ─────────────────────────────────────────────────────────────────────────────────────────── */

/** Who sees a part: nobody but the person, the school (staff and learners), the families too (guardians), anyone with the link. */
export const PROFILE_LEVELS = ['off', 'school', 'families', 'public'] as const;
export type ProfileLevel = (typeof PROFILE_LEVELS)[number];
/** the audiences of a preview */
export const PROFILE_AUDIENCES = ['school', 'families', 'public'] as const;
export type ProfileAudience = (typeof PROFILE_AUDIENCES)[number];

/**
 * The parts of a profile. The base (A): name, role, photo, subjects, bio, office hours, contact through the app, and a
 * personal e-mail and phone that stay off until switched on. Enriched (B): qualifications, languages, classes this term.
 */
export const PROFILE_PARTS = [
  'name',
  'role',
  'photo',
  'subjects',
  'bio',
  'officeHours',
  'contact',
  'email',
  'phone',
  'qualifications',
  'languages',
  'classes',
] as const;
export type ProfilePart = (typeof PROFILE_PARTS)[number];

/** Every part off except the name and the role, which the school sees. */
export const DEFAULT_PROFILE_LEVELS: Readonly<Record<ProfilePart, ProfileLevel>> = Object.freeze({
  name: 'school',
  role: 'school',
  photo: 'off',
  subjects: 'off',
  bio: 'off',
  officeHours: 'off',
  contact: 'off',
  email: 'off',
  phone: 'off',
  qualifications: 'off',
  languages: 'off',
  classes: 'off',
});

/** What a part holds as published (officeHours and contact are read live, and hold nothing). */
export interface ProfileValues {
  readonly name: string;
  /** the person's roles in the tenant when published, and a title of their own (e.g. Head of Mathematics) */
  readonly role: { readonly roles: readonly string[]; readonly title: string | null };
  readonly photo: string | null;
  readonly subjects: readonly string[];
  readonly bio: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly qualifications: readonly string[];
  /** BCP 47 tags */
  readonly languages: readonly string[];
  /** the classes they teach, when published (`term`: the open term's name, if one is) */
  readonly classes: { readonly term: string | null; readonly list: readonly { readonly classId: string; readonly title: string }[] };
}

export interface StaffProfile {
  readonly tenantId: string;
  readonly personId: string;
  readonly levels: Readonly<Record<ProfilePart, ProfileLevel>>;
  readonly values: ProfileValues;
  /** the link's token while a part is public, else null */
  readonly token: string | null;
  readonly publishedAt: number;
  readonly revision: number;
}

/** One part as the database lets others read it (one row per part shown to someone). */
export interface ProfilePartRow {
  readonly tenantId: string;
  readonly personId: string;
  readonly part: ProfilePart;
  readonly level: Exclude<ProfileLevel, 'off'>;
  readonly value: unknown;
}

/**
 * Why a change or a booking is refused (input.constraint, params.rule): each has its words in i18n/inst-comm
 * (inst.comm.office.problem.<rule>).
 */
export const OFFICE_RULES = [
  // office hours
  'not_staff',
  'time_zone',
  'window_day',
  'window_span',
  'window_overlap',
  'window_slot',
  'place_room',
  'place_video',
  'exception_day',
  'exception_span',
  'unit_unknown',
  // bookings
  'no_office_hours',
  'not_offered',
  'full',
  'clash',
  'in_past',
  'too_soon',
  'too_far',
  'not_guardian',
  'contact',
  'not_confirmed',
  'started',
  'span',
  'erasing',
  // the profile
  'part_value',
  'name_level',
  'photo',
  'email',
  'phone',
  'language',
  'no_profile',
] as const;
export type OfficeRule = (typeof OFFICE_RULES)[number];

/** Why a slot of the week grid may not be booked (words inst.comm.office.closed.<why>). */
export const SLOT_STATES = ['open', 'full', 'past', 'notice', 'horizon', 'mine'] as const;
export type SlotState = (typeof SLOT_STATES)[number];
/** Why a day of the week grid has no slot (words inst.comm.office.day.<why>). */
export const DAY_CLOSURES = ['holiday', 'not_school_day', 'outside_term', 'exception'] as const;
export type DayClosure = (typeof DAY_CLOSURES)[number];
