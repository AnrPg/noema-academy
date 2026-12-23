/// <reference types="node" />
/**
 * The EnrolmentStore contract (plan E1-INV): every adapter passes it, with the same answers as
 * cloud/sql/institutions/007_enrolment.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 10);
const TN = 'tn_enro01';
const invite = (id: string, code: string, by: string, over: Partial<Invitation> = {}): Invitation => ({
  id,
  tenantId: TN,
  code,
  role: 'learner',
  classId: null,
  maxUses: 2,
  uses: 0,
  expiresAt: T0 + 86_400_000,
  status: 'active',
  createdBy: by,
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
  ...over,
});

export function enrolmentContract(name: string, make: TenancyFactory): void {
  describe(`EnrolmentStore contract: ${name}`, () => {
    // o owns the tenant, a is an admin, t a teacher, l a learner; p, q, r, s are people outside it
    async function practice(signDpa = true) {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['a', 'admin'],
        ['t', 'teacher'],
        ['l', 'learner'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      if (signDpa)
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
      return run;
    }

    test('a manager invites to any role it may give, a teacher only learners; the invitation names its maker', async () => {
      const run = await practice();
      assert.equal(await run('t', tx => tx.enrolment.createInvitation(invite('iv_000001', 'ABCDEFGH', 't'))), true);
      await assert.rejects(run('t', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 't', { role: 'teacher' }))));
      await assert.rejects(
        run('l', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 'l'))),
        'a learner does not invite',
      );
      await assert.rejects(
        run('p', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 'p'))),
        'nor an outsider',
      );
      await assert.rejects(
        run('a', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 't'))),
        'it names its maker',
      );
      assert.equal(await run('a', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 'a', { role: 'teacher' }))), true);
      assert.equal(
        await run('a', tx => tx.enrolment.createInvitation(invite('iv_000003', 'ABCDEFGH', 'a'))),
        false,
        'a code is taken once',
      );
      assert.deepEqual((await run('o', tx => tx.enrolment.invitations(TN))).map(i => i.id).sort(), ['iv_000001', 'iv_000002']);
      assert.deepEqual(
        (await run('t', tx => tx.enrolment.invitations(TN))).map(i => i.id),
        ['iv_000001'],
        'a teacher sees their own',
      );
      assert.deepEqual(await run('l', tx => tx.enrolment.invitations(TN)), []);
    });

    test('accepting: membership and enrolment once per person; uses counted; used up, expired, revoked refused', async () => {
      const run = await practice();
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_000001', 'ABCDEFGH', 't')));
      const p1 = await run('p', tx => tx.enrolment.accept('ABCDEFGH', 'en_000001', T0 + 1));
      assert.deepEqual([p1.status, 'joined' in p1 && p1.joined], ['enrolled', true]);
      const again = await run('p', tx => tx.enrolment.accept('ABCDEFGH', 'en_000002', T0 + 2));
      assert.deepEqual([again.status, 'enrolmentId' in again && again.enrolmentId], ['already', 'en_000001'], 'the same enrolment');
      assert.equal((await run('o', tx => tx.enrolment.invitation('iv_000001')))?.uses, 1, 'uses nothing more');
      assert.deepEqual((await run('p', tx => tx.tenancy.myMembership(TN)))?.roles, ['learner']);
      assert.equal((await run('p', tx => tx.enrolment.myEnrolments(TN))).length, 1);
      assert.equal((await run('p', tx => tx.enrolment.enrolment('en_000001')))?.personId, 'p', 'the learner sees their enrolment');
      assert.equal((await run('o', tx => tx.enrolment.enrolment('en_000001')))?.personId, 'p', 'a manager too');
      assert.equal(await run('l', tx => tx.enrolment.enrolment('en_000001')), null, 'another learner does not');
      assert.equal((await run('q', tx => tx.enrolment.accept('ABCDEFGH', 'en_000003', T0 + 3))).status, 'enrolled');
      assert.equal((await run('r', tx => tx.enrolment.accept('ABCDEFGH', 'en_000004', T0 + 4))).status, 'used_up');
      assert.equal((await run('r', tx => tx.enrolment.accept('ZZZZZZZZ', 'en_000004', T0 + 4))).status, 'not_found');
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 't')));
      assert.equal((await run('r', tx => tx.enrolment.accept('ABCDEFGJ', 'en_000005', T0 + 2 * 86_400_000))).status, 'expired');
      assert.equal(await run('l', tx => tx.enrolment.revoke('iv_000002', T0 + 5)), false, 'a learner does not revoke');
      assert.equal(await run('t', tx => tx.enrolment.revoke('iv_000002', T0 + 5)), true);
      assert.equal(await run('t', tx => tx.enrolment.revoke('iv_000002', T0 + 6)), false, 'once');
      assert.equal((await run('r', tx => tx.enrolment.accept('ABCDEFGJ', 'en_000005', T0 + 7))).status, 'revoked');
      // an existing member gets the role added, not a second membership
      await run('a', tx => tx.enrolment.createInvitation(invite('iv_000003', 'ABCDEFGK', 'a', { role: 'guardian' })));
      const l = await run('l', tx => tx.enrolment.accept('ABCDEFGK', 'en_000006', T0 + 8));
      assert.deepEqual([l.status, 'joined' in l && l.joined], ['enrolled', false]);
      assert.deepEqual((await run('l', tx => tx.tenancy.myMembership(TN)))?.roles, ['learner', 'guardian']);
      assert.equal(await run('o', tx => tx.tenancy.countMembers(TN)), 6);
    });

    test('no learner joins before the DPA is signed; others may', async () => {
      const run = await practice(false);
      await run('o', tx => tx.enrolment.createInvitation(invite('iv_000001', 'ABCDEFGH', 'o')));
      await run('o', tx => tx.enrolment.createInvitation(invite('iv_000002', 'ABCDEFGJ', 'o', { role: 'teacher' })));
      assert.equal((await run('p', tx => tx.enrolment.accept('ABCDEFGH', 'en_000001', T0 + 1))).status, 'no_dpa');
      assert.equal((await run('p', tx => tx.enrolment.accept('ABCDEFGJ', 'en_000001', T0 + 1))).status, 'enrolled');
    });

    test('a code shows the tenant, the role and its state to anyone signed in, and nothing for a wrong code', async () => {
      const run = await practice();
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_000001', 'ABCDEFGH', 't')));
      const p = await run('p', tx => tx.enrolment.preview('ABCDEFGH', T0));
      assert.deepEqual([p?.tenantId, p?.role, p?.state], [TN, 'learner', 'active']);
      assert.equal((await run('p', tx => tx.enrolment.preview('ABCDEFGH', T0 + 2 * 86_400_000)))?.state, 'expired');
      assert.equal(await run('p', tx => tx.enrolment.preview('ZZZZZZZZ', T0)), null);
    });
  });
}
