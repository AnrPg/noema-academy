/// <reference types="node" />
/**
 * The AccessStore contract (plan I1-AUTHZ): every adapter passes it, with the same answers as the row-level security
 * generated from src/contracts/authz.ts. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Membership, Role } from '../../contracts/tenancy.ts';
import type { RelationTuple, ServicePrincipal } from '../access.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 9);
const member = (tenantId: string, personId: string, roles: Role[]): Membership => ({
  tenantId,
  personId,
  roles,
  status: 'active',
  createdAt: T0,
  updatedAt: T0,
});
const rel = (tenantId: string, subjectId: string, relation: RelationTuple['relation'], objectId: string, by: string): RelationTuple => ({
  tenantId,
  subjectId,
  relation,
  objectId,
  createdBy: by,
  createdAt: T0,
});
const principal = (id: string, tenantId: string, sponsorId: string): ServicePrincipal => ({
  id,
  tenantId,
  name: 'Nightly report',
  sponsorId,
  status: 'active',
  createdAt: T0,
  expiresAt: null,
  updatedAt: T0,
  revision: 1,
});

export function accessContract(name: string, make: TenancyFactory): void {
  describe(`AccessStore contract: ${name}`, () => {
    /** a school tn_school1 of owner o, with teacher t, co-teacher c, learner l, guardian g, staff s; tutor tn_other1 of x */
    async function school() {
      const run = await make();
      const s = sampleTenant('tn_school1', 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      await run('o', async tx => {
        for (const [p, r] of [
          ['t', 'teacher'],
          ['c', 'teacher'],
          ['l', 'learner'],
          ['g', 'guardian'],
          ['s', 'staff'],
        ] as const)
          await tx.tenancy.addMembership(member('tn_school1', p, [r]));
      });
      const other = sampleTenant('tn_other01', 'x');
      await run('x', tx => tx.tenancy.createTenant(other.tenant, other.owner));
      return run;
    }

    test('only a manager adds members and relations', async () => {
      const run = await school();
      await assert.rejects(run('t', tx => tx.tenancy.addMembership(member('tn_school1', 'z', ['learner']))));
      await assert.rejects(run('x', tx => tx.tenancy.addMembership(member('tn_school1', 'z', ['learner']))));
      await assert.rejects(run('t', tx => tx.access.addRelation(rel('tn_school1', 't', 'teacher_of', 'l', 't'))));
      await run('o', tx => tx.access.addRelation(rel('tn_school1', 't', 'teacher_of', 'l', 'o')));
      await assert.rejects(run('x', tx => tx.access.addRelation(rel('tn_school1', 'x', 'teacher_of', 'l', 'x'))));
    });

    test('each person sees the relations they are part of; a co-teacher also sees their teacher’s', async () => {
      const run = await school();
      await run('o', async tx => {
        await tx.access.addRelation(rel('tn_school1', 't', 'teacher_of', 'l', 'o'));
        await tx.access.addRelation(rel('tn_school1', 'c', 'co_teacher', 't', 'o'));
        await tx.access.addRelation(rel('tn_school1', 'g', 'guardian_of', 'l', 'o'));
      });
      const seen = async (p: string) =>
        (await run(p, tx => tx.access.relations('tn_school1'))).map(r => `${r.subjectId}:${r.relation}:${r.objectId}`).sort();
      assert.deepEqual(await seen('o'), ['c:co_teacher:t', 'g:guardian_of:l', 't:teacher_of:l']);
      assert.deepEqual(await seen('t'), ['c:co_teacher:t', 't:teacher_of:l']);
      assert.deepEqual(await seen('c'), ['c:co_teacher:t', 't:teacher_of:l']);
      assert.deepEqual(await seen('l'), ['g:guardian_of:l', 't:teacher_of:l']);
      assert.deepEqual(await seen('g'), ['g:guardian_of:l']);
      assert.deepEqual(await seen('s'), []);
      assert.deepEqual(await seen('x'), []);
      assert.equal(await run('t', tx => tx.access.removeRelation('tn_school1', 't', 'teacher_of', 'l')), false);
      assert.equal(await run('o', tx => tx.access.removeRelation('tn_school1', 'g', 'guardian_of', 'l')), true);
      assert.deepEqual(await seen('g'), []);
    });

    test('service principals and grants: the managers’ alone', async () => {
      const run = await school();
      await assert.rejects(run('t', tx => tx.access.createServicePrincipal(principal('sp_report01', 'tn_school1', 't'))));
      await assert.rejects(run('o', tx => tx.access.createServicePrincipal(principal('sp_report01', 'tn_school1', 't'))));
      await run('o', tx => tx.access.createServicePrincipal(principal('sp_report01', 'tn_school1', 'o')));
      assert.equal((await run('o', tx => tx.access.getServicePrincipal('sp_report01')))?.sponsorId, 'o');
      for (const p of ['t', 'l', 's', 'x']) assert.equal(await run(p, tx => tx.access.getServicePrincipal('sp_report01')), null);
      const grant = {
        id: 'gr_report01',
        tenantId: 'tn_school1',
        principalId: 'sp_report01',
        actions: ['tenant.read'],
        issuedBy: 'o',
        createdAt: T0,
        expiresAt: null,
        revokedAt: null,
      };
      await assert.rejects(run('t', tx => tx.access.issueGrant({ ...grant, issuedBy: 't' })));
      await run('o', tx => tx.access.issueGrant(grant));
      assert.deepEqual(
        (await run('o', tx => tx.access.grantsOf('sp_report01'))).map(g => [g.id, [...g.actions]]),
        [['gr_report01', ['tenant.read']]],
      );
      assert.deepEqual(await run('t', tx => tx.access.grantsOf('sp_report01')), []);
      const off = { ...principal('sp_report01', 'tn_school1', 'o'), status: 'disabled' as const, revision: 2 };
      assert.equal(await run('x', tx => tx.access.saveServicePrincipal(off, 1)), false);
      assert.equal(await run('o', tx => tx.access.saveServicePrincipal(off, 7)), false);
      assert.equal(await run('o', tx => tx.access.saveServicePrincipal(off, 1)), true);
      assert.equal((await run('o', tx => tx.access.getServicePrincipal('sp_report01')))?.status, 'disabled');
    });
  });
}
