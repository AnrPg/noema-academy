/**
 * WellbeingStore (plan S1-LRS, docs/adr/097): a school's wellbeing thresholds, its wellbeing alerts and their history. It
 * runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts) and cloud/sql/institutions/060_lrs_wellbeing.sql decide: an alert and its history are read and
 * written only by a counsellor or a wellbeing alert reviewer whose role (given in a unit) reaches the learner — never a
 * manager, a teacher, the learner, the family; an invitation to talk is the counsellor's alone. The answers that read past
 * row-level security (the learners within reach, their facts, the counsellors and the people to invite) are security
 * definer functions that answer only to whom the role reaches, and only the minimum: the times of hand-ins and the marks of
 * attendance, never the work or a note.
 * Memory: src/adapters/memory/wellbeing.ts; Postgres: src/adapters/postgres/wellbeing.ts. Contract:
 * src/ports/contract/wellbeing.contract.ts.
 */
import type { AlertReview, AlertStatus, WellbeingAlert, WellbeingFacts, WellbeingRules } from '../contracts/wellbeing.ts';

export interface WellbeingStore {
  /** The school's thresholds (null: none set, the defaults hold). */
  rules(tenantId: string): Promise<WellbeingRules | null>;
  /** Keep them at revision `expected` (0: new); false: moved on, or not allowed. */
  saveRules(r: WellbeingRules, expected: number): Promise<boolean>;
  /** The learners the person's wellbeing role reaches (running enrolments at or below its unit), sorted. */
  reach(tenantId: string): Promise<readonly string[]>;
  /** What a scan reads of these learners in [from, to): the times of hand-ins and the attendance marks (excused too). */
  facts(tenantId: string, learnerIds: readonly string[], from: number, to: number): Promise<readonly WellbeingFacts[]>;
  /** An alert (null: none, or not the person's to read). */
  alert(tenantId: string, id: string): Promise<WellbeingAlert | null>;
  /** The alerts the person may read, newest change first (filtered by learner and status). */
  alerts(
    tenantId: string,
    o: { readonly learnerId?: string; readonly statuses?: readonly AlertStatus[]; readonly limit: number },
  ): Promise<readonly WellbeingAlert[]>;
  /** Keep an alert at revision `expected` (0: a new one); false: moved on, or not allowed. */
  saveAlert(a: WellbeingAlert, expected: number): Promise<boolean>;
  /** An alert's history, oldest first. */
  reviews(tenantId: string, alertId: string): Promise<readonly AlertReview[]>;
  /** Add a step to the history (refused unless the person's role allows it). */
  addReview(r: AlertReview): Promise<void>;
  /** The counsellors whose role reaches the learner (answered only to whom a wellbeing role reaches the learner), sorted. */
  counsellors(tenantId: string, learnerId: string): Promise<readonly string[]>;
  /**
   * The people a counsellor may invite to talk about the learner: the learner, their guardians, or the teachers of the
   * classes they are in now (answered only to a counsellor whose role reaches the learner), sorted.
   */
  contacts(tenantId: string, learnerId: string, who: 'learner' | 'guardians' | 'teachers'): Promise<readonly string[]>;
  /**
   * Who is told when a wellbeing role of `personId` is given or ended in the unit (phase-4 review S1-01): the tenant's other
   * counsellors (active members holding the role in any unit), else its owners and admins (phase-4 review S1-R2-07; but
   * that person); answered only to whom may give or end roles in the unit, sorted.
   */
  roleWatchers(tenantId: string, unitId: string, personId: string): Promise<readonly string[]>;
}
