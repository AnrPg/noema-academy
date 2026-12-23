/// <reference types="node" />
/**
 * The WebhookStore contract (plan P0-HOOK): every adapter passes it, with the same answers as
 * cloud/sql/institutions/011_webhooks.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebhookSubscription } from '../../contracts/webhooks.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 9);
const TN = 'tn_hooks001';
const SECRET = `whsec_${Buffer.alloc(24, 1).toString('base64')}`;
const hook = (id: string, by = 'o', tenantId = TN): WebhookSubscription => ({
  id,
  tenantId,
  url: 'https://hooks.example.org/noema',
  events: ['InvitationAccepted'],
  description: 'SIS',
  status: 'active',
  createdBy: by,
  createdAt: T0,
  disabledAt: null,
  disabledReason: null,
});

export function webhooksContract(name: string, make: TenancyFactory): void {
  describe(`WebhookStore contract: ${name}`, () => {
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 't', roles: ['teacher'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      const other = sampleTenant('tn_hooks002', 'x');
      await run('x', tx => tx.tenancy.createTenant(other.tenant, other.owner));
      return run;
    }

    test('a manager subscribes in their own name; the secret is never read back', async () => {
      const run = await school();
      await run('o', tx => tx.hooks.subscribe(hook('wh_contract1'), SECRET, 20));
      const list = await run('o', tx => tx.hooks.list(TN));
      assert.deepEqual(
        list.map(w => [w.id, w.status, w.createdBy, w.events]),
        [['wh_contract1', 'active', 'o', ['InvitationAccepted']]],
      );
      assert.ok(!JSON.stringify(list).includes('whsec_'));
      assert.equal((await run('o', tx => tx.hooks.get('wh_contract1')))?.url, 'https://hooks.example.org/noema');
      await assert.rejects(
        run('o', tx => tx.hooks.subscribe(hook('wh_contract2', 't'), SECRET, 20)),
        'not in another’s name',
      );
    });

    test('nobody else: a teacher, or the manager of another tenant', async () => {
      const run = await school();
      await run('o', tx => tx.hooks.subscribe(hook('wh_contract1'), SECRET, 20));
      await assert.rejects(run('t', tx => tx.hooks.subscribe(hook('wh_contract3', 't'), SECRET, 20)));
      await assert.rejects(run('x', tx => tx.hooks.subscribe(hook('wh_contract4', 'x'), SECRET, 20)));
      assert.deepEqual(await run('t', tx => tx.hooks.list(TN)), []);
      assert.equal(await run('x', tx => tx.hooks.get('wh_contract1')), null);
      assert.equal(await run('x', tx => tx.hooks.disable('wh_contract1', T0 + 1, 'unsubscribed')), false);
      assert.equal(await run('t', tx => tx.hooks.replay('wh_contract1', { since: 0 }, T0 + 1, () => 'r1')), 0);
    });

    test('no more than the tenant’s limit of active subscriptions', async () => {
      const run = await school();
      assert.equal(await run('o', tx => tx.hooks.subscribe(hook('wh_contract1'), SECRET, 1)), true);
      assert.equal(await run('o', tx => tx.hooks.subscribe(hook('wh_contract2'), SECRET, 1)), false);
      await run('o', tx => tx.hooks.disable('wh_contract1', T0 + 1, 'unsubscribed'));
      assert.equal(await run('o', tx => tx.hooks.subscribe(hook('wh_contract3'), SECRET, 1)), true);
    });

    test('a subscription stops once; nothing to replay yet', async () => {
      const run = await school();
      await run('o', tx => tx.hooks.subscribe(hook('wh_contract1'), SECRET, 20));
      assert.equal(await run('o', tx => tx.hooks.replay('wh_contract1', { since: 0 }, T0 + 1, () => 'r1')), 0);
      assert.deepEqual(await run('o', tx => tx.hooks.deliveries('wh_contract1', 10)), []);
      assert.equal(await run('o', tx => tx.hooks.disable('wh_contract1', T0 + 2, 'unsubscribed')), true);
      assert.equal(await run('o', tx => tx.hooks.disable('wh_contract1', T0 + 3, 'unsubscribed')), false);
      const w = await run('o', tx => tx.hooks.get('wh_contract1'));
      assert.deepEqual([w?.status, w?.disabledAt, w?.disabledReason], ['disabled', T0 + 2, 'unsubscribed']);
    });
  });
}
