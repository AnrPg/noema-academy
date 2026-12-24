/// <reference types="node" />
/**
 * The ShareStore contract (plan E1-SHARE): every adapter passes it, with the same answers as
 * cloud/sql/institutions/009_share.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { ShareContract, SharedEvent } from '../../contracts/share.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 10);
const TN = 'tn_share01';
const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
const invite = (id: string, code: string, classId: string, by: string): Invitation => ({
  id,
  tenantId: TN,
  code,
  role: 'learner',
  classId,
  maxUses: 10,
  uses: 0,
  expiresAt: T0 + 86_400_000,
  status: 'active',
  createdBy: by,
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const contract = (id: string, enrolmentId: string, personId: string, classId: string, by: string): ShareContract => ({
  id,
  tenantId: TN,
  enrolmentId,
  personId,
  classId,
  subjects: ['math'],
  types: ['answer.given'],
  detail: 'raw',
  from: T0,
  until: null,
  status: 'proposed',
  proposedBy: by,
  proposedAt: T0,
  acceptedAt: null,
  endedBy: null,
  endedAt: null,
});
const shared = (c: ShareContract, eventId: string, hlc: string): SharedEvent => ({
  tenantId: TN,
  contractId: c.id,
  enrolmentId: c.enrolmentId,
  personId: c.personId,
  classId: c.classId,
  eventId,
  type: 'answer.given',
  subject: 'math',
  item: 'q1',
  day: '2026-12-23',
  hlc,
  detail: 'raw',
  data: { correct: true },
  receivedAt: T0 + 5,
});
const hlc = (n: number): string => `${String(T0 + n).padStart(15, '0')}-00000-dev1`;

export function shareContract(name: string, make: TenancyFactory): void {
  describe(`ShareStore contract: ${name}`, () => {
    // o owns the tenant, t and u teach, l and m learn; t's class has l, u's class has m
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['l', 'learner'],
        ['m', 'learner'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.consent.signDpa({
          tenantId: TN,
          textVersion: 'dpa@2026-12-23',
          signedBy: 'o',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      await run('t', tx => tx.classroom.createSpace(space('cl_tclass1', 't')));
      await run('u', tx => tx.classroom.createSpace(space('cl_uclass1', 'u')));
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_tclass1', 'ABCDEFGH', 'cl_tclass1', 't')));
      await run('u', tx => tx.enrolment.createInvitation(invite('iv_uclass1', 'BCDEFGHJ', 'cl_uclass1', 'u')));
      await run('l', tx => tx.enrolment.accept('ABCDEFGH', 'en_l1', T0 + 1));
      await run('m', tx => tx.enrolment.accept('BCDEFGHJ', 'en_m1', T0 + 1));
      return run;
    }

    test('a teacher of the class or a manager proposes; the learner, another teacher or another learner cannot', async () => {
      const run = await school();
      await run('t', tx => tx.share.propose(contract('sc_tshare1', 'en_l1', 'l', 'cl_tclass1', 't')));
      await run('o', tx => tx.share.propose(contract('sc_oshare1', 'en_l1', 'l', 'cl_tclass1', 'o')));
      await assert.rejects(run('u', tx => tx.share.propose(contract('sc_ushare1', 'en_l1', 'l', 'cl_tclass1', 'u'))));
      await assert.rejects(run('l', tx => tx.share.propose(contract('sc_lshare1', 'en_l1', 'l', 'cl_tclass1', 'l'))));
      await assert.rejects(run('m', tx => tx.share.propose(contract('sc_mshare1', 'en_l1', 'l', 'cl_tclass1', 'm'))));
      // in someone else's name
      await assert.rejects(run('t', tx => tx.share.propose(contract('sc_tshare2', 'en_l1', 'l', 'cl_tclass1', 'o'))));
    });

    test('the learner, the class’s teacher and the managers see a contract; nobody else', async () => {
      const run = await school();
      await run('t', tx => tx.share.propose(contract('sc_tshare1', 'en_l1', 'l', 'cl_tclass1', 't')));
      for (const p of ['l', 't', 'o']) assert.equal((await run(p, tx => tx.share.contract('sc_tshare1')))?.id, 'sc_tshare1', p);
      for (const p of ['u', 'm']) assert.equal(await run(p, tx => tx.share.contract('sc_tshare1')), null, p);
      assert.deepEqual(
        (await run('l', tx => tx.share.mine(TN))).map(c => c.id),
        ['sc_tshare1'],
      );
      assert.deepEqual(await run('m', tx => tx.share.mine(TN)), []);
      assert.deepEqual(
        (await run('t', tx => tx.share.contracts(TN, 'en_l1'))).map(c => c.id),
        ['sc_tshare1'],
      );
      assert.deepEqual(await run('u', tx => tx.share.contracts(TN, 'en_l1')), []);
    });

    test('a status moves only from the state named; the learner accepts, a teacher ends', async () => {
      const run = await school();
      await run('t', tx => tx.share.propose(contract('sc_tshare1', 'en_l1', 'l', 'cl_tclass1', 't')));
      assert.equal(await run('l', tx => tx.share.setStatus('sc_tshare1', 'accepted', 'ended', T0 + 2)), false);
      assert.equal(await run('l', tx => tx.share.setStatus('sc_tshare1', 'proposed', 'accepted', T0 + 2)), true);
      const c = await run('l', tx => tx.share.contract('sc_tshare1'));
      assert.equal(c?.status, 'accepted');
      assert.equal(c.acceptedAt, T0 + 2);
      assert.equal(await run('u', tx => tx.share.setStatus('sc_tshare1', 'accepted', 'ended', T0 + 3)), false);
      assert.equal(await run('t', tx => tx.share.setStatus('sc_tshare1', 'accepted', 'ended', T0 + 3)), true);
      const e = await run('o', tx => tx.share.contract('sc_tshare1'));
      assert.equal(e?.status, 'ended');
      assert.equal(e.endedBy, 't');
      assert.equal(e.endedAt, T0 + 3);
    });

    test('the learner’s events are kept once, read in time order by the learner and the teacher, totalled', async () => {
      const run = await school();
      const c = contract('sc_tshare1', 'en_l1', 'l', 'cl_tclass1', 't');
      await run('t', tx => tx.share.propose(c));
      await run('l', tx => tx.share.setStatus('sc_tshare1', 'proposed', 'accepted', T0 + 2));
      const batch = [shared(c, 'ev_b', hlc(20)), shared(c, 'ev_a', hlc(10)), shared(c, 'ev_c', hlc(20))];
      assert.equal(await run('l', tx => tx.share.receive(batch)), 3);
      assert.equal(await run('l', tx => tx.share.receive(batch.slice(0, 2))), 0);
      // only the learner sends their own
      await assert.rejects(run('t', tx => tx.share.receive([shared(c, 'ev_t', hlc(30))])));
      for (const p of ['l', 't', 'o'])
        assert.deepEqual(
          (await run(p, tx => tx.share.events('sc_tshare1', null, 10))).map(e => e.eventId),
          ['ev_a', 'ev_b', 'ev_c'],
          p,
        );
      assert.deepEqual(
        (await run('t', tx => tx.share.events('sc_tshare1', { hlc: hlc(20), eventId: 'ev_b' }, 10))).map(e => e.eventId),
        ['ev_c'],
      );
      assert.deepEqual(await run('u', tx => tx.share.events('sc_tshare1', null, 10)), []);
      const totals = await run('t', tx => tx.share.totals('sc_tshare1'));
      assert.deepEqual(totals, [{ type: 'answer.given', count: 3, lastAt: T0 + 5 }]);
      assert.deepEqual(await run('m', tx => tx.share.totals('sc_tshare1')), []);
      const got = (await run('t', tx => tx.share.events('sc_tshare1', null, 1)))[0];
      assert.deepEqual(got?.data, { correct: true });
      assert.equal(got.receivedAt, T0 + 5);
    });

    test('a contract carries its enrolment’s class; an event its contract’s enrolment, class and detail', async () => {
      const run = await school();
      // m's enrolment is in u's class: t cannot file it under t's class, nor without a class
      await assert.rejects(run('t', tx => tx.share.propose({ ...contract('sc_tshare3', 'en_m1', 'm', 'cl_tclass1', 't') })));
      await assert.rejects(run('o', tx => tx.share.propose({ ...contract('sc_oshare3', 'en_l1', 'l', 'cl_uclass1', 'o') })));
      const c = contract('sc_tshare1', 'en_l1', 'l', 'cl_tclass1', 't');
      await run('t', tx => tx.share.propose(c));
      await assert.rejects(run('l', tx => tx.share.receive([{ ...shared(c, 'ev_x', hlc(1)), classId: 'cl_uclass1' }])));
      await assert.rejects(run('l', tx => tx.share.receive([{ ...shared(c, 'ev_y', hlc(1)), detail: 'aggregate' }])));
      assert.deepEqual(await run('l', tx => tx.share.events('sc_tshare1', null, 10)), []);
    });

    test('a daily total is replaced by the newer total; a raw event never changes', async () => {
      const run = await school();
      const raw = contract('sc_tshare1', 'en_l1', 'l', 'cl_tclass1', 't');
      const agg = { ...contract('sc_tshare2', 'en_l1', 'l', 'cl_tclass1', 't'), detail: 'aggregate' as const };
      await run('t', tx => tx.share.propose(raw));
      await run('t', tx => tx.share.propose(agg));
      // S1-20: nothing goes under a contract the learner has not accepted
      await assert.rejects(run('l', tx => tx.share.receive([shared(raw, 'ev_early', hlc(1))])));
      await run('l', tx => tx.share.setStatus('sc_tshare1', 'proposed', 'accepted', T0 + 1));
      await run('l', tx => tx.share.setStatus('sc_tshare2', 'proposed', 'accepted', T0 + 1));
      const row = (n: number): SharedEvent => ({
        ...shared(agg, 'agg:2026-12-23:math:answer.given', hlc(n)),
        item: null,
        detail: 'aggregate',
        data: { count: n, correct: 0 },
      });
      assert.equal(await run('l', tx => tx.share.receive([row(2)])), 1);
      assert.equal(await run('l', tx => tx.share.receive([row(2)])), 0);
      assert.equal(await run('l', tx => tx.share.receive([row(3)])), 1);
      assert.deepEqual((await run('t', tx => tx.share.events('sc_tshare2', null, 10)))[0]?.data, { count: 3, correct: 0 });
      // S2-18: an older total delivered late (the device's outbox out of order) never replaces the newer one
      assert.equal(await run('l', tx => tx.share.receive([row(2)])), 0);
      assert.deepEqual((await run('t', tx => tx.share.events('sc_tshare2', null, 10)))[0]?.data, { count: 3, correct: 0 });
      // the same row twice in one batch: the newer stamp stands, kept once
      assert.equal(await run('l', tx => tx.share.receive([row(6), row(5)])), 1);
      const six = (await run('t', tx => tx.share.events('sc_tshare2', null, 10)))[0];
      assert.deepEqual(six?.data, { count: 6, correct: 0 });
      assert.equal(six.hlc, hlc(6));
      assert.equal(await run('l', tx => tx.share.receive([shared(raw, 'ev_a', hlc(1))])), 1);
      assert.equal(await run('l', tx => tx.share.receive([{ ...shared(raw, 'ev_a', hlc(1)), data: { correct: false } }])), 0);
      assert.deepEqual((await run('t', tx => tx.share.events('sc_tshare1', null, 10)))[0]?.data, { correct: true });
      // a raw event twice in one batch is kept once, as first sent
      const twice = shared(raw, 'ev_twice', hlc(4));
      assert.equal(await run('l', tx => tx.share.receive([twice, { ...twice, data: { correct: false } }, shared(raw, 'ev_b', hlc(5))])), 2);
      assert.deepEqual(
        (await run('t', tx => tx.share.events('sc_tshare1', null, 10))).map(e => [e.eventId, e.data]),
        [
          ['ev_a', { correct: true }],
          ['ev_twice', { correct: true }],
          ['ev_b', { correct: true }],
        ],
      );
      // the totals of several contracts in one read (S2-16): only those the reader may see
      const many = await run('t', tx => tx.share.totalsOf(['sc_tshare1', 'sc_tshare2', 'sc_nosuch1']));
      assert.deepEqual([...many.keys()].sort(), ['sc_tshare1', 'sc_tshare2']);
      assert.deepEqual(many.get('sc_tshare1'), [{ type: 'answer.given', count: 3, lastAt: T0 + 5 }]);
      assert.deepEqual(many.get('sc_tshare2'), await run('t', tx => tx.share.totals('sc_tshare2')));
      assert.equal((await run('m', tx => tx.share.totalsOf(['sc_tshare1', 'sc_tshare2']))).size, 0);
      assert.equal((await run('l', tx => tx.share.totalsOf([]))).size, 0);
      // S1-20: a contract moves only forward; an ended one takes no more events
      assert.equal(await run('t', tx => tx.share.setStatus('sc_tshare1', 'accepted', 'ended', T0 + 6)), true);
      await assert.rejects(run('l', tx => tx.share.setStatus('sc_tshare1', 'ended', 'accepted', T0 + 7)));
      await assert.rejects(run('l', tx => tx.share.receive([shared(raw, 'ev_late', hlc(9))])));
    });

    test('a member may write while no erasure of theirs is open', async () => {
      const run = await school();
      assert.equal(await run('l', tx => tx.share.writable(TN)), true);
    });
  });
}
