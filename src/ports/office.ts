/**
 * OfficeStore (plan S1-OFF, docs/adr/086): a member of the staff's office hours and the bookings of their slots, and
 * the public profiles of the staff. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named
 * there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and cloud/sql/institutions/052_office_hours.sql
 * decide:
 *  · every member reads a person's office hours (to book); a member of the staff writes their own;
 *  · a booking is read by its staff member, its attendee, whoever booked it, the tenant's managers and, for a learner
 *    under 18, their guardians who did not opt out of reading the ward's conversations (TH1-COMM, guardianSees); it is
 *    made in one's own name for oneself or a ward, and cancelled by its staff member, attendee, booker or a guardian of
 *    the attendee;
 *  · the database refuses a person two confirmed bookings at once and a one-person slot two people (exclusion
 *    constraints), and a slot more people than it takes (a check under a lock per staff member);
 *  · a profile's settings are the person's alone; its published parts are read by the audience each was published for
 *    (the school: staff and learners; the families: every member); anyone with its link reads its public parts through
 *    one answer of the database (inst.office_public_profile), as nobody.
 * OfficeReminders is the worker's: a reminder before each confirmed booking, once.
 * Memory: src/adapters/memory/office.ts; Postgres: src/adapters/postgres/office.ts. Contract:
 * src/ports/contract/office.contract.ts.
 */
import type { PairFacts } from '../contracts/messaging.ts';
import type { CancelCause, OfficeBooking, OfficeHours, ProfilePartRow, SlotLoad, StaffProfile } from '../contracts/office.ts';

export interface BookingQuery {
  /** epoch ms: the bookings that overlap [from, to) */
  readonly from: number;
  readonly to: number;
  /** only those of this staff member */
  readonly staffId?: string;
  /** only those this person is in: as the staff member, the attendee or the one who booked (L4-ICS: a person's feed) */
  readonly personId?: string;
  /** cancelled ones too */
  readonly cancelled?: boolean;
}

/** What booking answers: booked; the slot is full; the attendee has another booking then. */
export type BookOutcome = 'booked' | 'full' | 'clash';

/** A profile read through its link: its public parts, and its person's office hours when those are public. */
export interface PublicProfile {
  readonly tenantId: string;
  readonly personId: string;
  readonly parts: readonly ProfilePartRow[];
  readonly officeHours: OfficeHours | null;
}

export interface OfficeStore {
  /* ── office hours ────────────────────────────────────────────────────────────────────────────────────────────── */
  /** A person's office hours (any member reads them), or null. */
  officeHours(tenantId: string, staffId: string): Promise<OfficeHours | null>;
  /** Save the person's own, at revision `expected` (0: none yet); false: moved on, or not theirs. */
  saveOfficeHours(h: OfficeHours, expected: number): Promise<boolean>;
  /** How many confirmed bookings each span of a staff member's overlapping [from, to) holds (no names). */
  load(tenantId: string, staffId: string, from: number, to: number): Promise<readonly SlotLoad[]>;

  /* ── bookings ────────────────────────────────────────────────────────────────────────────────────────────────── */
  /** Keep a confirmed booking: refused (throws) when the person may not make it; 'full' or 'clash' as the database says. */
  book(b: OfficeBooking): Promise<BookOutcome>;
  booking(tenantId: string, id: string): Promise<OfficeBooking | null>;
  /** The bookings the person may read that overlap [from, to), by start. */
  bookings(tenantId: string, q: BookingQuery): Promise<readonly OfficeBooking[]>;
  /** Confirmed → cancelled, by the person; null: not confirmed, or not theirs to cancel. */
  cancel(
    tenantId: string,
    id: string,
    c: { readonly at: number; readonly cause: CancelCause; readonly reason: string; readonly rescheduledTo: string | null },
  ): Promise<OfficeBooking | null>;
  /**
   * What the rules of the school's conversations need to know about a ward of the person and a member of the staff, as
   * if the ward asked (MessagingStore.pairFacts with the ward as `me`); answered only to a guardian of the ward (else throws).
   */
  wardFacts(tenantId: string, wardId: string, staffId: string, today: string): Promise<PairFacts>;

  /* ── profiles ────────────────────────────────────────────────────────────────────────────────────────────────── */
  /** The person's own profile and its settings, or null. */
  profile(tenantId: string): Promise<StaffProfile | null>;
  /** Save the person's own profile at revision `expected` (0: none yet) and replace its published parts; false: moved on. */
  saveProfile(p: StaffProfile, parts: readonly ProfilePartRow[], expected: number): Promise<boolean>;
  /** A person's published parts that the person asking may read. */
  profileParts(tenantId: string, personId: string): Promise<readonly ProfilePartRow[]>;
  /** A profile through its link (asked as nobody): null when no part is public or the tenant switched `office` off. */
  publicProfile(token: string): Promise<PublicProfile | null>;
}

export interface OfficeReminders {
  /** Remind of the confirmed bookings that start within `ahead` ms of `now`, once each, at most `limit`; how many. */
  remind(now: number, ahead: number, limit: number): Promise<number>;
}
