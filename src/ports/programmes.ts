/**
 * ProgrammeStore (plan U1-PROG, docs/adr/093): a tenant's course catalogue, its programmes and who is admitted to them,
 * the classes offered as sections of a course, the settings of registration, and registering in a section. It runs
 * inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) decides what that person reads and writes.
 *
 * Registering, waiting for a seat and dropping run in the database's own functions (cloud/sql/institutions/
 * 057_programmes.sql: inst.enrol_in_section, inst.join_section_waitlist, inst.drop_section), since a learner registers
 * themselves and may not write enrolments: the section's row is locked, the seats are counted under the lock, and the
 * enrolment is written or refused in one go, so two learners for the last seat never both get it. An adapter without a
 * database keeps the same rules in code.
 *
 * `progress` is the read port U1-GRAD builds on: a learner's programmes, every course enrolment the asker may see, the
 * courses completed and the ECTS earned.
 */
import type { Application, Enrolment, EnrolmentChange } from '../contracts/enrolment.ts';
import type {
  Course,
  CourseSection,
  Programme,
  ProgrammeMember,
  ProgrammeProgress,
  RegistrationSetting,
  SectionOffering,
} from '../contracts/programmes.ts';

/** a write of the catalogue: kept, the revision moved on (or the asker may not), or the code is another's */
export type CatalogueWrite = 'ok' | 'stale' | 'code_taken';

export interface RegisterResult {
  /**
   * enrolled; full (no seat under the lock: the places taken, and those others wait for, S1-08); already (a running
   * enrolment in this class); refused (not the asker's)
   */
  readonly status: 'enrolled' | 'full' | 'already' | 'refused';
  /** the seats taken, counted under the lock (before this enrolment) */
  readonly taken: number;
}

export interface ProgrammeStore {
  /** Keep a course: new (`expected` 0) or at revision `expected`. */
  saveCourse(c: Course, expected: number): Promise<CatalogueWrite>;
  /** The tenant's courses (those named, or all), by code. */
  courses(tenantId: string, ids?: readonly string[]): Promise<readonly Course[]>;
  saveProgramme(p: Programme, expected: number): Promise<CatalogueWrite>;
  programmes(tenantId: string, ids?: readonly string[]): Promise<readonly Programme[]>;
  /** Admit a learner to a programme (already: they are in it now). */
  admit(m: ProgrammeMember): Promise<'admitted' | 'already'>;
  /** A learner's programmes, as the asker may see them, oldest first. */
  members(tenantId: string, personId: string): Promise<readonly ProgrammeMember[]>;
  /** The programmes of these learners, as members() for each, in one read (phase-5 review S1-10). */
  membersOf(tenantId: string, personIds: readonly string[]): Promise<readonly ProgrammeMember[]>;
  /**
   * A programme's learners, every admission (running or ended) the asker may see, by the day admitted, then person: the
   * cohort a quality-assurance pack counts (U1-QA, docs/adr/106).
   */
  cohort(tenantId: string, programmeId: string): Promise<readonly ProgrammeMember[]>;
  /** Keep a section: new (`expected` 0) or at revision `expected` (false: stale, or not the asker's). */
  saveSection(s: CourseSection, expected: number): Promise<boolean>;
  /** The tenant's sections (of those classes, or of that course, or all). */
  sections(
    tenantId: string,
    filter?: { readonly classIds?: readonly string[]; readonly courseId?: string },
  ): Promise<readonly CourseSection[]>;
  /** The settings of registration kept for the tenant, its programmes and sections. */
  settings(tenantId: string): Promise<readonly RegistrationSetting[]>;
  /** Keep one (a value null takes the assignment away). */
  putSetting(s: RegistrationSetting): Promise<void>;
  /**
   * Register: under the section's row lock, count its seats and write the enrolment `e` (a learner's, active, in the
   * section's class) if fewer than `capacity` are taken. The asker is the learner themselves, or may manage enrolments
   * where the class counts.
   */
  enrolInSection(e: Enrolment, capacity: number): Promise<RegisterResult>;
  /**
   * Take the learner's registrations one at a time until the unit of work ends (phase-5 review S1-21): called before
   * their running courses are read, so two registrations at once cannot both pass the term's ECTS limit or take two
   * sections of one course (inst.lock_registrations).
   */
  lockRegistrations(tenantId: string, personId: string): Promise<void>;
  /** Join the section's waitlist: the registration application `a` (the asker is its learner). */
  joinWaitlist(a: Application): Promise<'waitlisted' | 'already' | 'refused'>;
  /** Drop a section: the enrolment ends `dropped` at revision `expected`, with its line of history (false: stale, or not allowed). */
  dropSection(e: Enrolment, expected: number, change: EnrolmentChange): Promise<boolean>;
  /**
   * What any active member of the tenant reads of these sections to choose one (docs/adr/103): the class's title, its
   * weekly slots and who teaches it (inst.section_offerings, security definer: a learner not in the class yet reads only
   * this). A class that is no section is left out; a caller who is no active member reads nothing.
   */
  offerings(tenantId: string, classIds: readonly string[]): Promise<readonly SectionOffering[]>;
  /** The learner enrolments (running or ended) in these sections' classes, as the asker may see them (the office: all). */
  registrations(tenantId: string, classIds: readonly string[]): Promise<readonly Enrolment[]>;
  /** What a learner has done, as the asker may see it (the read port of U1-GRAD). */
  progress(tenantId: string, personId: string): Promise<ProgrammeProgress>;
}
