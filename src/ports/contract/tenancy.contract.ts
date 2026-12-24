/// <reference types="node" />
/**
 * The TenancyStore contract (plan I1-TEN): every adapter passes it. `make()` gives a fresh, empty unit of work. The core
 * rule is the gate of the plan: no person ever sees a tenant they do not belong to, nor another person's membership in it
 * unless they manage it.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Membership, Role, Tenant } from '../../contracts/tenancy.ts';
import { DPA_VERSION } from '../../contracts/consent.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';

export type TenancyFactory = () => Promise<TenancyUnitOfWork> | TenancyUnitOfWork;

const T0 = Date.UTC(2026, 11, 22, 12);
/** A tenant created by `owner` and its owner membership. */
export function sampleTenant(id: string, owner: string, over: Partial<Tenant> = {}): { tenant: Tenant; owner: Membership } {
  return {
    tenant: {
      id,
      kind: 'tutor',
      name: `Tenant ${id}`,
      country: 'GR',
      status: 'active',
      enabled: true,
      maxMembers: 30,
      structure: 'single',
      createdBy: owner,
      createdAt: T0,
      updatedAt: T0,
      revision: 1,
      ...over,
    },
    owner: { tenantId: id, personId: owner, roles: ['owner', 'admin'], status: 'active', createdAt: T0, updatedAt: T0 },
  };
}

