/// <reference types="node" />
/**
 * The TenancyStore contract (plan I1-TEN): every adapter passes it. `make()` gives a fresh, empty unit of work. The core
 * rule is the gate of the plan: no person ever sees a tenant they do not belong to, nor another person's membership in it
 * unless they manage it.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Membership, Tenant } from '../../contracts/tenancy.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';

export type TenancyFactory = () => Promise<TenancyUnitOfWork> | TenancyUnitOfWork;

const T0 = Date.UTC(2026, 11, 22, 12);
/** A tenant created by `owner` and its owner membership. */
export function sampleTenant(id: string, owner: string, over: Partial<Tenant> = {}): { tenant: Tenant; owner: Membership } {
  return {
    tenant: {
      id,
      kind: 'tutor',
      name: `Tenant ${id}`,
      country: 'GR',
      status: 'active',
      enabled: true,
      maxMembers: 30,
      structure: 'single',
      createdBy: owner,
      createdAt: T0,
      updatedAt: T0,
      revision: 1,
      ...over,
    },
    owner: { tenantId: id, personId: owner, roles: ['owner', 'admin'], status: 'active', createdAt: T0, updatedAt: T0 },
  };
}

export function tenancyContract(name: string, make: TenancyFactory): void {
  describe(`TenancyStore contract: ${name}`, () => {
    test('the owner sees their tenant and membership; another person sees neither', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha01', 'person-a');
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      const mine = await run('person-a', tx => tx.tenancy.getTenant('tn_alpha01'));
      assert.ok(mine);
      assert.equal(mine.name, 'Tenant tn_alpha01');
      assert.equal(mine.revision, 1);
      assert.deepEqual(
        (await run('person-a', tx => tx.tenancy.myMemberships())).map(m => [m.tenantId, m.tenantName, [...m.roles]]),
        [['tn_alpha01', 'Tenant tn_alpha01', ['owner', 'admin']]],
      );
      assert.equal(await run('person-b', tx => tx.tenancy.getTenant('tn_alpha01')), null);
      assert.deepEqual(await run('person-b', tx => tx.tenancy.myMemberships()), []);
      assert.equal(await run('person-b', tx => tx.tenancy.myMembership('tn_alpha01')), null);
      assert.equal(await run('person-b', tx => tx.tenancy.countMembers('tn_alpha01')), 0);
      assert.equal(await run('person-a', tx => tx.tenancy.countMembers('tn_alpha01')), 1);
    });

    test('two tenants stay apart, each to its own people', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha02', 'person-a');
      const b = sampleTenant('tn_beta002', 'person-b', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      await run('person-b', tx => tx.tenancy.createTenant(b.tenant, b.owner));
      assert.deepEqual(
        (await run('person-a', tx => tx.tenancy.myMemberships())).map(m => m.tenantId),
        ['tn_alpha02'],
      );
      assert.deepEqual(
        (await run('person-b', tx => tx.tenancy.myMemberships())).map(m => m.tenantId),
        ['tn_beta002'],
      );
      assert.equal(await run('person-a', tx => tx.tenancy.getTenant('tn_beta002')), null);
      assert.equal((await run('person-b', tx => tx.tenancy.getTenant('tn_beta002')))?.kind, 'school');
    });

    test('a person cannot create a tenant in another person’s name', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha03', 'person-a');
      await assert.rejects(run('person-b', tx => tx.tenancy.createTenant(a.tenant, a.owner)));
      assert.equal(await run('person-a', tx => tx.tenancy.getTenant('tn_alpha03')), null);
    });

    test('save checks the revision, and only a manager saves', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha04', 'person-a');
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      const next = { ...a.tenant, name: 'Renamed', revision: 2, updatedAt: T0 + 1000 };
      assert.equal(await run('person-b', tx => tx.tenancy.saveTenant(next, 1)), false);
      assert.equal(await run('person-a', tx => tx.tenancy.saveTenant(next, 5)), false);
      assert.equal(await run('person-a', tx => tx.tenancy.saveTenant(next, 1)), true);
      const now = await run('person-a', tx => tx.tenancy.getTenant('tn_alpha04'));
      assert.ok(now);
      assert.equal(now.name, 'Renamed');
      assert.equal(now.revision, 2);
      assert.equal(await run('person-a', tx => tx.tenancy.saveTenant({ ...next, revision: 3 }, 1)), false);
    });

    test('the active tenant: only one the person belongs to, and only theirs', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha05', 'person-a');
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      assert.equal(await run('person-a', tx => tx.tenancy.activeTenant()), null);
      await run('person-a', tx => tx.tenancy.setActiveTenant('tn_alpha05', T0));
      assert.equal(await run('person-a', tx => tx.tenancy.activeTenant()), 'tn_alpha05');
      assert.equal(await run('person-b', tx => tx.tenancy.activeTenant()), null);
      await assert.rejects(run('person-b', tx => tx.tenancy.setActiveTenant('tn_alpha05', T0)));
      assert.equal(await run('person-b', tx => tx.tenancy.activeTenant()), null);
    });

    test('a unit of work that fails leaves nothing behind', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha06', 'person-a');
      await assert.rejects(
        run('person-a', async tx => {
          await tx.tenancy.createTenant(a.tenant, a.owner);
          throw new Error('boom');
        }),
      );
      assert.equal(await run('person-a', tx => tx.tenancy.getTenant('tn_alpha06')), null);
      assert.deepEqual(await run('person-a', tx => tx.tenancy.myMemberships()), []);
    });
  });
}
