/**
 * CalendarFeedStore in memory, as cloud/sql/institutions/049_calendar_feeds.sql: the generated row rules (policyOf: a
 * person's own feed, as an active member), one feed per person and tenant, a token hash unique across every feed, and
 * inst.calendar_feed_use for the calendar apps that fetch a feed (a live feed, an active member, the switch `calendar`
 * on; the fetch noted at most once per `markEveryMs`). Its table lives in the memory tenancy's, so a unit of work's
 * rollback undoes it.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { CalendarFeed } from '../../contracts/calendar.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { CalendarFeedStore } from '../../ports/calendar.ts';
import { featureKey, type FeatureTables } from './features.ts';

export interface CalendarTables {
  /** key: tenant \u0000 person */
  calendarFeeds: Map<string, CalendarFeed>;
}

export const emptyCalendarTables = (): CalendarTables => ({ calendarFeeds: new Map() });
export const copyCalendarTables = (t: CalendarTables): CalendarTables => ({ calendarFeeds: new Map(t.calendarFeeds) });

const k = (tenantId: string, personId: string): string => `${tenantId}\u0000${personId}`;
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

export function calendarFor(
  db: { t: CalendarTables & FeatureTables & { members: Map<string, Membership> } },
  f: RowFacts,
): CalendarFeedStore {
  const P = policyOf('calendar_feeds');
  const row = (x: Pick<CalendarFeed, 'tenantId' | 'personId'>) => ({ tenant_id: x.tenantId, person_id: x.personId });
  const on = (tenantId: string): boolean =>
    db.t.platformSettings.get('calendar.enabled') !== false &&
    db.t.featureSwitches.get(featureKey(tenantId, 'calendar'))?.enabled !== false;
  return {
    feed(tenantId, personId) {
      const x = db.t.calendarFeeds.get(k(tenantId, personId));
      return Promise.resolve(x && rowAllowed(P.select, row(x), f) ? x : null);
    },
    saveFeed(x, expected) {
      const key = k(x.tenantId, x.personId);
      const was = db.t.calendarFeeds.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.insert, row(x), f)) return refused('this calendar feed');
      } else {
        if (!was || was.version !== expected || was.id !== x.id || was.createdAt !== x.createdAt) return Promise.resolve(false);
        if (!P.update || !rowAllowed(P.update, row(was), f)) return Promise.resolve(false);
        if (!rowAllowed(P.updateCheck ?? P.update, row(x), f)) return refused('this calendar feed');
      }
      if ([...db.t.calendarFeeds.values()].some(o => o.tokenHash === x.tokenHash && k(o.tenantId, o.personId) !== key))
        return Promise.reject(new Error('calendar_feeds: the token hash is taken'));
      db.t.calendarFeeds.set(key, Object.freeze({ ...x, kinds: Object.freeze([...x.kinds]) }));
      return Promise.resolve(true);
    },
    use(tokenHash, at, markEveryMs) {
      const x = [...db.t.calendarFeeds.values()].find(o => o.tokenHash === tokenHash && o.revokedAt === null);
      if (!x || db.t.members.get(`${x.tenantId}|${x.personId}`)?.status !== 'active' || !on(x.tenantId)) return Promise.resolve(null);
      if (x.lastReadAt !== null && at - x.lastReadAt < markEveryMs) return Promise.resolve(x);
      const used = Object.freeze({ ...x, lastReadAt: at });
      db.t.calendarFeeds.set(k(x.tenantId, x.personId), used);
      return Promise.resolve(used);
    },
  };
}
