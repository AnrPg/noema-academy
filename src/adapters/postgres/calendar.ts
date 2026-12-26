/**
 * CalendarFeedStore over cloud/sql/institutions/049_calendar_feeds.sql (plan L4-ICS, docs/adr/085), in the tenancy
 * transaction: row-level security names the person (their own feed alone), the primary key keeps one feed per person
 * and tenant, the unique token hash one feed per address. A save is a compare-and-swap on the version. A calendar app's
 * fetch goes to inst.calendar_feed_use (security definer). Statements are parameterised; kinds travel as text[].
 */
import type { CalendarFeed, CalendarKind } from '../../contracts/calendar.ts';
import type { CalendarFeedStore } from '../../ports/calendar.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
interface FeedRow {
  id: string;
  tenant_id: string;
  person_id: string;
  version: Num;
  token_hash: string;
  kinds: string[];
  created_at: Num;
  updated_at: Num;
  last_read_at: Num | null;
  revoked_at: Num | null;
}
const FEED = 'id, tenant_id, person_id, version, token_hash, kinds, created_at, updated_at, last_read_at, revoked_at';
const feedOf = (r: FeedRow): CalendarFeed =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    personId: r.person_id,
    version: Number(r.version),
    tokenHash: r.token_hash,
    kinds: Object.freeze([...r.kinds] as CalendarKind[]),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    lastReadAt: r.last_read_at === null ? null : Number(r.last_read_at),
    revokedAt: r.revoked_at === null ? null : Number(r.revoked_at),
  });

export function pgCalendarFeedStore(tx: SqlClient): CalendarFeedStore {
  return {
    async feed(tenantId, personId) {
      const rows = await tx.query<FeedRow>(`select ${FEED} from inst.calendar_feeds where tenant_id = $1 and person_id = $2`, [
        tenantId,
        personId,
      ]);
      return rows[0] ? feedOf(rows[0]) : null;
    },
    async saveFeed(f, expected) {
      const values = [
        f.id,
        f.tenantId,
        f.personId,
        f.version,
        f.tokenHash,
        [...f.kinds],
        f.createdAt,
        f.updatedAt,
        f.lastReadAt,
        f.revokedAt,
      ];
      if (expected === 0) {
        const rows = await tx.query<{ id: string }>(
          `insert into inst.calendar_feeds (${FEED}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           on conflict (tenant_id, person_id) do nothing returning id`,
          values,
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ id: string }>(
        `update inst.calendar_feeds set version = $4, token_hash = $5, kinds = $6, updated_at = $8, last_read_at = $9, revoked_at = $10
          where id = $1 and tenant_id = $2 and person_id = $3 and version = $11 and created_at = $7 returning id`,
        [...values, expected],
      );
      return rows.length === 1;
    },
    async use(tokenHash, at, markEveryMs) {
      const rows = await tx.query<{ f: FeedRow | null }>('select inst.calendar_feed_use($1, $2, $3) as f', [tokenHash, at, markEveryMs]);
      const f = rows[0]?.f;
      return f ? feedOf(f) : null;
    },
  };
}
