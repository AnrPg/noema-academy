/// <reference types="node" />
/**
 * The ClassInsightStore contract (plan LX-CLASS part 1, docs/adr/047): every adapter passes it, with the same answers as
 * cloud/sql/institutions/024_class_insight.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Reteach } from '../../contracts/insight.ts';
import type { ShareContract, SharedEvent } from '../../contracts/share.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN, assignmentSchool } from './assignments.contract.ts';

const contract: ShareContract = {
  id: 'sc_insight1',
  tenantId: TN,
  enrolmentId: 'en_l1',
  personId: 'l',
  classId: 'cl_tclass1',
  subjects: ['phys'],
  types: ['answer.given'],
  detail: 'raw',
  from: T0,
  until: null,
  status: 'proposed',
  proposedBy: 't',
  proposedAt: T0,
  acceptedAt: null,
  endedBy: null,
  endedAt: null,
};
const hlc = (n: number): string => `${String(T0 + n).padStart(15, '0')}-00000-dev1`;
const answer = (eventId: string, n: number, subject: string): SharedEvent => ({
  tenantId: TN,
  contractId: contract.id,
  enrolmentId: 'en_l1',
  personId: 'l',
  classId: 'cl_tclass1',
  eventId,
  type: 'answer.given',
  subject,
  item: 'q1',
  day: '2026-12-23',
  hlc: hlc(n),
  detail: 'raw',
  data: { ok: false, choice: 1 },
  receivedAt: T0 + n,
});
const plan = (id: string, by: string, over: Partial<Reteach> = {}): Reteach => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  title: 'Again: heat',
  subject: 'phys',
  item: 'q1',
  choice: '1',
  misconception: null,
  failure: null,
  learners: ['l'],
  plannedFor: null,
  madeBy: by,
  madeAt: T0 + 100,
  ...over,
});

export function insightContract(name: string, make: TenancyFactory): void {
  describe(`ClassInsightStore contract: ${name}`, () => {
    test('a class’s answers, as the share contracts let them be read: oldest first, the newest kept, filtered', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.share.propose(contract));
      await run('l', tx => tx.share.setStatus(contract.id, 'proposed', 'accepted', T0 + 2));
      await run('l', tx =>
        tx.share.receive([
          answer('ev_3', 30, 'phys-s01'),
          answer('ev_1', 10, 'phys'),
          answer('ev_2', 20, 'physics'),
          answer('ev_4', 40, 'phys:m'),
        ]),
      );
      const all = { subject: null, from: null, limit: 100 };
      const ids = (rows: readonly SharedEvent[]) => rows.map(e => e.eventId);
      assert.deepEqual(ids(await run('t', tx => tx.insight.answers(TN, 'cl_tclass1', all))), ['ev_1', 'ev_2', 'ev_3', 'ev_4']);
      assert.deepEqual(ids(await run('o', tx => tx.insight.answers(TN, 'cl_tclass1', all))), ['ev_1', 'ev_2', 'ev_3', 'ev_4']);
      assert.deepEqual(ids(await run('u', tx => tx.insight.answers(TN, 'cl_tclass1', all))), [], 'another class’s teacher');
      assert.deepEqual(ids(await run('m', tx => tx.insight.answers(TN, 'cl_tclass1', all))), [], 'another learner');
      assert.deepEqual(
        ids(await run('t', tx => tx.insight.answers(TN, 'cl_tclass1', { ...all, subject: 'phys' }))),
        ['ev_1', 'ev_3', 'ev_4'],
        'a subject and its parts, not another that only starts the same',
      );
      assert.deepEqual(ids(await run('t', tx => tx.insight.answers(TN, 'cl_tclass1', { ...all, from: T0 + 20 }))), [
        'ev_2',
        'ev_3',
        'ev_4',
      ]);
      assert.deepEqual(
        ids(await run('t', tx => tx.insight.answers(TN, 'cl_tclass1', { ...all, limit: 2 }))),
        ['ev_3', 'ev_4'],
        'the newest',
      );
      assert.deepEqual(ids(await run('t', tx => tx.insight.answers(TN, 'cl_uclass1', all))), []);
    });

    test('a class’s teachers and the managers plan lessons again, in their own name, for its learners; they read them', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.insight.addReteach(plan('rt_tplan01', 't')));
      await run('o', tx => tx.insight.addReteach(plan('rt_oplan01', 'o', { learners: [], madeAt: T0 + 200 })));
      await assert.rejects(
        run('u', tx => tx.insight.addReteach(plan('rt_uplan01', 'u'))),
        'another class’s teacher',
      );
      await assert.rejects(
        run('l', tx => tx.insight.addReteach(plan('rt_lplan01', 'l'))),
        'a learner',
      );
      await assert.rejects(
        run('t', tx => tx.insight.addReteach(plan('rt_tplan02', 'o'))),
        'in someone else’s name',
      );
      await assert.rejects(
        run('t', tx => tx.insight.addReteach(plan('rt_tplan03', 't', { learners: ['m'] }))),
        'm learns in another class',
      );
      await assert.rejects(
        run('t', tx => tx.insight.addReteach(plan('rt_tplan01', 't'))),
        'once',
      );
      assert.deepEqual(
        (await run('t', tx => tx.insight.reteaches(TN, 'cl_tclass1', 10))).map(r => r.id),
        ['rt_oplan01', 'rt_tplan01'],
      );
      const kept = (await run('o', tx => tx.insight.reteaches(TN, 'cl_tclass1', 1)))[0];
      assert.equal(kept?.id, 'rt_oplan01');
      assert.deepEqual((await run('t', tx => tx.insight.reteaches(TN, 'cl_tclass1', 10)))[1], plan('rt_tplan01', 't'));
      assert.deepEqual(await run('l', tx => tx.insight.reteaches(TN, 'cl_tclass1', 10)), [], 'not the learners');
      assert.deepEqual(await run('u', tx => tx.insight.reteaches(TN, 'cl_tclass1', 10)), []);
    });
  });
}
