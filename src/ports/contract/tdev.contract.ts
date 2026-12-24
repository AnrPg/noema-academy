/// <reference types="node" />
/**
 * The TrainingStore contract (plans TD0-BASE and LX-TDX, docs/adr/062, 063): every adapter passes it, with the same
 * answers as cloud/sql/institutions/034_teacher_dev.sql and the generated policies. A teacher's rehearsals and runs are
 * theirs alone (no other teacher, no manager reads them); every member reads the switch, a manager sets it; a run keeps
 * its seed, only grows, and ends once. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Rehearsal, Simulation } from '../../contracts/tdev.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 24, 9);
const TN = 'tn_tdev001';

async function school(make: TenancyFactory) {
  const run = await make();
  const s = sampleTenant(TN, 'o');
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
  const members: [string, Role][] = [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['l', 'learner'],
  ];
  for (const [personId, role] of members)
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
  return run;
}

const rehearsal = (id: string, by: string): Rehearsal => ({
  id,
  tenantId: TN,
  personId: by,
  title: 'Falling bodies',
  planId: null,
  terms: ['predict-observe-explain'],
  scenarios: ['heavy-falls-faster'],
  seed: 42,
  createdAt: T0,
});
const sim = (id: string, by: string, over: Partial<Simulation> = {}): Simulation => ({
  id,
  tenantId: TN,
  personId: by,
  rehearsalId: null,
  scenarioId: 'wait-time',
  scenarioVersion: '1.0.0',
  engine: 'dialogue@1',
  seed: 7,
  actions: [],
  status: 'running',
  result: null,
  startedAt: T0,
  updatedAt: T0,
  completedAt: null,
  revision: 1,
  ...over,
});

export function trainingContract(name: string, make: TenancyFactory): void {
  describe(`TrainingStore contract: ${name}`, () => {
    test('the switch: every member reads it, only a manager sets it', async () => {
      const run = await school(make);
      assert.equal(await run('t', tx => tx.tdev.switchOf(TN)), null);
      await run('o', tx => tx.tdev.setSwitch({ tenantId: TN, enabled: false, setBy: 'o', setAt: T0 + 1 }));
      assert.equal((await run('t', tx => tx.tdev.switchOf(TN)))?.enabled, false);
      await assert.rejects(run('t', tx => tx.tdev.setSwitch({ tenantId: TN, enabled: true, setBy: 't', setAt: T0 + 2 })));
      await run('o', tx => tx.tdev.setSwitch({ tenantId: TN, enabled: true, setBy: 'o', setAt: T0 + 3 }));
      assert.equal((await run('l', tx => tx.tdev.switchOf(TN)))?.enabled, true);
      assert.equal(await run('x', tx => tx.tdev.switchOf(TN)), null, 'an outsider reads nothing');
    });

    test('a rehearsal keeps the lesson plan it rehearses', async () => {
      const run = await school(make);
      await run('t', tx => tx.tdev.addRehearsal({ ...rehearsal('rh_tdev005', 't'), planId: 'lp_plan0001' }));
      await run('t', tx => tx.tdev.addRehearsal({ ...rehearsal('rh_tdev006', 't'), createdAt: T0 + 1 }));
      assert.equal((await run('t', tx => tx.tdev.rehearsal('rh_tdev005')))?.planId, 'lp_plan0001');
      assert.equal((await run('t', tx => tx.tdev.rehearsal('rh_tdev006')))?.planId, null);
      assert.deepEqual(
        (await run('t', tx => tx.tdev.rehearsals(TN, 10))).map(r => r.planId),
        [null, 'lp_plan0001'],
      );
    });

    test('a rehearsal is its teacher’s alone', async () => {
      const run = await school(make);
      await run('t', tx => tx.tdev.addRehearsal(rehearsal('rh_tdev001', 't')));
      await run('u', tx => tx.tdev.addRehearsal({ ...rehearsal('rh_tdev002', 'u'), createdAt: T0 + 5 }));
      assert.equal((await run('t', tx => tx.tdev.rehearsal('rh_tdev001')))?.title, 'Falling bodies');
      assert.deepEqual((await run('t', tx => tx.tdev.rehearsal('rh_tdev001')))?.scenarios, ['heavy-falls-faster']);
      for (const p of ['u', 'o', 'l', 'x'])
        assert.equal(await run(p, tx => tx.tdev.rehearsal('rh_tdev001')), null, `${p} does not read it`);
      assert.deepEqual(
        (await run('t', tx => tx.tdev.rehearsals(TN, 10))).map(r => r.id),
        ['rh_tdev001'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.tdev.rehearsals(TN, 10))).map(r => r.id),
        [],
        'not even the owner',
      );
      await assert.rejects(
        run('t', tx => tx.tdev.addRehearsal(rehearsal('rh_tdev003', 'u'))),
        'never in another’s name',
      );
      await assert.rejects(
        run('l', tx => tx.tdev.addRehearsal(rehearsal('rh_tdev004', 'l'))),
        'a learner does not train',
      );
    });

    test('a run: its teacher’s alone, it keeps its seed, only grows and ends once', async () => {
      const run = await school(make);
      await run('t', tx => tx.tdev.addRehearsal(rehearsal('rh_tdev001', 't')));
      await run('t', tx => tx.tdev.addSimulation(sim('sim_tdev001', 't')));
      await run('t', tx =>
        tx.tdev.addSimulation(
          sim('sim_tdev002', 't', { rehearsalId: 'rh_tdev001', scenarioId: 'heavy-falls-faster', startedAt: T0 + 1, updatedAt: T0 + 1 }),
        ),
      );
      await run('u', tx => tx.tdev.addSimulation(sim('sim_tdev003', 'u')));
      await assert.rejects(
        run('t', tx => tx.tdev.addSimulation(sim('sim_tdev004', 'u'))),
        'never in another’s name',
      );
      await run('u', tx => tx.tdev.addRehearsal({ ...rehearsal('rh_tdev002', 'u'), createdAt: T0 + 5 }));
      await assert.rejects(
        run('t', tx => tx.tdev.addSimulation(sim('sim_tdev005', 't', { rehearsalId: 'rh_tdev002' }))),
        'never a run of another teacher’s rehearsal (S1-09)',
      );
      await assert.rejects(
        run('t', tx =>
          tx.tdev.addSimulation(
            sim('sim_tdev006', 't', {
              status: 'completed',
              result: { criteria: { thinking: 10_000 }, total: 10_000 },
              completedAt: T0,
            }),
          ),
        ),
        'a run starts running, with no result (S1-09)',
      );
      const got = await run('t', tx => tx.tdev.simulation('sim_tdev001'));
      assert.ok(got);
      assert.equal(got.seed, 7);
      assert.deepEqual(got.actions, []);
      for (const p of ['u', 'o', 'l']) assert.equal(await run(p, tx => tx.tdev.simulation('sim_tdev001')), null, `${p} does not read it`);
      const step = sim('sim_tdev001', 't', { actions: ['wait'], updatedAt: T0 + 2, revision: 2 });
      assert.equal(await run('t', tx => tx.tdev.saveSimulation(step, 1)), true);
      assert.equal(await run('t', tx => tx.tdev.saveSimulation({ ...step, revision: 3 }, 1)), false, 'a stale revision');
      assert.equal(
        await run('o', tx => tx.tdev.saveSimulation({ ...step, actions: ['wait', 'x'], revision: 3 }, 2)),
        false,
        'another’s run looks absent',
      );
      await assert.rejects(
        run('t', tx => tx.tdev.saveSimulation({ ...step, actions: ['pairs'], revision: 3 }, 2)),
        'its actions are never rewritten',
      );
      await assert.rejects(
        run('t', tx => tx.tdev.saveSimulation({ ...step, seed: 8, revision: 3 }, 2)),
        'its seed never changes',
      );
      const done = sim('sim_tdev001', 't', {
        actions: ['wait', 'probe', 'exit'],
        status: 'completed',
        result: { criteria: { thinking: 10_000, climate: 9000 }, total: 9500 },
        updatedAt: T0 + 3,
        completedAt: T0 + 3,
        revision: 3,
      });
      assert.equal(await run('t', tx => tx.tdev.saveSimulation(done, 2)), true);
      assert.deepEqual((await run('t', tx => tx.tdev.simulation('sim_tdev001')))?.result, done.result);
      await assert.rejects(
        run('t', tx => tx.tdev.saveSimulation({ ...done, actions: [...done.actions, 'x'], revision: 4 }, 3)),
        'nothing is added once it ended',
      );
      assert.deepEqual(
        (await run('t', tx => tx.tdev.simulations(TN, { limit: 10 }))).map(s => s.id),
        ['sim_tdev001', 'sim_tdev002'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.tdev.simulations(TN, { rehearsalId: 'rh_tdev001', limit: 10 }))).map(s => s.id),
        ['sim_tdev002'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.tdev.simulations(TN, { limit: 10 }))).map(s => s.id),
        [],
        'not even the owner',
      );
    });
  });
}