export function tenancyContract(name: string, make: TenancyFactory): void {
  describe(`TenancyStore contract: ${name}`, () => {
    test('the owner sees their tenant and membership; another person sees neither', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha01', 'person-a');
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      const mine = await run('person-a', tx => tx.tenancy.getTenant('tn_alpha01'));
      assert.ok(mine);
      assert.equal(mine.name, 'Tenant tn_alpha01');
      assert.equal(mine.revision, 1);
      assert.deepEqual(
        (await run('person-a', tx => tx.tenancy.myMemberships())).map(m => [m.tenantId, m.tenantName, [...m.roles]]),
        [['tn_alpha01', 'Tenant tn_alpha01', ['owner', 'admin']]],
      );
      assert.equal(await run('person-b', tx => tx.tenancy.getTenant('tn_alpha01')), null);
      assert.deepEqual(await run('person-b', tx => tx.tenancy.myMemberships()), []);
      assert.equal(await run('person-b', tx => tx.tenancy.myMembership('tn_alpha01')), null);
      assert.equal(await run('person-b', tx => tx.tenancy.countMembers('tn_alpha01')), 0);
      assert.equal(await run('person-a', tx => tx.tenancy.countMembers('tn_alpha01')), 1);
    });

    test('two tenants stay apart, each to its own people', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha02', 'person-a');
      const b = sampleTenant('tn_beta002', 'person-b', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      await run('person-b', tx => tx.tenancy.createTenant(b.tenant, b.owner));
      assert.deepEqual(
        (await run('person-a', tx => tx.tenancy.myMemberships())).map(m => m.tenantId),
        ['tn_alpha02'],
      );
      assert.deepEqual(
        (await run('person-b', tx => tx.tenancy.myMemberships())).map(m => m.tenantId),
        ['tn_beta002'],
      );
      assert.equal(await run('person-a', tx => tx.tenancy.getTenant('tn_beta002')), null);
      assert.equal((await run('person-b', tx => tx.tenancy.getTenant('tn_beta002')))?.kind, 'school');
    });

    test('a person cannot create a tenant in another person’s name', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha03', 'person-a');
      await assert.rejects(run('person-b', tx => tx.tenancy.createTenant(a.tenant, a.owner)));
      assert.equal(await run('person-a', tx => tx.tenancy.getTenant('tn_alpha03')), null);
    });

    test('save checks the revision, and only a manager saves', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha04', 'person-a');
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      const next = { ...a.tenant, name: 'Renamed', revision: 2, updatedAt: T0 + 1000 };
      assert.equal(await run('person-b', tx => tx.tenancy.saveTenant(next, 1)), false);
      assert.equal(await run('person-a', tx => tx.tenancy.saveTenant(next, 5)), false);
      assert.equal(await run('person-a', tx => tx.tenancy.saveTenant(next, 1)), true);
      const now = await run('person-a', tx => tx.tenancy.getTenant('tn_alpha04'));
      assert.ok(now);
      assert.equal(now.name, 'Renamed');
      assert.equal(now.revision, 2);
      assert.equal(await run('person-a', tx => tx.tenancy.saveTenant({ ...next, revision: 3 }, 1)), false);
    });

    test('the active tenant: only one the person belongs to, and only theirs', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha05', 'person-a');
      await run('person-a', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      assert.equal(await run('person-a', tx => tx.tenancy.activeTenant()), null);
      await run('person-a', tx => tx.tenancy.setActiveTenant('tn_alpha05', T0));
      assert.equal(await run('person-a', tx => tx.tenancy.activeTenant()), 'tn_alpha05');
      assert.equal(await run('person-b', tx => tx.tenancy.activeTenant()), null);
      await assert.rejects(run('person-b', tx => tx.tenancy.setActiveTenant('tn_alpha05', T0)));
      assert.equal(await run('person-b', tx => tx.tenancy.activeTenant()), null);
    });

    test('the people directory: who lists whom, whose names show, the owner rules (S1-04, S3-02)', async () => {
      const run = await make();
      const T = 'tn_people01';
      const a = sampleTenant(T, 'p-own');
      await run('p-own', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      const add = (who: string, roles: Membership['roles']) =>
        run('p-own', tx =>
          tx.tenancy.addMembership({ tenantId: T, personId: who, roles, status: 'active', createdAt: T0 + 1, updatedAt: T0 + 1 }),
        );
      for (const [who, roles] of [
        ['p-adm', ['admin']],
        ['p-tch', ['teacher']],
        ['p-stf', ['staff']],
        ['p-lrn', ['learner']],
        ['p-lr2', ['learner']],
        ['p-grd', ['guardian']],
      ] as const)
        await add(who, [...roles]);
      for (const who of ['p-own', 'p-adm', 'p-tch', 'p-stf', 'p-lrn', 'p-lr2', 'p-grd'])
        assert.equal(await run(who, tx => tx.tenancy.setDisplayName(T, `Name ${who}`, T0 + 2)), true);
      assert.equal(await run('p-out', tx => tx.tenancy.setDisplayName(T, 'Intruder', T0)), false, 'no membership, no name');
      await run('p-own', tx =>
        tx.access.addRelation({
          tenantId: T,
          subjectId: 'p-grd',
          relation: 'guardian_of',
          objectId: 'p-lrn',
          createdBy: 'p-own',
          createdAt: T0,
        }),
      );
      const list = (who: string, o: { role?: Role; limit: number } = { limit: 50 }) =>
        run(who, tx => tx.tenancy.members(T, o)).then(r => r.map(m => m.personId));
      assert.equal((await list('p-own')).length, 7, 'an owner lists everyone');
      assert.equal((await list('p-stf')).length, 7, 'staff list everyone');
      assert.deepEqual(await list('p-lrn'), ['p-lrn'], 'a learner lists only themselves');
      assert.deepEqual(await list('p-out'), [], 'an outsider lists nothing');
      assert.deepEqual(await list('p-own', { role: 'teacher', limit: 50 }), ['p-tch']);
      const page1 = await run('p-own', tx => tx.tenancy.members(T, { limit: 3 }));
      const last = page1.at(-1);
      assert.ok(last);
      const page2 = await run('p-own', tx => tx.tenancy.members(T, { limit: 50, after: { at: last.createdAt, personId: last.personId } }));
      assert.equal(page1.length + page2.length, 7, 'the pages cover everyone once');
      assert.equal(new Set([...page1, ...page2].map(m => m.personId)).size, 7);
      assert.equal(page1.find(m => m.personId === 'p-own')?.displayName, 'Name p-own');
      const names = (who: string, ids: string[]) =>
        run(who, tx => tx.tenancy.people(T, ids)).then(r => r.map(x => `${x.personId}=${x.displayName}`).sort());
      const all = ['p-own', 'p-adm', 'p-tch', 'p-stf', 'p-lrn', 'p-lr2', 'p-grd'];
      assert.equal((await names('p-adm', all)).length, 7);
      assert.deepEqual(await names('p-lrn', all), ['p-grd=Name p-grd', 'p-lrn=Name p-lrn'], 'a learner: themselves and their guardian');
      assert.deepEqual(await names('p-grd', all), ['p-grd=Name p-grd', 'p-lrn=Name p-lrn'], 'a guardian: themselves and their ward');
      assert.deepEqual(await names('p-tch', all), ['p-tch=Name p-tch'], 'a teacher without classes: themselves');
      assert.deepEqual(await names('p-out', all), [], 'an outsider: nobody');
      // a class: its teacher lists and sees its learners; the learner and the learner's guardian see its teacher
      await run('p-tch', tx =>
        tx.classroom.createSpace({ id: 'cl_people01', tenantId: T, title: 'Maths', unitId: null, createdBy: 'p-tch', createdAt: T0 }),
      );
      await run('p-own', tx =>
        tx.consent.signDpa({
          tenantId: T,
          textVersion: DPA_VERSION,
          signedBy: 'p-own',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      await run('p-own', tx =>
        tx.enrolment.createInvitation({
          id: 'iv_people01',
          tenantId: T,
          code: 'PEPXE234',
          role: 'learner',
          classId: 'cl_people01',
          maxUses: 5,
          uses: 0,
          expiresAt: null,
          status: 'active',
          createdBy: 'p-own',
          createdAt: T0,
          revokedBy: null,
          revokedAt: null,
        }),
      );
      await run('p-lrn', tx => tx.enrolment.accept('PEPXE234', 'en_people01', T0 + 5));
      assert.deepEqual((await list('p-tch')).sort(), ['p-lrn', 'p-tch'], 'a teacher lists their class');
      assert.deepEqual(await names('p-tch', all), ['p-lrn=Name p-lrn', 'p-tch=Name p-tch']);
      assert.deepEqual(
        await names('p-lrn', all),
        ['p-grd=Name p-grd', 'p-lrn=Name p-lrn', 'p-tch=Name p-tch'],
        'a learner sees their teacher',
      );
      assert.deepEqual(
        await names('p-grd', all),
        ['p-grd=Name p-grd', 'p-lrn=Name p-lrn', 'p-tch=Name p-tch'],
        'a guardian sees the ward’s teacher',
      );
      assert.deepEqual(await names('p-lr2', all), ['p-lr2=Name p-lr2'], 'another learner sees none of them');

      // the owner rules: an admin neither makes nor unmakes an owner; an owner does
      await assert.rejects(run('p-adm', tx => tx.tenancy.setRoles(T, 'p-tch', ['owner'], T0 + 3)));
      await assert.rejects(run('p-adm', tx => tx.tenancy.setRoles(T, 'p-own', ['admin'], T0 + 3)));
      await assert.rejects(run('p-adm', tx => tx.tenancy.endMembership(T, 'p-own', T0 + 3)));
      assert.equal(await run('p-lrn', tx => tx.tenancy.setRoles(T, 'p-lr2', ['teacher'], T0 + 3)), false, 'only a manager');
      assert.equal(await run('p-adm', tx => tx.tenancy.setRoles(T, 'p-lr2', ['learner', 'staff'], T0 + 3)), true);
      assert.equal(await run('p-own', tx => tx.tenancy.setRoles(T, 'p-adm', ['owner', 'admin'], T0 + 3)), true, 'an owner hands over');
      // ending a membership takes its relations with it
      assert.equal(await run('p-own', tx => tx.tenancy.endMembership(T, 'p-grd', T0 + 4)), true);
      assert.equal((await run('p-own', tx => tx.access.relations(T))).length, 0);
      assert.deepEqual(await names('p-lrn', all), ['p-lrn=Name p-lrn', 'p-tch=Name p-tch'], 'the guardian is gone from the learner’s view');
      assert.equal(await run('p-grd', tx => tx.tenancy.getTenant(T)), null, 'an ended member reads nothing');
      // keyed reads (R2-S1-14): one member for a manager, only one's own otherwise; the active owners
      assert.equal((await run('p-own', tx => tx.tenancy.member(T, 'p-lrn')))?.displayName, 'Name p-lrn');
      assert.equal(await run('p-lrn', tx => tx.tenancy.member(T, 'p-own')), null, 'a learner reads only their own row');
      assert.equal((await run('p-lrn', tx => tx.tenancy.member(T, 'p-lrn')))?.personId, 'p-lrn');
      assert.equal(await run('p-own', tx => tx.tenancy.ownerCount(T)), 2);
      // the directory's search by name (R2-S3-03)
      assert.deepEqual(
        (await run('p-own', tx => tx.tenancy.members(T, { q: 'P-AD', limit: 50 }))).map(m => m.personId),
        ['p-adm'],
      );
      // the last owner stays (R2-S1-02): p-adm steps down, then p-own may not
      assert.equal(await run('p-adm', tx => tx.tenancy.setRoles(T, 'p-adm', ['admin'], T0 + 5)), true);
      await assert.rejects(run('p-own', tx => tx.tenancy.setRoles(T, 'p-own', ['admin'], T0 + 5)));
      await assert.rejects(run('p-own', tx => tx.tenancy.endMembership(T, 'p-own', T0 + 5)));
      // ending a learner's membership ends their enrolments (R2-S1-03)
      assert.equal(await run('p-own', tx => tx.tenancy.endMembership(T, 'p-lrn', T0 + 6)), true);
      assert.equal((await run('p-own', tx => tx.enrolment.enrolment('en_people01')))?.until, T0 + 6);
    });

    test('a unit of work that fails leaves nothing behind', async () => {
      const run = await make();
      const a = sampleTenant('tn_alpha06', 'person-a');
      await assert.rejects(
        run('person-a', async tx => {
          await tx.tenancy.createTenant(a.tenant, a.owner);
          throw new Error('boom');
        }),
      );
      assert.equal(await run('person-a', tx => tx.tenancy.getTenant('tn_alpha06')), null);
      assert.deepEqual(await run('person-a', tx => tx.tenancy.myMemberships()), []);
    });
  });
}
