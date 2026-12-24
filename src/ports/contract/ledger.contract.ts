/// <reference types="node" />
/**
 * The LedgerStore contract (plan T1-TUT, docs/adr/043): every adapter passes it, with the same answers as
 * cloud/sql/institutions/020_payments.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { LedgerEntry, LessonPackage } from '../../contracts/payments.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { H, T0, TN, booking, client, practice } from './tutoring.contract.ts';

const entry = (id: string, over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id,
  tenantId: TN,
  tutorId: 't',
  clientId: 'ct_tl00001',
  learnerId: 'l',
  kind: 'charge',
  category: 'other',
  amount: 2500,
  currency: 'EUR',
  bookingId: null,
  packageId: null,
  paymentId: null,
  provider: 'manual',
  providerRef: null,
  description: '',
  recordedBy: 't',
  recordedAt: T0,
  ...over,
});
const pack = (id: string, over: Partial<LessonPackage> = {}): LessonPackage => ({
  id,
  tenantId: TN,
  tutorId: 't',
  clientId: 'ct_tl00001',
  learnerId: 'l',
  lessons: 2,
  amount: 4000,
  currency: 'EUR',
  boughtAt: T0,
  expiresAt: null,
  ...over,
});

export function ledgerContract(name: string, make: TenancyFactory): void {
  describe(`LedgerStore contract: ${name}`, () => {
    test('the client’s tutor writes; tutor, learner, paying guardian and managers read; never another tutor', async () => {
      const run = await practice(make);
      await run('t', tx => tx.tutoring.addClient(client('ct_tl00001', 'l', 't', { payer: 'guardian', guardianId: 'g' })));
      await run('u', tx => tx.tutoring.addClient(client('ct_um00001', 'm', 'u')));
      await assert.rejects(
        run('u', tx => tx.ledger.append([entry('le_byu00001', { tutorId: 'u', recordedBy: 'u' })])),
        'another tutor charges nobody of t',
      );
      await assert.rejects(
        run('l', tx => tx.ledger.append([entry('le_byl00001', { recordedBy: 'l' })])),
        'the learner writes nothing',
      );
      await run('t', tx =>
        tx.ledger.append([entry('le_c0000001'), entry('le_p0000001', { kind: 'payment', category: 'cash', amount: 1000 })]),
      );
      for (const p of ['t', 'l', 'g', 'o'])
        assert.deepEqual(
          (await run(p, tx => tx.ledger.entries('ct_tl00001'))).map(e => e.id),
          ['le_c0000001', 'le_p0000001'],
          `${p} reads them`,
        );
      assert.equal((await run('t', tx => tx.ledger.entries('ct_tl00001')))[0]?.learnerId, 'l', 'the learner is copied');
      for (const p of ['u', 'm', 'x']) assert.deepEqual(await run(p, tx => tx.ledger.entries('ct_tl00001')), [], `${p} reads none`);
      await assert.rejects(
        run('t', tx => tx.ledger.append([entry('le_c0000002'), entry('le_c0000001')])),
        'all or none: a second entry of the same id',
      );
      assert.equal((await run('t', tx => tx.ledger.entries('ct_tl00001'))).length, 2, 'none was written');
    });

    test('a booking is charged once; a covered lesson needs a lesson left; a refund never passes its payment', async () => {
      const run = await practice(make);
      const cl = client('ct_tl00001', 'l');
      await run('t', tx => tx.tutoring.addClient(cl));
      const start = T0 + 48 * H;
      await run('t', tx => tx.tutoring.book(booking('bk_l000001', cl, start, 't')));
      await run('t', tx => tx.tutoring.book(booking('bk_l000002', cl, start + 2 * H, 't')));
      await run('t', tx => tx.tutoring.book(booking('bk_l000003', cl, start + 4 * H, 't')));
      await assert.rejects(
        run('t', tx => tx.ledger.append([entry('le_late0001', { category: 'late_cancel', bookingId: 'bk_l000001' })])),
        'no late cancelling of a confirmed lesson',
      );
      await run('t', tx => tx.ledger.addPackage(pack('pk_pack0001')));
      await assert.rejects(
        run('u', tx => tx.ledger.addPackage(pack('pk_pack0002', { tutorId: 'u' }))),
        'a package only of one’s own client',
      );
      assert.deepEqual(
        (await run('l', tx => tx.ledger.packages('ct_tl00001'))).map(p => [p.id, p.learnerId]),
        [['pk_pack0001', 'l']],
      );
      const covered = (id: string, b: string) => entry(id, { category: 'lesson', amount: 0, bookingId: b, packageId: 'pk_pack0001' });
      await run('t', tx => tx.ledger.append([covered('le_cov00001', 'bk_l000001')]));
      await assert.rejects(
        run('t', tx => tx.ledger.append([covered('le_cov00002', 'bk_l000001')])),
        'a second charge of the booking',
      );
      await run('t', tx => tx.ledger.append([covered('le_cov00003', 'bk_l000002')]));
      await assert.rejects(
        run('t', tx => tx.ledger.append([covered('le_cov00004', 'bk_l000003')])),
        'both lessons of the package are used',
      );
      await run('t', tx => tx.ledger.append([entry('le_pay00001', { kind: 'payment', category: 'bank_transfer', amount: 3000 })]));
      const refund = (id: string, amount: number) =>
        entry(id, { kind: 'refund', category: 'bank_transfer', amount, paymentId: 'le_pay00001' });
      await run('t', tx => tx.ledger.append([refund('le_ref00001', 2000)]));
      await assert.rejects(
        run('t', tx => tx.ledger.append([refund('le_ref00002', 1001)])),
        'never more than was paid',
      );
      await run('t', tx => tx.ledger.append([refund('le_ref00003', 1000)]));
      await assert.rejects(
        run('t', tx => tx.ledger.append([entry('le_ref00004', { kind: 'refund', category: 'cash', amount: 1, paymentId: 'le_cov00001' })])),
        'a refund gives back a payment',
      );
      assert.equal((await run('t', tx => tx.ledger.entries('ct_tl00001'))).length, 5);
    });

    test('an erasure keeps a client with money on record, anonymised, until the sweep after tutor_ledger', async () => {
      const run = await practice(make);
      // in the past (Postgres never sweeps later than its own clock)
      const DAY = 86_400_000;
      const long = T0 - 2300 * DAY;
      await run('t', tx => tx.tutoring.addClient(client('ct_tl00001', 'l', 't', { payer: 'guardian', guardianId: 'g', createdAt: long })));
      await run('t', tx => tx.tutoring.addClient(client('ct_tm00001', 'm', 't', { createdAt: long })));
      await run('t', tx => tx.ledger.append([entry('le_old00001', { recordedAt: long })]));
      const asked = {
        id: 'er_tl00001',
        tenantId: TN,
        subjectId: 'l',
        requestedBy: 'l',
        status: 'requested' as const,
        createdAt: T0,
        finishedAt: null,
      };
      assert.equal(await run('l', tx => tx.retention.requestErasure(asked)), true);
      const step = await run('l', tx => tx.retention.eraseStep('er_tl00001', 'enrolment', T0));
      assert.ok(step);
      assert.equal(step.anonymised['tutor_ledger'], 1, 'the entry stays');
      assert.equal(step.anonymised['tutor_clients'], 1);
      assert.ok(
        step.retained.some(x => x.startsWith('tutor_ledger:')),
        'and says why',
      );
      const kept = await run('t', tx => tx.ledger.entries('ct_tl00001'));
      assert.equal((await run('t', tx => tx.tutoring.client('ct_tl00001')))?.name, 'erased', 'the client keeps no name');
      assert.equal(await run('l', tx => tx.tutoring.client('ct_tl00001')), null, 'and the learner reads it no more');
      assert.deepEqual(
        kept.map(e => [e.id, e.learnerId]),
        [['le_old00001', 'erased:er_tl00001']],
        'naming nobody',
      );
      assert.equal((await run('service:retention', tx => tx.retention.sweep(T0 - 2400 * DAY)))['tutor_ledger'], 0, 'within its period');
      assert.equal((await run('service:retention', tx => tx.retention.sweep(T0 - DAY)))['tutor_ledger'], 1, 'then it goes');
      assert.equal((await run('t', tx => tx.ledger.entries('ct_tl00001'))).length, 0, 'with its books');
      assert.equal(await run('t', tx => tx.tutoring.client('ct_tl00001')), null, 'the client too');
      assert.equal((await run('t', tx => tx.tutoring.client('ct_tm00001')))?.name, 'Client m', 'a client never erased is not swept');
    });
  });
}
