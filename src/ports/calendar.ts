/**
 * CalendarFeedStore (plan L4-ICS, docs/adr/085): each person's calendar feed in a tenant. It runs inside a tenancy unit
 * of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts,
 * cloud/sql/institutions/049_calendar_feeds.sql) lets a person read and keep only their own feed, as an active member of
 * the tenant. A calendar app that fetches a feed is nobody: `use` answers it (inst.calendar_feed_use, security definer)
 * with the live feed of a token's hash, while its person is an active member and the tenant's switch `calendar` is on.
 * Memory: src/adapters/memory/calendar.ts; Postgres: src/adapters/postgres/calendar.ts. Contract:
 * src/ports/contract/calendar.contract.ts.
 */
import type { CalendarFeed } from '../contracts/calendar.ts';

export interface CalendarFeedStore {
  /** The person's own feed in the tenant, live or revoked (null: none). */
  feed(tenantId: string, personId: string): Promise<CalendarFeed | null>;
  /**
   * Keep the person's own feed: a new one (`expected` 0) or a change of the one at version `expected`; false: it moved on
   * (or the person may not). A new token hash is unique across every feed.
   */
  saveFeed(f: CalendarFeed, expected: number): Promise<boolean>;
  /**
   * The live feed whose token has this hash, while its person is an active member of its tenant and the tenant's switch
   * `calendar` is on (null otherwise); its lastReadAt is set to `at` when it is null or older than `markEveryMs`.
   */
  use(tokenHash: string, at: number, markEveryMs: number): Promise<CalendarFeed | null>;
}
