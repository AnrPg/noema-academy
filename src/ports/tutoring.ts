/**
 * TutoringStore (plan T1-TUT, docs/adr/042): a tutor's clients and notes, availability and bookings. It runs inside a
 * tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts) and the triggers of cloud/sql/institutions/019_tutoring.sql decide what that person reads and
 * writes: a tutor their own clients, notes, availability and bookings; a client's learner and their guardian the
 * client and its bookings, never the notes; the tenant's managers everything but the notes.
 */
import type { Availability, Booking, Client, ClientNote, ProgressReport } from '../contracts/tutoring.ts';

export interface TutoringStore {
  /** A client of the tutor in the unit of work's name (refused otherwise; one per tutor and learner). */
  addClient(c: Client): Promise<void>;
  client(id: string): Promise<Client | null>;
  /** The clients of a tutor that the person may see, by name. */
  clients(tenantId: string, tutorId: string): Promise<readonly Client[]>;
  /** The person's own client records in the tenant: those whose learner they are or whose learner they are the guardian of,
   *  by name (never another's, even for a manager). */
  mine(tenantId: string): Promise<readonly Client[]>;
  addNote(n: ClientNote): Promise<void>;
  /** A client's notes, newest first: only the tutor's own. */
  notes(clientId: string): Promise<readonly ClientNote[]>;
  /** The tutor's own availability and policy, replaced whole. */
  setAvailability(a: Availability): Promise<void>;
  /** A tutor's availability (any member of the tenant reads it, to book), or null. */
  availability(tenantId: string, tutorId: string): Promise<Availability | null>;
  /** False when it overlaps a confirmed booking of the same tutor (the exclusion constraint); refused when not allowed. */
  book(b: Booking): Promise<boolean>;
  booking(id: string): Promise<Booking | null>;
  /** A tutor's confirmed bookings overlapping [from, to) that the person may see, by start; others' as busy spans only. */
  busy(tenantId: string, tutorId: string, from: number, to: number): Promise<readonly { startsAt: number; endsAt: number }[]>;
  /** The bookings the person may see of a tutor in [from, to), by start. */
  bookings(tenantId: string, tutorId: string, from: number, to: number): Promise<readonly Booking[]>;
  /** The bookings the person may see of these clients in [from, to), by start (at most 200 clients). */
  bookingsOf(clientIds: readonly string[], from: number, to: number): Promise<readonly Booking[]>;
  /** Each of these clients' next confirmed booking the person may see that ends after `after` (at most one per client,
   *  at most 200 clients), by client (R2-S2-16). */
  nextBookings(clientIds: readonly string[], after: number): Promise<readonly Booking[]>;
  /** These clients, as the person may see them, by name (R2-S2-16: a week's lessons name only their own clients). */
  clientsByIds(clientIds: readonly string[]): Promise<readonly Client[]>;
  /** Confirmed → cancelled, by the person, with the share charged as the policy says then (false: it was not confirmed,
   *  or they may not; the learner's side cancels only before the lesson starts). */
  cancel(id: string, at: number, late: boolean, chargePercent: number, reason: string): Promise<boolean>;
  /** A draft report of the tutor's own client (docs/adr/044; cloud/sql/institutions/021_reports.sql). */
  addReport(r: ProgressReport): Promise<void>;
  /** Removes the tutor's own drafts of a client for exactly this period (a new preview replaces them); how many. */
  dropDrafts(clientId: string, from: number, to: number): Promise<number>;
  report(id: string): Promise<ProgressReport | null>;
  /** A client's reports the person may read (drafts: the tutor's alone), newest first. */
  reports(clientId: string): Promise<readonly ProgressReport[]>;
  /** Draft → sent, by the tutor (false: it was sent already, or they may not). */
  sendReport(id: string, at: number, recipients: readonly string[]): Promise<boolean>;
}

/** The worker's reminders of lessons (docs/adr/044): those starting within `ahead` ms of `now`, once per booking, at
 *  most `limit`; the number of bookings reminded of. */
export interface LessonReminders {
  remind(now: number, ahead: number, limit: number): Promise<number>;
}
