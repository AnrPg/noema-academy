/// <reference types="node" />
/**
 * The ItemStatsStore and ItemStatsWork contract (plan LX-QUAL, docs/adr/048): every adapter passes it, with the same
 * answers as cloud/sql/institutions/025_quality.sql and the generated policies. `make()` gives a fresh, empty unit of
 * work and the worker's side over the same data.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { ItemStat, ItemStatsScope } from '../../contracts/quality.ts';
import type { ShareContract, SharedEvent } from '../../contracts/share.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import type { ItemStatsWork } from '../quality.ts';
import { T0, TN, assignmentSchool } from './assignments.contract.ts';

export type QualityFactory = () => Promise<{ readonly transact: TenancyUnitOfWork; readonly work: ItemStatsWork }>;

const LEARNERS = ['l', 'l2', 'l3', 'l4', 'l5'];
const hlc = (n: number): string => `${String(T0 + n).padStart(15, '0')}-00000-dev1`;
const contract = (person: string): ShareContract => ({
  id: `sc_q${person}00001`,
  tenantId: TN,
  enrolmentId: `en_${person}1`,
  personId: person,
  classId: 'cl_tclass1',
  subjects: ['math'],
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
});
const answer = (person: string, n: number, item: string, ok: boolean, choice: number): SharedEvent => ({
  tenantId: TN,
  contractId: `sc_q${person}00001`,
  enrolmentId: `en_${person}1`,
  personId: person,
  classId: 'cl_tclass1',
  eventId: `ev_${person}_${String(n)}`,
  type: 'answer.given',
  subject: 'math',
  item,
  day: '2026-12-23',
  hlc: hlc(n),
  detail: 'raw',
  data: { ok, choice, ms: 8000 },
  receivedAt: T0 + 100 + n,
});
const stat = (item: string, flags: ItemStat['flags'] = []): ItemStat => ({
  item,
  n: 5,
  p: 6000,
  d: 2000,
  medianMs: 8000,
  helped: 0,
  options: [{ option: '0', key: true, n: 3, share: 6000, upper: 10000, lower: 0, flags: [] }],
  flags,
  voided: flags.includes('chosen_by_best'),
});
const event = (id: string): CloudEvent => ({
  specversion: '1.0',
  id,
  source: '/noema/library',
  type: 'noema.library.DistractorFlagged.v1',
  subject: 'math/q1',
  time: new Date(T0).toISOString(),
  datacontenttype: 'application/json',
  tenantid: TN,
  data: { tenantId: TN, subject: 'math', item: 'q1', flag: 'unused' },
});

/** the assignments' school, with five learners in t's class who share their answers in math */
async function qualitySchool(transact: TenancyUnitOfWork) {
  const run = await assignmentSchool(() => transact);
  for (const p of LEARNERS.slice(1)) {
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId: p, roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
    await run(p, tx => tx.enrolment.accept('ABCDEFGH', `en_${p}1`, T0 + 1));
  }
  for (const p of LEARNERS) {
    await run('t', tx => tx.share.propose(contract(p)));
    await run(p, tx => tx.share.setStatus(`sc_q${p}00001`, 'proposed', 'accepted', T0 + 2));
  }
  return run;
}

