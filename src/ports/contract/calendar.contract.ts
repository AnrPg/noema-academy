/// <reference types="node" />
/**
 * The CalendarFeedStore contract (plan L4-ICS, docs/adr/085): every adapter passes it, with the same answers as
 * cloud/sql/institutions/049_calendar_feeds.sql and the generated policies. A person keeps their own feed only, one per
 * tenant, at a version; a token's hash belongs to one feed; a calendar app (nobody) finds a live feed by its hash while
 * its person is an active member and the switch `calendar` is on, and its fetch is noted at most once per interval.
 * `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { CalendarFeed } from '../../contracts/calendar.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_cal0001';
const TX = 'tn_cal0002';
const HOUR = 3_600_000;
const H64 = (c: string): string => c.repeat(64).slice(0, 64);

const feed = (personId: string, hash: string, over: Partial<CalendarFeed> = {}): CalendarFeed => ({
  id: `cf_${personId}feed01`,
  tenantId: TN,
  personId,
  version: 1,
  tokenHash: hash,
  kinds: ['lessons', 'assignments'],
  createdAt: T0,
  updatedAt: T0,
  lastReadAt: null,
  revokedAt: null,
  ...over,
});

export function calendarContract(name: string, make: TenancyFactory): void {
  describe(`CalendarFeedStore contract: ${name}`, () => {
    // o owns TN (a school); t teaches and l learns there; p owns TX
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const x = sampleTenant(TX, 'p', { kind: 'school' });
      await run('p', tx => tx.tenancy.createTenant(x.tenant, x.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['l', 'learner'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      return run;
    }

    test('a person keeps their own feed, one per tenant, at a version; nobody else sees or keeps it', async () => {
      const run = await school();
      assert.equal(await run('l', tx => tx.calendar.feed(TN, 'l')), null);
      assert.equal(await run('l', tx => tx.calendar.saveFeed(feed('l', H64('a')), 0)), true);
      assert.equal(await run('l', tx => tx.calendar.saveFeed(feed('l', H64('b'), { id: 'cf_lfeed0002' }), 0)), false, 'one per tenant');
      const mine = await run('l', tx => tx.calendar.feed(TN, 'l'));
      assert.deepEqual(mine, feed('l', H64('a')));
      assert.equal(await run('t', tx => tx.calendar.feed(TN, 'l')), null, 'a teacher sees no learner’s feed');
      assert.equal(await run('o', tx => tx.calendar.feed(TN, 'l')), null, 'nor does the owner');
      await assert.rejects(
        run('o', tx => tx.calendar.saveFeed(feed('t', H64('c')), 0)),
        'nobody makes a feed in another’s name',
      );
      await assert.rejects(
        run('p', tx => tx.calendar.saveFeed(feed('p', H64('c')), 0)),
        'a feed is a member’s of the tenant',
      );
      assert.equal(
        await run('o', tx => tx.calendar.saveFeed(feed('l', H64('c'), { version: 2 }), 1)),
        false,
        'nobody changes another’s feed',
      );

      // a reset: the next version with a new hash; a stale version or another feed's id moves nothing
      const reset = feed('l', H64('c'), { version: 2, updatedAt: T0 + 1 });
      assert.equal(await run('l', tx => tx.calendar.saveFeed(reset, 1)), true);
      assert.equal(await run('l', tx => tx.calendar.saveFeed(feed('l', H64('d'), { version: 3 }), 1)), false, 'a stale version');
      assert.equal(
        await run('l', tx => tx.calendar.saveFeed(feed('l', H64('d'), { id: 'cf_other00001', version: 3 }), 2)),
        false,
        'another feed’s id',
      );
      assert.deepEqual(await run('l', tx => tx.calendar.feed(TN, 'l')), reset);

      // a token's hash belongs to one feed
      await assert.rejects(
        run('t', tx => tx.calendar.saveFeed(feed('t', H64('c')), 0)),
        'the hash of another feed’s token',
      );
      assert.equal(await run('t', tx => tx.calendar.feed(TN, 't')), null);
    });

    test('a calendar app finds a live feed by its hash; its fetch is noted at most once per interval', async () => {
      const run = await school();
      await run('l', tx => tx.calendar.saveFeed(feed('l', H64('a')), 0));
      assert.equal(await run('anonymous', tx => tx.calendar.use(H64('f'), T0, HOUR)), null, 'an unknown hash');
      const first = await run('anonymous', tx => tx.calendar.use(H64('a'), T0 + 10, HOUR));
      assert.ok(first);
      assert.equal(first.personId, 'l');
      assert.equal(first.lastReadAt, T0 + 10);
      const again = await run('anonymous', tx => tx.calendar.use(H64('a'), T0 + 20, HOUR));
      assert.equal(again?.lastReadAt, T0 + 10, 'within the interval nothing is written');
      const later = await run('anonymous', tx => tx.calendar.use(H64('a'), T0 + 10 + HOUR, HOUR));
      assert.equal(later?.lastReadAt, T0 + 10 + HOUR);
      assert.equal((await run('l', tx => tx.calendar.feed(TN, 'l')))?.lastReadAt, T0 + 10 + HOUR);

      // the switch off: no feed answers; on again: it does
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'calendar', enabled: false, setBy: 'o', setAt: T0 }));
      assert.equal(await run('anonymous', tx => tx.calendar.use(H64('a'), T0 + 3 * HOUR, HOUR)), null, 'the switch off');
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'calendar', enabled: true, setBy: 'o', setAt: T0 }));
      assert.equal((await run('anonymous', tx => tx.calendar.use(H64('a'), T0 + 3 * HOUR, HOUR)))?.personId, 'l');

      // disconnected: the hash answers nothing
      const now = await run('l', tx => tx.calendar.feed(TN, 'l'));
      assert.ok(now);
      await run('l', tx => tx.calendar.saveFeed({ ...now, revokedAt: T0 + 4 * HOUR, updatedAt: T0 + 4 * HOUR }, now.version));
      assert.equal(await run('anonymous', tx => tx.calendar.use(H64('a'), T0 + 5 * HOUR, HOUR)), null, 'a disconnected feed');
    });

    test('a person who leaves the tenant: their feed answers no calendar app', async () => {
      const run = await school();
      await run('t', tx => tx.calendar.saveFeed(feed('t', H64('e')), 0));
      assert.equal((await run('anonymous', tx => tx.calendar.use(H64('e'), T0, HOUR)))?.personId, 't');
      assert.equal(await run('o', tx => tx.tenancy.endMembership(TN, 't', T0 + 1)), true);
      assert.equal(await run('anonymous', tx => tx.calendar.use(H64('e'), T0 + 2 * HOUR, HOUR)), null);
    });
  });
}
