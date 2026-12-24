/// <reference types="node" />
/**
 * The progress reports of the TutoringStore (docs/adr/044): every adapter passes it, with the same answers as
 * cloud/sql/institutions/021_reports.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProgressReport } from '../../contracts/tutoring.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN, client, practice } from './tutoring.contract.ts';

const report = (id: string, over: Partial<ProgressReport> = {}): ProgressReport => ({
  id,
  tenantId: TN,
  tutorId: 't',
  clientId: 'ct_tl00001',
  learnerId: 'l',
  from: T0 - 30 * 86_400_000,
  to: T0,
  figures: { lessons: 3, minutes: 180, cancelled: 1, lateCancelled: 0, upcoming: 0, balances: [{ currency: 'EUR', owed: 2500 }] },
  message: 'Good month',
  status: 'draft',
  recipients: [],
  createdAt: T0,
  sentAt: null,
  ...over,
});

export function tutorReportsContract(name: string, make: TenancyFactory): void {
  describe(`TutoringStore reports contract: ${name}`, () => {
    test('a draft is the tutor’s alone; sent once, then read by the learner, the guardian and managers', async () => {
      const run = await practice(make);
      await run('t', tx => tx.tutoring.addClient(client('ct_tl00001', 'l', 't', { payer: 'guardian', guardianId: 'g' })));
      await assert.rejects(
        run('u', tx => tx.tutoring.addReport(report('rp_byu00001', { tutorId: 'u' }))),
        'no report on another tutor’s client',
      );
      await assert.rejects(
        run('t', tx => tx.tutoring.addReport(report('rp_sent0001', { status: 'sent', sentAt: T0, recipients: ['l'] }))),
        'made a draft, never sent at once',
      );
      await run('t', tx => tx.tutoring.addReport(report('rp_draft001')));
      assert.deepEqual(await run('t', tx => tx.tutoring.report('rp_draft001')), report('rp_draft001'));
      for (const p of ['l', 'g', 'o', 'u', 'm'])
        assert.equal(await run(p, tx => tx.tutoring.report('rp_draft001')), null, `${p} reads no draft`);
      assert.equal(await run('l', tx => tx.tutoring.sendReport('rp_draft001', T0 + 1, ['l'])), false, 'the learner sends nothing');
      assert.equal(await run('t', tx => tx.tutoring.sendReport('rp_draft001', T0 + 1, ['l', 'g'])), true);
      assert.equal(await run('t', tx => tx.tutoring.sendReport('rp_draft001', T0 + 2, ['l'])), false, 'sent once');
      const sent = await run('g', tx => tx.tutoring.report('rp_draft001'));
      assert.equal(sent?.status, 'sent');
      assert.equal(sent.sentAt, T0 + 1);
      assert.deepEqual(sent.recipients, ['l', 'g']);
      assert.equal(sent.message, 'Good month', 'as previewed');
      for (const p of ['l', 'o']) assert.equal((await run(p, tx => tx.tutoring.reports('ct_tl00001'))).length, 1, `${p} reads it`);
      for (const p of ['u', 'm', 'x']) assert.deepEqual(await run(p, tx => tx.tutoring.reports('ct_tl00001')), [], `${p} reads none`);
      assert.equal(
        await run('t', tx => tx.tutoring.dropDrafts('ct_tl00001', T0 - 30 * 86_400_000, T0)),
        0,
        'a sent report is never removed',
      );
    });

    test('a new preview of the same period replaces the tutor’s own draft (S2-29)', async () => {
      const run = await practice(make);
      await run('t', tx => tx.tutoring.addClient(client('ct_tl00001', 'l')));
      await run('t', tx => tx.tutoring.addReport(report('rp_draft001')));
      await run('t', tx => tx.tutoring.addReport(report('rp_other01', { from: T0 - 60 * 86_400_000 })));
      const [from, to] = [T0 - 30 * 86_400_000, T0];
      assert.equal(await run('u', tx => tx.tutoring.dropDrafts('ct_tl00001', from, to)), 0, 'nobody else removes it');
      assert.equal(await run('l', tx => tx.tutoring.dropDrafts('ct_tl00001', from, to)), 0);
      assert.equal(await run('t', tx => tx.tutoring.dropDrafts('ct_tl00001', from, to)), 1);
      assert.deepEqual(
        (await run('t', tx => tx.tutoring.reports('ct_tl00001'))).map(r => r.id),
        ['rp_other01'],
        'the other period’s draft stays',
      );
    });
  });
}