export function qualityContract(name: string, make: QualityFactory): void {
  describe(`ItemStatsStore contract: ${name}`, () => {
    test('the worker finds the scopes with new answers, reads them in order, saves and is done until more come', async () => {
      const { transact, work } = await make();
      const run = await qualitySchool(transact);
      assert.deepEqual(await work.due(10), [], 'nothing shared yet');
      for (const [i, p] of LEARNERS.entries())
        await run(p, tx => tx.share.receive([answer(p, i * 10 + 2, 'q1', i > 1, i > 1 ? 0 : 1), answer(p, i * 10 + 1, 'q2', true, 0)]));
      const due = await work.due(10);
      assert.deepEqual(
        due.map(r => `${r.classId ?? '*'}|${r.subject}`).sort(),
        ['*|math', 'cl_tclass1|math'],
        'the class, and the whole tenant',
      );
      const a = await work.answers({ tenantId: TN, classId: 'cl_tclass1', subject: 'math' });
      assert.equal(a.answers.length, 10);
      assert.equal(a.through, T0 + 100 + 42);
      assert.deepEqual(
        a.answers.slice(0, 2).map(x => `${x.person}:${x.item}:${x.choice ?? ''}:${String(x.ok)}`),
        ['l:q2:0:true', 'l:q1:1:false'],
        'in the log’s order, the choice as text',
      );
      const scope: ItemStatsScope = {
        tenantId: TN,
        classId: 'cl_tclass1',
        subject: 'math',
        learners: 5,
        answers: 10,
        hidden: 0,
        rounds: 1,
        through: a.through,
        computedAt: T0 + 1000,
      };
      await work.save(scope, [stat('q1', ['unused']), stat('q2')], [event('ev_flag0001')]);
      assert.deepEqual(
        (await work.current({ tenantId: TN, classId: 'cl_tclass1', subject: 'math' })).map(i => i.item),
        ['q1', 'q2'],
      );
      assert.deepEqual(
        (await work.due(10)).map(r => r.classId),
        [null],
        'the class is done; the tenant is not yet',
      );
      // a new answer makes the class due again
      await run('l', tx => tx.share.receive([answer('l', 99, 'q3', true, 0)]));
      assert.equal((await work.due(10)).filter(r => r.classId === 'cl_tclass1').length, 1);
      // saving again replaces the scope's exercises
      await work.save({ ...scope, through: T0 + 199, computedAt: T0 + 2000 }, [stat('q2')], []);
      assert.deepEqual(
        (await work.current({ tenantId: TN, classId: 'cl_tclass1', subject: 'math' })).map(i => i.item),
        ['q2'],
      );
    });

    test('the class’s teachers and the managers read the class’s statistics; the whole tenant’s only managers', async () => {
      const { transact, work } = await make();
      const run = await qualitySchool(transact);
      const cls = { tenantId: TN, classId: 'cl_tclass1', subject: 'math' };
      const all = { tenantId: TN, classId: null, subject: 'math' };
      const scope = (classId: string | null): ItemStatsScope => ({
        tenantId: TN,
        classId,
        subject: 'math',
        learners: 5,
        answers: 5,
        hidden: 1,
        rounds: 2,
        through: T0,
        computedAt: T0 + 1000,
      });
      await work.save(scope('cl_tclass1'), [stat('q1', ['chosen_by_best', 'negative_discrimination'])], []);
      await work.save(scope(null), [stat('q1')], []);
      const read = (p: string, ref: typeof cls | typeof all) => run(p, tx => tx.quality.items(ref));
      const got = (await read('t', cls))[0];
      assert.ok(got, 'the class’s teacher');
      assert.deepEqual(got.flags, ['chosen_by_best', 'negative_discrimination']);
      assert.equal(got.voided, true);
      assert.deepEqual(got.options[0]?.key, true);
      assert.equal((await run('t', tx => tx.quality.scope(cls)))?.rounds, 2);
      assert.equal((await read('o', cls)).length, 1, 'a manager');
      assert.equal((await read('o', all)).length, 1, 'a manager reads the whole tenant');
      assert.deepEqual(
        (await run('o', tx => tx.quality.scopes(TN, null))).map(s => s.subject),
        ['math'],
      );
      for (const p of ['u', 'l', 'm', 'x']) assert.deepEqual(await read(p, cls), [], `not ${p}`);
      assert.deepEqual(await read('t', all), [], 'a teacher does not read the whole tenant');
      assert.equal(await run('l', tx => tx.quality.scope(cls)), null);
      // the voided exercises in one read (R2-S2-08), as the person may read them
      assert.deepEqual(await run('t', tx => tx.quality.voided(TN, 'cl_tclass1', null)), [{ subject: 'math', item: 'q1' }]);
      assert.deepEqual(await run('t', tx => tx.quality.voided(TN, 'cl_tclass1', 'other')), [], 'only the subject asked for');
      assert.deepEqual(await run('u', tx => tx.quality.voided(TN, 'cl_tclass1', null)), [], 'not another class’s teacher');
    });

    test('nobody but the worker writes them, and a person cannot call the worker’s side', async () => {
      const { transact } = await make();
      const run = await qualitySchool(transact);
      const store = await run('o', tx => Promise.resolve(Object.keys(tx.quality).sort()));
      assert.deepEqual(store, ['items', 'scope', 'scopes', 'voided'], 'the person’s store only reads');
    });
  });
}
