/// <reference types="node" />
/**
 * The CredentialStore contract (plan C1-CRED, docs/adr/104, 105): every adapter passes it, with the same answers as
 * cloud/sql/institutions/066_credentials.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Award, Credential, MicroCredential, WalletOffer } from '../../contracts/credentials.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';
import type { MicroSweepDue } from '../credentials.ts';

const T0 = Date.UTC(2026, 11, 26, 10);
const TN = 'tn_cred01';
const H = (c: string): string => c.repeat(64);

const micro = (over: Partial<MicroCredential> = {}): MicroCredential => ({
  id: 'mc_000001',
  tenantId: TN,
  unitId: null,
  name: 'Data analysis',
  description: '',
  source: { kind: 'outcomes' },
  criteria: [{ kind: 'outcome', outcomeId: 'lo_1', min: 'mastered' }],
  awardMode: 'review',
  ects: 2,
  eqfLevel: 6,
  language: 'en',
  formats: ['pdf', 'ob3'],
  status: 'active',
  updatedBy: 's',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const credential = (id: string, person: string, index: number, over: Partial<Credential> = {}): Credential => ({
  id,
  tenantId: TN,
  unitId: null,
  personId: person,
  holderName: 'Lena Ivanova',
  kind: 'micro',
  achievement: {
    name: 'Data analysis',
    description: '',
    criteria: 'Mastered lo_1',
    type: 'MicroCredential',
    ects: 2,
    eqfLevel: 6,
    outcomes: [],
    microId: 'mc_000001',
    courseId: null,
    programmeId: null,
  },
  language: 'en',
  formats: ['pdf', 'ob3'],
  statusList: 1,
  statusIndex: index,
  validFrom: T0,
  validUntil: null,
  vc: { type: ['VerifiableCredential', 'OpenBadgeCredential'] },
  jwt: 'a.b.c',
  edc: null,
  words: null,
  pdfDigest: H('c'),
  kid: 'k1',
  awardId: null,
  issuedBy: 's',
  issuedAt: T0,
  revoked: null,
  ...over,
});
const award = (id: string, person: string, over: Partial<Award> = {}): Award => ({
  id,
  tenantId: TN,
  microId: 'mc_000001',
  unitId: null,
  personId: person,
  state: 'held',
  by: 'auto',
  results: [],
  credentialId: null,
  note: '',
  createdBy: 's',
  createdAt: T0,
  decidedBy: null,
  decidedAt: null,
  revision: 1,
  ...over,
});
const offer = (id: string, over: Partial<WalletOffer> = {}): WalletOffer => ({
  id,
  tenantId: TN,
  credentialId: 'cr_0000000000000001',
  personId: 'l',
  codeHash: H('1'),
  txCodeHash: H('2'),
  configurations: ['OpenBadgeCredential_ldp_vc'],
  createdBy: 'l',
  createdAt: T0,
  expiresAt: T0 + 600_000,
  state: 'offered',
  tokenAt: null,
  issuedAt: null,
  holder: null,
  attempts: 0,
  ...over,
});

export function credentialsContract(name: string, make: TenancyFactory, dueOf?: () => MicroSweepDue): void {
  describe(`CredentialStore contract: ${name}`, () => {
    // o owns the tenant, s is the office (staff), t a teacher, l and m learners, g l's guardian; p is outside
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'university' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      for (const [personId, role] of [
        ['s', 'staff'],
        ['t', 'teacher'],
        ['l', 'learner'],
        ['m', 'learner'],
        ['g', 'guardian'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.consent.signDpa({
          tenantId: TN,
          textVersion: 'dpa@2026-12-26',
          signedBy: 'o',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      return run;
    }

    test('micro-credentials: the office defines them, every member reads them, the revision read', async () => {
      const run = await school();
      assert.equal(await run('s', tx => tx.credentials.saveMicro(micro(), 0)), true);
      assert.equal(await run('s', tx => tx.credentials.saveMicro(micro(), 0)), false, 'a new one once');
      await assert.rejects(run('t', tx => tx.credentials.saveMicro(micro({ id: 'mc_000002', updatedBy: 't' }), 0)));
      await assert.rejects(run('l', tx => tx.credentials.saveMicro(micro({ id: 'mc_000002', updatedBy: 'l' }), 0)));
      assert.equal(await run('s', tx => tx.credentials.saveMicro(micro({ name: 'Data 2', revision: 2 }), 2)), false);
      assert.equal(await run('s', tx => tx.credentials.saveMicro(micro({ name: 'Data 2', revision: 2 }), 1)), true);
      const [m] = await run('l', tx => tx.credentials.micros(TN));
      assert.deepEqual([m?.name, m?.criteria, m?.formats, m?.ects], ['Data 2', micro().criteria, ['pdf', 'ob3'], 2]);
      assert.deepEqual(await run('p', tx => tx.credentials.micros(TN)), []);
      assert.deepEqual(await run('l', tx => tx.credentials.micros(TN, { ids: ['mc_zzzzzz'] })), []);
    });

    test('credentials: issued by the office, a status place once, read by the holder and guardian, revoked once', async () => {
      const run = await school();
      await run('s', tx => tx.credentials.saveMicro(micro(), 0));
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000001', 'l', 0)));
      await assert.rejects(
        run('s', tx => tx.credentials.issue(credential('cr_0000000000000002', 'l', 0, { issuedAt: T0 + 1 }))),
        'a place is given once',
      );
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000002', 'l', 1, { issuedAt: T0 + 1 })));
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000003', 'm', 2)));
      await assert.rejects(run('l', tx => tx.credentials.issue(credential('cr_0000000000000004', 'l', 3, { issuedBy: 'l' }))));
      await assert.rejects(run('t', tx => tx.credentials.issue(credential('cr_0000000000000004', 'l', 3, { issuedBy: 't' }))));
      // a free place (phase-5 review S1-14): in the open list, never one given, for a member only
      for (let i = 0; i < 20; i++) {
        const place = await run('t', tx => tx.credentials.takePlace(TN));
        assert.equal(place.list, 1);
        assert.ok(Number.isInteger(place.index) && place.index >= 0 && place.index < 131_072);
        assert.ok(![0, 1, 2].includes(place.index), 'a place given is not given again');
      }
      await assert.rejects(
        run('p', tx => tx.credentials.takePlace(TN)),
        'only a member asks',
      );
      // the classes of a page of learners in one read (review 2 S1-R2-11): running and ended learner enrolments, ids only,
      // for any member; none for someone outside
      for (const id of ['cl_credc01', 'cl_credc02'])
        await run('o', tx => tx.classroom.createSpace({ id, tenantId: TN, title: id, unitId: null, createdBy: 'o', createdAt: T0 }));
      const enrol = (id: string, personId: string, classId: string, role: 'learner' | 'teacher', until: number | null) =>
        run('o', tx =>
          tx.roster.enrol({
            id,
            tenantId: TN,
            personId,
            invitationId: null,
            role,
            classId,
            from: T0,
            until,
            state: until === null ? 'active' : 'dropped',
            unitId: null,
            applicationId: null,
            previousId: null,
            suspendedUntil: null,
            revision: 1,
            updatedAt: T0,
          }),
        );
      await enrol('en_credl0001', 'l', 'cl_credc01', 'learner', null);
      await enrol('en_credl0002', 'l', 'cl_credc02', 'learner', T0 + 5);
      await enrol('en_credt0001', 't', 'cl_credc01', 'teacher', null);
      const classes = await run('t', tx => tx.credentials.learnerClasses(TN, ['l', 'm', 't']));
      assert.deepEqual([...(classes.get('l') ?? [])].sort(), ['cl_credc01', 'cl_credc02'], 'running and ended, a learner’s');
      assert.equal(classes.has('m'), false, 'none: absent');
      assert.equal(classes.has('t'), false, 'a teacher’s enrolment is no learner’s class');
      assert.equal((await run('p', tx => tx.credentials.learnerClasses(TN, ['l']))).size, 0, 'nothing for someone outside');
      assert.deepEqual(
        (await run('l', tx => tx.credentials.credentials(TN, { personId: 'l' }))).map(c => c.id),
        ['cr_0000000000000002', 'cr_0000000000000001'],
      );
      assert.equal((await run('g', tx => tx.credentials.credentials(TN, { personId: 'l' }))).length, 2);
      assert.deepEqual(await run('m', tx => tx.credentials.credentials(TN, { personId: 'l' })), []);
      assert.equal((await run('s', tx => tx.credentials.credentials(TN, { microId: 'mc_000001' }))).length, 3);
      assert.deepEqual(
        (await run('l', tx => tx.credentials.mine())).map(c => c.id),
        ['cr_0000000000000002', 'cr_0000000000000001'],
      );
      const r = { at: T0 + 5, by: 's', reason: 'issued_in_error' as const, note: 'typo' };
      assert.equal(await run('l', tx => tx.credentials.revoke(TN, 'cr_0000000000000001', { ...r, by: 'l' })), false);
      assert.equal(await run('s', tx => tx.credentials.revoke(TN, 'cr_0000000000000001', r)), true);
      assert.equal(await run('s', tx => tx.credentials.revoke(TN, 'cr_0000000000000001', r)), false, 'once');
      const [c] = await run('l', tx => tx.credentials.credentials(TN, { ids: ['cr_0000000000000001'] }));
      assert.deepEqual([c?.revoked, c?.vc, c?.jwt], [r, { type: ['VerifiableCredential', 'OpenBadgeCredential'] }, 'a.b.c']);
      assert.deepEqual(await run('p', tx => tx.credentials.revokedIndexes(TN, 1)), [0]);
      assert.equal(await run('p', tx => tx.credentials.revokedIndexes(TN, 2)), null);
    });

    test('awards: one open per learner, decided by the office, read by the learner', async () => {
      const run = await school();
      await run('s', tx => tx.credentials.saveMicro(micro(), 0));
      await assert.rejects(run('l', tx => tx.credentials.saveAward(award('aw_000009', 'l', { createdBy: 'l' }), 0)));
      assert.equal(await run('s', tx => tx.credentials.saveAward(award('aw_000001', 'l'), 0)), true);
      assert.equal(await run('s', tx => tx.credentials.saveAward(award('aw_000002', 'l'), 0)), false, 'one open');
      assert.equal(await run('s', tx => tx.credentials.saveAward(award('aw_000002', 'm'), 0)), true);
      const declined = award('aw_000001', 'l', { state: 'declined', decidedBy: 's', decidedAt: T0 + 1, revision: 2 });
      assert.equal(await run('s', tx => tx.credentials.saveAward(declined, 2)), false, 'the revision read');
      assert.equal(await run('s', tx => tx.credentials.saveAward(declined, 1)), true);
      assert.equal(await run('s', tx => tx.credentials.saveAward(award('aw_000003', 'l', { createdAt: T0 + 2 }), 0)), true);
      assert.deepEqual(
        (await run('l', tx => tx.credentials.awards(TN, { personId: 'l' }))).map(a => [a.id, a.state]),
        [
          ['aw_000003', 'held'],
          ['aw_000001', 'declined'],
        ],
      );
      assert.deepEqual(await run('m', tx => tx.credentials.awards(TN, { personId: 'l' })), []);
      assert.equal((await run('s', tx => tx.credentials.awards(TN, { microId: 'mc_000001' }))).length, 3);
    });

    test('counts per micro-credential: what the reader may read (phase-5 review S1-10)', async () => {
      const run = await school();
      await run('s', tx => tx.credentials.saveMicro(micro(), 0));
      await run('s', tx => tx.credentials.saveMicro(micro({ id: 'mc_000002', name: 'Other' }), 0));
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000001', 'l', 0)));
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000002', 'm', 1)));
      await run('s', tx => tx.credentials.saveAward(award('aw_000001', 'l'), 0));
      const counts = async (who: string) =>
        (await run(who, tx => tx.credentials.microCounts(TN, ['mc_000001', 'mc_000002']))).map(c => [c.microId, c.issued, c.held]);
      assert.deepEqual(await counts('s'), [
        ['mc_000001', 2, 1],
        ['mc_000002', 0, 0],
      ]);
      assert.deepEqual(await counts('l'), [
        ['mc_000001', 1, 1],
        ['mc_000002', 0, 0],
      ]);
      assert.deepEqual(await counts('p'), []);
      assert.deepEqual(await run('s', tx => tx.credentials.microCounts('tn_other1', ['mc_000001'])), []);
    });

    test(
      'the worker’s sweep: automatic ones claimed once a period, the oldest first (phase-5 review S1-05)',
      { skip: !dueOf },
      async () => {
        const run = await school();
        await run('s', tx => tx.credentials.saveMicro(micro({ awardMode: 'auto' }), 0));
        await run('s', tx => tx.credentials.saveMicro(micro({ id: 'mc_000002', awardMode: 'review' }), 0));
        await run('s', tx => tx.credentials.saveMicro(micro({ id: 'mc_000003', awardMode: 'manual' }), 0));
        await run('s', tx => tx.credentials.saveMicro(micro({ id: 'mc_000004', awardMode: 'auto', status: 'retired' }), 0));
        const due = dueOf?.();
        if (!due) return;
        const DAY = 86_400_000;
        const ids = (xs: readonly { microId: string }[]) => xs.map(x => x.microId);
        assert.deepEqual(await due.micros(TN), [
          { tenantId: TN, microId: 'mc_000001', updatedBy: 's' },
          { tenantId: TN, microId: 'mc_000002', updatedBy: 's' },
        ]);
        assert.deepEqual(await due.micros('tn_other1'), []);
        assert.deepEqual(ids(await due.claim(T0, DAY, 1)), ['mc_000001'], 'at most the limit');
        assert.deepEqual(ids(await due.claim(T0, DAY, 10)), ['mc_000002'], 'a claimed one waits its period');
        assert.deepEqual(await due.claim(T0 + DAY - 1, DAY, 10), []);
        assert.deepEqual(ids(await due.claim(T0 + DAY, DAY, 10)), ['mc_000001', 'mc_000002']);
      },
    );

    test('retention: a wallet offer goes 30 days after its redemption or its end (phase-5 review S1-19)', async () => {
      const run = await school();
      const DAY = 86_400_000;
      await run('s', tx => tx.credentials.saveMicro(micro(), 0));
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000001', 'l', 0)));
      const old = T0 - 40 * DAY;
      await run('l', tx => tx.credentials.addOffer(offer('of_0000000000000001', { createdAt: old, expiresAt: old + 600_000 })));
      await run('l', tx =>
        tx.credentials.addOffer(offer('of_0000000000000002', { codeHash: H('5'), createdAt: T0 - DAY, expiresAt: T0 - DAY + 600_000 })),
      );
      const swept = await run('service:retention', tx => tx.retention.sweep(T0));
      assert.equal(swept['wallet_offers'], 1);
      assert.deepEqual(
        (await run('l', tx => tx.credentials.offers(TN, {}))).map(o => o.id),
        ['of_0000000000000002'],
      );
    });

    test('nobody: the public facts, the issuer once it issued, an offer taken once and redeemed once', async () => {
      const run = await school();
      assert.equal(await run('p', tx => tx.credentials.issuer(TN)), null);
      await run('s', tx => tx.credentials.saveMicro(micro(), 0));
      await run('s', tx => tx.credentials.issue(credential('cr_0000000000000001', 'l', 7)));
      assert.ok((await run('p', tx => tx.credentials.issuer(TN)))?.name);
      const f = await run('p', tx => tx.credentials.publicFacts('cr_0000000000000001'));
      assert.deepEqual(
        [f?.kind, f?.title, f?.holderName, f?.issuedAt, f?.revokedAt, f?.pdfDigest],
        ['credential', 'Data analysis', 'Lena Ivanova', T0, null, H('c')],
      );
      assert.equal(await run('p', tx => tx.credentials.publicFacts('cr_zzzzzzzzzzzzzzzz')), null);
      assert.equal(await run('p', tx => tx.credentials.publicFacts('nonsense')), null);

      await run('l', tx => tx.credentials.addOffer(offer('of_0000000000000001')));
      // an offer is for its credential's holder (phase-5 review S1-18): m's credential is not l's to offer
      await assert.rejects(
        run('l', tx => tx.credentials.addOffer(offer('of_0000000000000009', { credentialId: 'cr_0000000000000003', codeHash: H('8') }))),
      );
      await assert.rejects(run('m', tx => tx.credentials.addOffer(offer('of_0000000000000002', { codeHash: H('3'), createdBy: 't' }))));
      assert.equal((await run('l', tx => tx.credentials.offers(TN, { credentialId: 'cr_0000000000000001' }))).length, 1);
      assert.deepEqual(await run('m', tx => tx.credentials.offers(TN, {})), []);

      assert.deepEqual(await run('p', tx => tx.credentials.peekOffer(H('1'), T0)), {
        tenantId: TN,
        configurations: ['OpenBadgeCredential_ldp_vc'],
        txCode: true,
        expiresAt: T0 + 600_000,
      });
      assert.equal(await run('p', tx => tx.credentials.peekOffer(H('1'), T0 + 600_000)), null, 'expired');
      assert.equal(await run('p', tx => tx.credentials.peekOffer(H('9'), T0)), null);
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('9'), H('2'), T0, 5)), { ok: false, reason: 'invalid' });
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('1'), null, T0, 5)), { ok: false, reason: 'tx_needed' });
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('1'), H('4'), T0, 5)), { ok: false, reason: 'tx_code' });
      assert.equal((await run('l', tx => tx.credentials.offers(TN, {})))[0]?.attempts, 1);
      // another issuer's token endpoint (phase-5 review S1-16): the offer is not taken, nor a wrong code counted
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer('tn_other1', H('1'), H('4'), T0, 5)), {
        ok: false,
        reason: 'invalid',
      });
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer('tn_other1', H('1'), H('2'), T0, 5)), {
        ok: false,
        reason: 'invalid',
      });
      assert.equal((await run('l', tx => tx.credentials.offers(TN, {})))[0]?.attempts, 1);
      assert.equal(await run('p', tx => tx.credentials.redeemOffer('of_0000000000000001', 'did:jwk:x', T0, 300_000)), null);
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('1'), H('2'), T0 + 1, 5)), {
        ok: true,
        offerId: 'of_0000000000000001',
        tenantId: TN,
        configurations: ['OpenBadgeCredential_ldp_vc'],
      });
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('1'), H('2'), T0 + 2, 5)), { ok: false, reason: 'invalid' });
      assert.equal(await run('p', tx => tx.credentials.peekOffer(H('1'), T0 + 2)), null, 'taken');
      assert.equal(await run('p', tx => tx.credentials.redeemOffer('of_0000000000000001', 'did:jwk:x', T0 + 300_001, 300_000)), null);
      const got = await run('p', tx => tx.credentials.redeemOffer('of_0000000000000001', 'did:jwk:x', T0 + 2, 300_000));
      assert.deepEqual([got?.credentialId, got?.vc], ['cr_0000000000000001', { type: ['VerifiableCredential', 'OpenBadgeCredential'] }]);
      assert.equal(await run('p', tx => tx.credentials.redeemOffer('of_0000000000000001', 'did:jwk:x', T0 + 3, 300_000)), null);
      const [o] = await run('l', tx => tx.credentials.offers(TN, {}));
      assert.deepEqual([o?.state, o?.holder], ['issued', 'did:jwk:x']);

      // an expired offer, and a revoked credential's, answer nothing
      await run('l', tx => tx.credentials.addOffer(offer('of_0000000000000003', { codeHash: H('5'), txCodeHash: null })));
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('5'), H('2'), T0, 5)), { ok: false, reason: 'tx_unexpected' });
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('5'), null, T0 + 600_000, 5)), { ok: false, reason: 'invalid' });
      await run('s', tx => tx.credentials.revoke(TN, 'cr_0000000000000001', { at: T0 + 9, by: 's', reason: 'misconduct', note: '' }));
      assert.deepEqual(await run('p', tx => tx.credentials.takeOffer(TN, H('5'), null, T0 + 10, 5)), { ok: false, reason: 'invalid' });
      const g = await run('p', tx => tx.credentials.publicFacts('cr_0000000000000001'));
      assert.deepEqual([g?.revokedAt, g?.revokeReason], [T0 + 9, 'misconduct']);

      // for life (phase-5 review S1-06): a holder who has left reads their own, offers it and reads their offers
      assert.equal(await run('o', tx => tx.tenancy.endMembership(TN, 'l', T0 + 20)), true);
      assert.deepEqual(
        (await run('l', tx => tx.credentials.credentials(TN, { ids: ['cr_0000000000000001'] }))).map(c => c.id),
        ['cr_0000000000000001'],
      );
      await run('l', tx =>
        tx.credentials.addOffer(offer('of_0000000000000007', { credentialId: 'cr_0000000000000001', codeHash: H('7') })),
      );
      assert.ok((await run('l', tx => tx.credentials.offers(TN, { ids: ['of_0000000000000007'] }))).length === 1);
      assert.equal((await run('l', tx => tx.credentials.issuer(TN)))?.country, 'GR', 'the public facts give the day');
    });
  });
}
