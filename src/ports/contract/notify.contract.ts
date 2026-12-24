/// <reference types="node" />
/**
 * The NotifyStore contract (plan TH1-NOT): every adapter passes it, with the same answers as
 * cloud/sql/institutions/010_notify.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Notification, NotifyPrefs } from '../../contracts/notify.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 21, 30); // 23:30 in Athens
const TN = 'tn_notify01';
const note = (
  id: string,
  to: string,
  by: string,
  source: string,
  at = T0,
  kind: Notification['kind'] = 'share.proposed',
): Notification => ({
  id,
  personId: to,
  tenantId: TN,
  kind,
  params: { contractId: 'sc_abcdef' },
  source,
  createdBy: by,
  createdAt: at,
  readAt: null,
});
const prefs = (personId: string, extra: Partial<NotifyPrefs> = {}): NotifyPrefs => ({
  personId,
  channels: {},
  quiet: { from: 22 * 60, to: 7 * 60 },
  timeZone: 'Europe/Athens',
  locale: 'el',
  updatedAt: T0,
  ...extra,
});

export function notifyContract(name: string, make: TenancyFactory): void {
  describe(`NotifyStore contract: ${name}`, () => {
    // o owns the tenant, t teaches, l and m learn; x is outside
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['l', 'learner'],
        ['m', 'learner'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      return run;
    }

    test('a member tells another, once per cause; someone outside tells nobody; a non-member is not told', async () => {
      const run = await school();
      await run('t', tx => tx.notify.tell([note('nt_one0001', 'l', 't', 'sc_abcdef')]));
      await run('t', tx => tx.notify.tell([note('nt_one0002', 'l', 't', 'sc_abcdef')]));
      await assert.rejects(run('x', tx => tx.notify.tell([note('nt_one0003', 'l', 'x', 'sc_other1')])));
      await assert.rejects(run('t', tx => tx.notify.tell([note('nt_one0004', 'l', 'o', 'sc_other2')])));
      await run('t', tx => tx.notify.tell([note('nt_one0005', 'x', 't', 'sc_abcdef')]));
      // S1-20: a learner tells nobody (a forged notification), and enrol.joined only of their own enrolment
      await assert.rejects(run('l', tx => tx.notify.tell([note('nt_one0006', 'o', 'l', 'sc_forged1')])));
      await assert.rejects(run('l', tx => tx.notify.tell([note('nt_one0007', 'o', 'l', 'en_forged1', T0, 'enrol.joined')])));
      assert.deepEqual(
        (await run('l', tx => tx.notify.mine(null, 10, false))).map(n => n.id),
        ['nt_one0001'],
      );
      assert.equal((await run('x', tx => tx.notify.mine(null, 10, false))).length, 0);
      assert.equal((await run('m', tx => tx.notify.mine(null, 10, false))).length, 0);
      assert.equal((await run('t', tx => tx.notify.mine(null, 10, false))).length, 0);
    });

    test('newest first, in pages; marked read by their owner only', async () => {
      const run = await school();
      await run('t', tx =>
        tx.notify.tell([
          note('nt_pag0001', 'l', 't', 's1', T0),
          note('nt_pag0002', 'l', 't', 's2', T0 + 1),
          note('nt_pag0003', 'l', 't', 's3', T0 + 1),
        ]),
      );
      const first = await run('l', tx => tx.notify.mine(null, 2, false));
      assert.deepEqual(
        first.map(n => n.id),
        ['nt_pag0003', 'nt_pag0002'],
      );
      const last = first[1];
      assert.ok(last);
      assert.deepEqual(
        (await run('l', tx => tx.notify.mine({ createdAt: last.createdAt, id: last.id }, 2, false))).map(n => n.id),
        ['nt_pag0001'],
      );
      assert.equal(await run('t', tx => tx.notify.markRead('all', T0 + 5)), 0);
      assert.equal(await run('l', tx => tx.notify.markRead(['nt_pag0001'], T0 + 5)), 1);
      assert.equal(await run('l', tx => tx.notify.unread()), 2);
      assert.deepEqual(
        (await run('l', tx => tx.notify.mine(null, 10, true))).map(n => n.id),
        ['nt_pag0003', 'nt_pag0002'],
      );
      assert.equal(await run('l', tx => tx.notify.markRead('all', T0 + 6)), 2);
      assert.equal(await run('l', tx => tx.notify.unread()), 0);
    });

    test('choices are the person’s own; deliveries follow them, after the quiet hours, in their time zone', async () => {
      const run = await school();
      assert.deepEqual((await run('l', tx => tx.notify.prefs())).channels, {});
      await run('l', tx => tx.notify.setPrefs(prefs('l', { channels: { 'class.posted': ['email', 'push'] } })));
      await assert.rejects(run('m', tx => tx.notify.setPrefs(prefs('l'))));
      assert.equal((await run('l', tx => tx.notify.prefs())).locale, 'el');
      assert.equal((await run('m', tx => tx.notify.prefs())).locale, 'en');
      await run('t', tx =>
        tx.notify.tell([
          note('nt_del0001', 'l', 't', 'cp_1', T0, 'class.posted'),
          note('nt_del0002', 'm', 't', 'cp_1', T0, 'class.posted'),
          note('nt_del0003', 'm', 't', 'sc_1', T0, 'share.proposed'),
        ]),
      );
      // l: e-mail and push, held until 07:00 in Athens (05:00Z on the 24th); m: none for a post, e-mail for a proposal now
      const ld = await run('l', tx => tx.notify.deliveries(['nt_del0001']));
      assert.deepEqual(
        ld.map(d => [d.channel, d.status, d.dueAt]),
        [
          ['email', 'pending', Date.UTC(2026, 11, 24, 5)],
          ['push', 'pending', Date.UTC(2026, 11, 24, 5)],
        ],
      );
      assert.deepEqual(await run('m', tx => tx.notify.deliveries(['nt_del0002'])), []);
      assert.deepEqual(
        (await run('m', tx => tx.notify.deliveries(['nt_del0003']))).map(d => [d.channel, d.dueAt]),
        [['email', T0]],
      );
      assert.deepEqual(await run('m', tx => tx.notify.deliveries(['nt_del0001'])), []);
    });

    test('push devices are the person’s own: newest kept, an endpoint moves to whoever subscribes it last', async () => {
      const run = await school();
      const dev = (n: number, at: number) => ({
        endpoint: `https://fcm.googleapis.com/fcm/send/dev${String(n)}`,
        p256dh: 'B' + 'A'.repeat(86),
        auth: 'a'.repeat(22),
        createdAt: at,
      });
      for (let i = 1; i <= 3; i++) await run('l', tx => tx.notify.subscribePush(dev(i, T0 + i), 2));
      assert.deepEqual((await run('l', tx => tx.notify.pushSubscriptions())).map(s => s.endpoint).sort(), [
        dev(2, 0).endpoint,
        dev(3, 0).endpoint,
      ]);
      assert.ok((await run('l', tx => tx.notify.pushSubscriptions())).every(s => s.personId === 'l'));
      assert.deepEqual(await run('m', tx => tx.notify.pushSubscriptions()), []);
      // the same browser, now signed in as m
      await run('m', tx => tx.notify.subscribePush(dev(3, T0 + 9), 2));
      assert.deepEqual(
        (await run('l', tx => tx.notify.pushSubscriptions())).map(s => s.endpoint),
        [dev(2, 0).endpoint],
      );
      // comm.get_push_state (R2-S3-06): the device knows whether it pushes, and for whom
      assert.deepEqual(await run('m', tx => tx.notify.pushState(dev(3, 0).endpoint)), { subscribed: true, mine: true });
      assert.deepEqual(await run('l', tx => tx.notify.pushState(dev(3, 0).endpoint)), { subscribed: true, mine: false });
      assert.deepEqual(await run('l', tx => tx.notify.pushState(dev(1, 0).endpoint)), { subscribed: false, mine: false });
      assert.equal(await run('m', tx => tx.notify.unsubscribePush(dev(2, 0).endpoint)), false);
      assert.equal(await run('l', tx => tx.notify.unsubscribePush(dev(2, 0).endpoint)), true);
      assert.deepEqual(await run('l', tx => tx.notify.pushSubscriptions()), []);
      assert.equal((await run('m', tx => tx.notify.pushSubscriptions())).length, 1);
    });
  });
}
