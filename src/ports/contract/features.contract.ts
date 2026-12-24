/// <reference types="node" />
/**
 * The FeatureSwitchStore contract (docs/adr/016, phase-3 review S2-10): every adapter passes it, with the same answers
 * as cloud/sql/institutions/039_feature_switches.sql and the generated policies. Every member reads the tenant's
 * switches, a manager sets one in their own name; one switch per feature; an outsider reads none. `make()` gives a fresh,
 * empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 24, 9);
const TN = 'tn_feat0001';

async function school(make: TenancyFactory) {
  const run = await make();
  const s = sampleTenant(TN, 'o');
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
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

export function featuresContract(name: string, make: TenancyFactory): void {
  describe(`FeatureSwitchStore contract: ${name}`, () => {
    test('a switch per feature: every member reads it, only a manager sets it, in their own name', async () => {
      const run = await school(make);
      assert.equal(await run('t', tx => tx.features.switchOf(TN, 'plan')), null, 'never set');
      assert.deepEqual(await run('t', tx => tx.features.switches(TN)), []);
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'plan', enabled: false, setBy: 'o', setAt: T0 + 1 }));
      assert.equal((await run('t', tx => tx.features.switchOf(TN, 'plan')))?.enabled, false);
      assert.equal(await run('t', tx => tx.features.switchOf(TN, 'pedagogy')), null, 'another feature is not switched');
      await assert.rejects(
        run('t', tx => tx.features.setSwitch({ tenantId: TN, feature: 'plan', enabled: true, setBy: 't', setAt: T0 + 2 })),
        'a teacher sets no switch',
      );
      await assert.rejects(
        run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'plan', enabled: true, setBy: 't', setAt: T0 + 2 })),
        'a manager sets it in their own name only',
      );
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'plan', enabled: true, setBy: 'o', setAt: T0 + 3 }));
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'tdev', enabled: false, setBy: 'o', setAt: T0 + 4 }));
      const sw = await run('l', tx => tx.features.switchOf(TN, 'plan'));
      assert.deepEqual(
        sw,
        { tenantId: TN, feature: 'plan', enabled: true, setBy: 'o', setAt: T0 + 3 },
        'set again: one switch, the last value',
      );
      assert.deepEqual((await run('l', tx => tx.features.switches(TN))).map(s => `${s.feature}:${String(s.enabled)}`).sort(), [
        'plan:true',
        'tdev:false',
      ]);
      assert.equal(await run('x', tx => tx.features.switchOf(TN, 'plan')), null, 'an outsider reads nothing');
      assert.deepEqual(await run('x', tx => tx.features.switches(TN)), []);
    });

    test('the platform’s level of a switch: unassigned in a fresh database, read by anyone (S1R2-05)', async () => {
      const run = await school(make);
      for (const who of ['o', 't', 'x'])
        for (const f of ['tdev', 'plan', 'pedagogy'] as const)
          assert.equal(await run(who, tx => tx.features.platformSwitchOf(f)), null, `${f}: no operator's assignment`);
    });
  });
}
