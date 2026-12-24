/**
 * ClassInsightStore (plan LX-CLASS part 1, docs/adr/047): what the class picture is worked out from (the answers the
 * class's learners share with it, docs/adr/018) and the reteaching lessons its teachers plan. It runs inside a tenancy
 * unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts) and the trigger of cloud/sql/institutions/024_class_insight.sql decide: the shared answers are
 * read as the share contracts let them be; a class's teachers and the tenant's managers plan reteaching lessons, in
 * their own name, for the class's learners only, and read them. A plan is never changed.
 */
import type { Reteach } from '../contracts/insight.ts';
import type { SharedEvent } from '../contracts/share.ts';

export interface ClassAnswersQuery {
  /** a subject, or the prefix of a Roadmap's subjects (as share terms name them) */
  readonly subject: string | null;
  /** epoch ms: answers stamped from then on */
  readonly from: number | null;
  /** epoch ms: answers stamped before then (exclusive); none: up to now */
  readonly to?: number | null;
  /** the most rows: the newest are kept */
  readonly limit: number;
}

export interface ClassInsightStore {
  /** The answers (answer.given, raw and daily totals) shared with a class that the person may read, oldest first. */
  answers(tenantId: string, classId: string, q: ClassAnswersQuery): Promise<readonly SharedEvent[]>;
  /** Plan a lesson to teach again (each learner named must be enrolled in the class as a learner). */
  addReteach(r: Reteach): Promise<void>;
  /** A class's planned lessons the person may read, newest first. */
  reteaches(tenantId: string, classId: string, limit: number): Promise<readonly Reteach[]>;
}
