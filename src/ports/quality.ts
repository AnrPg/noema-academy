/**
 * Content quality from mistakes (plan LX-QUAL, docs/adr/048). Two ports over cloud/sql/institutions/025_quality.sql:
 *
 *  · ItemStatsStore runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level
 *    security (TABLE_POLICIES in src/contracts/authz.ts) lets a class's teachers read their class's statistics and the
 *    tenant's managers every class's and the tenant's own. Nobody writes them but the worker.
 *  · ItemStatsWork is the worker's: the scopes with answers it has not read yet (or marked to be worked out again), their
 *    shared answers, the analysis kept now, and saving a new one with its DistractorFlagged events in one transaction.
 *    Its functions are refused to a person.
 */
import type { CloudEvent } from '../contracts/events/cloudevents.ts';
import type { ItemStat, ItemStatsScope, SharedAnswer } from '../contracts/quality.ts';

/** A class (classId) or the whole tenant (classId null), one subject. */
export interface StatsScopeRef {
  readonly tenantId: string;
  readonly classId: string | null;
  readonly subject: string;
}

export interface ItemStatsStore {
  /** The scope's latest analysis (null: none yet, or not the person's to read). */
  scope(ref: StatsScopeRef): Promise<ItemStatsScope | null>;
  /** Its exercises, as the person may read them, by exercise id. */
  items(ref: StatsScopeRef): Promise<readonly ItemStat[]>;
  /** The scopes of a class (or of the whole tenant) the person may read, by subject. */
  scopes(tenantId: string, classId: string | null): Promise<readonly ItemStatsScope[]>;
  /** The exercises voided in a class's (or the whole tenant's) analyses the person may read, in one read; only the
   *  subject's when one is given (R2-S2-08). By subject, then exercise. */
  voided(
    tenantId: string,
    classId: string | null,
    subject: string | null,
  ): Promise<readonly { readonly subject: string; readonly item: string }[]>;
}

export interface ItemStatsWork {
  /** Scopes with shared answers newer than their analysis, or marked to be worked out again; oldest first. */
  due(limit: number): Promise<readonly StatsScopeRef[]>;
  /** The scope's shared answers (raw answer.given events), in the log's order, and the newest one's arrival. */
  answers(ref: StatsScopeRef): Promise<{ readonly answers: readonly SharedAnswer[]; readonly through: number }>;
  /** The analysis kept now. */
  current(ref: StatsScopeRef): Promise<readonly ItemStat[]>;
  /** Replace the scope's analysis and append the events, in one transaction. */
  save(scope: ItemStatsScope, items: readonly ItemStat[], events: readonly CloudEvent[]): Promise<void>;
}
