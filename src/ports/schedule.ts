/**
 * ScheduleStore (plan D1-SYL, docs/adr/080): a class's syllabus (its Roadmaps with their dated steps), its publication
 * schedule, its timetable and the meetings that timetable gives. It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and
 * cloud/sql/institutions/046_schedule.sql decide: a class's members read its syllabus and schedule, its teachers and the
 * tenant's managers change them; every member of the tenant sees when a meeting is held (as when a room is taken);
 * a teacher and a class are never in two active meetings at once (exclusion constraints); a cancelled meeting gives its
 * room back (its reservation is cancelled with it). A write the rules refuse throws.
 * Memory: src/adapters/memory/schedule.ts; Postgres: src/adapters/postgres/schedule.ts. Contract:
 * src/ports/contract/schedule.contract.ts.
 */
import type { ContentRelease, Meeting, Syllabus, Timetable } from '../contracts/schedule.ts';

export interface MeetingQuery {
  /** the meetings of these classes */
  readonly classIds?: readonly string[];
  /** taught by this person */
  readonly teacherId?: string;
  /** held in these rooms */
  readonly resourceIds?: readonly string[];
}

export interface ScheduleStore {
  /* ── the syllabus ── */
  syllabus(tenantId: string, classId: string, roadmapId: string): Promise<Syllabus | null>;
  /** The class's syllabi, by Roadmap id. */
  syllabi(tenantId: string, classId: string): Promise<readonly Syllabus[]>;
  /**
   * Keep a syllabus at revision `expected` (0: a new one; its Roadmap must be attached to the class); false: it moved on
   * or the person may not change it.
   */
  saveSyllabus(s: Syllabus, expected: number): Promise<boolean>;

  /* ── the publication schedule ── */
  /** The class's releases, by the instant they open. */
  releases(tenantId: string, classId: string): Promise<readonly ContentRelease[]>;
  /** Keep a release (replacing the one of the same Roadmap and step). */
  saveRelease(r: ContentRelease): Promise<void>;
  /** Take a release away; false: there was none (or the person may not). */
  dropRelease(tenantId: string, classId: string, roadmapId: string, stepId: string | null): Promise<boolean>;

  /* ── the timetable ── */
  timetable(tenantId: string, classId: string): Promise<Timetable | null>;
  /** Keep a timetable at revision `expected` (0: the first); false: it moved on or the person may not. */
  saveTimetable(t: Timetable, expected: number): Promise<boolean>;
  /** Keep a meeting; false when its teacher or its class is in another active meeting then (nothing kept). */
  addMeeting(m: Meeting): Promise<boolean>;
  /**
   * Cancel the class's active meetings that start at `from` or later, as `by` at `at`, and give their rooms back (their
   * reservations are cancelled with them). Returns the meetings as they were.
   */
  cancelMeetings(tenantId: string, classId: string, from: number, by: string, at: number): Promise<readonly Meeting[]>;
  /** The active meetings matching `q` (every given part) that overlap [from, to), by start. */
  meetings(tenantId: string, q: MeetingQuery, from: number, to: number): Promise<readonly Meeting[]>;
}
