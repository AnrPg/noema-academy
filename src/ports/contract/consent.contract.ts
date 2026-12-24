/// <reference types="node" />
/**
 * The ConsentStore contract (plan I1-CONS): every adapter passes it, with the same answers as
 * cloud/sql/institutions/005_consent.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Consent, DpaSignature, GuardianRequest, UnderAge } from '../../contracts/consent.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 10);
const TN = 'tn_cons01';
const consent = (id: string, over: Partial<Consent> = {}): Consent => ({
  id,
  tenantId: TN,
  subjectId: 'l',
  purpose: 'learning_data',
  textVersion: 'learning_data@2026-12-23',
  basis: 'self',
  givenBy: 'l',
  status: 'given',
  givenAt: T0,
  withdrawnBy: null,
  withdrawnAt: null,
  ...over,
});
const mark = (by: string, over: Partial<UnderAge> = {}): UnderAge => ({
  tenantId: TN,
  personId: 'l',
  adultOn: '2029-09-01',
  markedBy: by,
  markedAt: T0,
  ...over,
});
const request = (id: string, by: string): GuardianRequest => ({
  id,
  tenantId: TN,
  subjectId: 'l',
  guardianId: 'g',
  purposes: ['learning_data', 'media'],
  requestedBy: by,
  requestedAt: T0,
});
const dpa = (by: string, version = 'dpa@2026-12-23'): DpaSignature => ({
  tenantId: TN,
  textVersion: version,
  signedBy: by,
  signerName: 'Maria P.',
  signerRole: 'Director',
  signedAt: T0,
});

export function consentContract(name: string, make: TenancyFactory): void {
  describe(`ConsentStore contract: ${name}`, () => {
    test('a learner may mark themselves under age (it only restricts them)', async () => {
      const run = await practice();
      await run('l', tx => tx.consent.markUnderAge(mark('l')));
      assert.equal((await run('o', tx => tx.consent.underAge(TN, 'l')))?.markedBy, 'l');
    });

    // o owns the tenant, a is an admin, l a learner, g l's guardian, t a teacher, x an outsider
    async function practice() {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['a', 'admin'],
        ['l', 'learner'],
        ['g', 'guardian'],
        ['t', 'teacher'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      return run;
    }

    test('the learner consents for themselves, a guardian for the learner; nobody else, and only as given', async () => {
      const run = await practice();
      await run('l', tx => tx.consent.record(consent('cs_000001')));
      await assert.rejects(
        run('g', tx => tx.consent.record(consent('cs_000002', { purpose: 'media', basis: 'guardian', givenBy: 'g', givenAt: T0 + 1 }))),
        'a guardian consents only for a learner marked under age',
      );
      await run('o', tx => tx.consent.markUnderAge(mark('o')));
      await run('g', tx => tx.consent.record(consent('cs_000002', { purpose: 'media', basis: 'guardian', givenBy: 'g', givenAt: T0 + 1 })));
      await assert.rejects(run('t', tx => tx.consent.record(consent('cs_000003', { givenBy: 't', basis: 'guardian' }))));
      await assert.rejects(run('o', tx => tx.consent.record(consent('cs_000003', { givenBy: 'o', basis: 'guardian' }))));
      await assert.rejects(run('g', tx => tx.consent.record(consent('cs_000003', { givenBy: 'g', basis: 'self' }))));
      await assert.rejects(run('l', tx => tx.consent.record(consent('cs_000003', { basis: 'guardian' }))));
      await assert.rejects(run('l', tx => tx.consent.record(consent('cs_000003', { givenBy: 'g', basis: 'guardian' }))));
      await assert.rejects(
        run('l', tx => tx.consent.record(consent('cs_000003', { status: 'withdrawn', withdrawnBy: 'l', withdrawnAt: T0 }))),
      );
      await assert.rejects(run('x', tx => tx.consent.record(consent('cs_000003', { subjectId: 'x', givenBy: 'x' }))));
      for (const who of ['l', 'g', 'o', 'a'])
        assert.deepEqual(
          (await run(who, tx => tx.consent.list(TN, 'l'))).map(c => c.id),
          ['cs_000001', 'cs_000002'],
          `${who} sees both`,
        );
      for (const who of ['t', 'x']) assert.deepEqual(await run(who, tx => tx.consent.list(TN, 'l')), [], `${who} sees none`);
    });

    test('the learner or a guardian withdraws; it is no longer in force for anyone', async () => {
      const run = await practice();
      await run('l', tx => tx.consent.record(consent('cs_000001')));
      assert.equal(await run('t', tx => tx.consent.allows(TN, 'l', 'learning_data')), true);
      assert.equal(await run('x', tx => tx.consent.allows(TN, 'l', 'learning_data')), false, 'an outsider learns nothing');
      assert.deepEqual(await run('t', tx => tx.consent.withdraw(TN, 'l', 'learning_data', T0 + 5)), []);
      assert.deepEqual(await run('o', tx => tx.consent.withdraw(TN, 'l', 'learning_data', T0 + 5)), []);
      const gone = await run('g', tx => tx.consent.withdraw(TN, 'l', 'learning_data', T0 + 5));
      assert.deepEqual(
        gone.map(c => [c.id, c.status, c.withdrawnBy, c.withdrawnAt]),
        [['cs_000001', 'withdrawn', 'g', T0 + 5]],
      );
      assert.equal(await run('t', tx => tx.consent.allows(TN, 'l', 'learning_data')), false);
      assert.deepEqual(await run('l', tx => tx.consent.withdraw(TN, 'l', 'learning_data', T0 + 6)), [], 'once');
      // given again later: in force again
      await run('l', tx => tx.consent.record(consent('cs_000002', { givenAt: T0 + 10 })));
      assert.equal(await run('t', tx => tx.consent.allows(TN, 'l', 'learning_data')), true);
      assert.equal(await run('t', tx => tx.consent.allows(TN, 'l', 'media')), false);
    });

    test('a manager or a guardian marks a learner under age; the learner sees it, a teacher does not', async () => {
      const run = await practice();
      await assert.rejects(run('t', tx => tx.consent.markUnderAge(mark('t'))));
      await assert.rejects(run('x', tx => tx.consent.markUnderAge(mark('x'))));
      await assert.rejects(
        run('o', tx => tx.consent.markUnderAge(mark('a'))),
        'the mark names who made it',
      );
      await run('o', tx => tx.consent.markUnderAge(mark('o')));
      assert.equal((await run('l', tx => tx.consent.underAge(TN, 'l')))?.adultOn, '2029-09-01');
      assert.equal(await run('t', tx => tx.consent.underAge(TN, 'l')), null);
      await assert.rejects(
        run('l', tx => tx.consent.markUnderAge(mark('l', { adultOn: '2026-12-24' }))),
        'a learner does not move their own mark',
      );
      await run('g', tx => tx.consent.markUnderAge(mark('g', { adultOn: null })));
      const now = await run('o', tx => tx.consent.underAge(TN, 'l'));
      assert.equal(now?.adultOn, null);
      assert.equal(now.markedBy, 'g');
    });

    test('a manager or the learner asks a guardian; the guardian sees the request', async () => {
      const run = await practice();
      await run('o', tx => tx.consent.request(request('gq_000001', 'o')));
      await run('l', tx => tx.consent.request(request('gq_000002', 'l')));
      await assert.rejects(run('t', tx => tx.consent.request(request('gq_000003', 't'))));
      await assert.rejects(run('g', tx => tx.consent.request(request('gq_000003', 'g'))));
      assert.deepEqual(
        (await run('g', tx => tx.consent.requests(TN, 'l'))).map(r => [r.id, r.purposes]),
        [
          ['gq_000001', ['learning_data', 'media']],
          ['gq_000002', ['learning_data', 'media']],
        ],
      );
      assert.deepEqual(await run('t', tx => tx.consent.requests(TN, 'l')), []);
    });

    test('only the owner signs the DPA, once per version; every member sees it', async () => {
      const run = await practice();
      assert.equal(await run('t', tx => tx.consent.dpa(TN)), null);
      await assert.rejects(
        run('a', tx => tx.consent.signDpa(dpa('a'))),
        'an admin does not sign',
      );
      await assert.rejects(
        run('o', tx => tx.consent.signDpa(dpa('a'))),
        'the signature names the signer',
      );
      assert.equal(await run('o', tx => tx.consent.signDpa(dpa('o'))), true);
      assert.equal(await run('o', tx => tx.consent.signDpa(dpa('o'))), false, 'a version is signed once');
      assert.equal(
        await run('o', tx => tx.consent.signDpa({ ...dpa('o', 'dpa@2027-01-10'), signedAt: T0 + 9, textSha256: 'c'.repeat(64) })),
        true,
      );
      assert.equal(await run('o', tx => tx.consent.signDpa({ ...dpa('o'), signedAt: T0 + 10 })), false, 'an older version too');
      for (const who of ['t', 'l', 'g', 'a']) assert.equal((await run(who, tx => tx.consent.dpa(TN)))?.textVersion, 'dpa@2027-01-10');
      assert.equal((await run('o', tx => tx.consent.dpa(TN)))?.textSha256, 'c'.repeat(64), 'S1-30: the SHA-256 of the text signed is kept');
      assert.equal(await run('x', tx => tx.consent.dpa(TN)), null);
    });
  });
}
