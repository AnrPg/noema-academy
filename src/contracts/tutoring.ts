/**
 * Private tutoring (plan T1-TUT, docs/adr/042), context C12: shared by the operations' schemas, the TutoringStore port
 * and its adapters, and the tutoring feature.
 *
 *  · A tutor (a teacher or a manager of the tenant) keeps clients: a learner of the tenant, and who pays, the learner or
 *    their guardian. Notes on a client are the tutor's own: nobody else reads them.
 *  · The tutor's weekly availability is wall-clock time in their time zone, so a lesson at 17:00 stays at 17:00 across a
 *    change to or from summer time. Free slots are worked out from it, the lesson's length, the pause between lessons,
 *    the notice the tutor wants and their bookings.
 *  · A booking holds a span of the tutor's time; the database refuses two confirmed bookings of one tutor that overlap
 *    (an exclusion constraint), whoever books and however close together.
 *  · Cancelling: free until the hours the tutor's policy names before the lesson; later, the booking is marked late and
 *    the policy's share of the lesson is charged (charges are recorded in a later part).
 */

export const CLIENT_ID_PATTERN = '^ct_[A-Za-z0-9_-]{6,64}$';
export const NOTE_ID_PATTERN = '^cn_[A-Za-z0-9_-]{6,64}$';
export const BOOKING_ID_PATTERN = '^bk_[A-Za-z0-9_-]{6,64}$';
export const MAX_CLIENT_NAME = 100;
export const MAX_NOTE = 5000;
export const MAX_RULES = 50;
/** the longest span find_slots looks at */
export const MAX_SLOT_DAYS = 62;
export const MAX_REASON = 500;
/** 'HH:MM', 00:00 to 24:00 */
export const WALL_TIME_PATTERN = '^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$';

/** Who pays for a client's lessons. */
export const PAYERS = ['learner', 'guardian'] as const;
export type Payer = (typeof PAYERS)[number];

export interface Client {
  readonly id: string;
  readonly tenantId: string;
  readonly tutorId: string;
  readonly learnerId: string;
  /** what the tutor calls them */
  readonly name: string;
  readonly payer: Payer;
  /** the guardian who pays (payer guardian), else null */
  readonly guardianId: string | null;
  readonly createdAt: number;
}

export interface ClientNote {
  readonly id: string;
  readonly tenantId: string;
  readonly clientId: string;
  readonly tutorId: string;
  readonly text: string;
  readonly writtenAt: number;
}

/** A weekly window: ISO weekday (1 Monday … 7 Sunday), from and to as wall-clock 'HH:MM' in the tutor's zone. */
export interface WeeklyRule {
  readonly day: number;
  readonly start: string;
  readonly end: string;
}

export interface Availability {
  readonly tenantId: string;
  readonly tutorId: string;
  /** IANA time zone, e.g. Europe/Athens */
  readonly timeZone: string;
  readonly rules: readonly WeeklyRule[];
  /** a lesson's length, and the pause the tutor keeps after one */
  readonly lessonMinutes: number;
  readonly bufferMinutes: number;
  /** the least notice before a lesson, and how far ahead learners may book */
  readonly noticeHours: number;
  readonly horizonDays: number;
  /** cancellation policy: free until this many hours before the lesson; later, this percent of it is charged */
  readonly freeCancelHours: number;
  readonly lateCancelPercent: number;
  readonly setAt: number;
}

export const BOOKING_STATUSES = ['confirmed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface Booking {
  readonly id: string;
  readonly tenantId: string;
  readonly tutorId: string;
  readonly clientId: string;
  readonly learnerId: string;
  /** epoch ms; the span is [startsAt, endsAt) */
  readonly startsAt: number;
  readonly endsAt: number;
  readonly status: BookingStatus;
  readonly bookedBy: string;
  readonly bookedAt: number;
  readonly cancelledBy: string | null;
  readonly cancelledAt: number | null;
  /** cancelled after the free time: the policy's share is charged */
  readonly late: boolean;
  /** the share of the lesson charged for a late cancelling, fixed by the policy when it was cancelled (0: none) */
  readonly chargePercent: number;
  readonly reason: string;
}

/**
 * A progress report of a tutor to a client (docs/adr/044): previewed first, a draft with its figures; then sent, once,
 * to the client's learner and a paying guardian. A sent report is never changed.
 */
export const REPORT_ID_PATTERN = '^rp_[A-Za-z0-9_-]{6,64}$';
export const MAX_REPORT_MESSAGE = 4000;
/** the longest period a report covers */
export const MAX_REPORT_DAYS = 366;
export const REPORT_STATUSES = ['draft', 'sent'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** A period's figures: lessons held, their minutes, cancellings (late ones among them), and balances per currency. */
export interface ReportFigures {
  readonly lessons: number;
  readonly minutes: number;
  readonly cancelled: number;
  readonly lateCancelled: number;
  readonly upcoming: number;
  readonly balances: readonly { readonly currency: string; readonly owed: number }[];
}

export interface ProgressReport {
  readonly id: string;
  readonly tenantId: string;
  readonly tutorId: string;
  readonly clientId: string;
  readonly learnerId: string;
  /** epoch ms; the period is [from, to) */
  readonly from: number;
  readonly to: number;
  readonly figures: ReportFigures;
  readonly message: string;
  readonly status: ReportStatus;
  /** who it was sent to */
  readonly recipients: readonly string[];
  readonly createdAt: number;
  readonly sentAt: number | null;
}
