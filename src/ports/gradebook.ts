/**
 * GradebookStore (plan G1-BOOK, docs/adr/045): a class's gradebook, a tenant's own scales and grade entries. It runs
 * inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES
 * in src/contracts/authz.ts) and the triggers of cloud/sql/institutions/022_gradebook.sql decide: a class's teachers
 * and the tenant's managers set the gradebook and record entries; the class's members read the gradebook; a learner and
 * their guardian read the learner's entries. Entries are never changed or deleted.
 */
import type { GradeEntry, Gradebook, Scale } from '../contracts/gradebook.ts';

export interface GradebookStore {
  /** Set a class's gradebook, replacing it (its lock never moves back). */
  setBook(b: Gradebook): Promise<void>;
  book(tenantId: string, classId: string): Promise<Gradebook | null>;
  addScale(s: Scale): Promise<void>;
  /** A tenant's own scale (built-in scales are the domain's). */
  scale(id: string): Promise<Scale | null>;
  scales(tenantId: string): Promise<readonly Scale[]>;
  /** Record an entry (a correction replaces one entry of the same learner, class and category, once, with a reason; an
   *  entry dated before the lock needs a reason). */
  record(e: GradeEntry): Promise<void>;
  /** A class's entries the person may read (of one learner, or all), oldest first. */
  entries(classId: string, learnerId: string | null): Promise<readonly GradeEntry[]>;
  /** A learner's entries in every class of the tenant that the person may read (the learner, their guardian, the
   *  classes' teachers, a manager), by class, oldest first. */
  entriesOf(tenantId: string, learnerId: string): Promise<readonly GradeEntry[]>;
  /**
   * A learner's entries in the classes named, for their record (a transcript, a degree audit; inst.record_grades): for
   * the learner, their guardian and the office, its staff included (RECORD_GRADE_READERS); nobody else reads any. By
   * class, oldest first.
   */
  recordEntries(tenantId: string, learnerId: string, classIds: readonly string[]): Promise<readonly GradeEntry[]>;
}
