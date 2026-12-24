/// <reference types="node" />
/**
 * The ClassroomStore contract (plan C4-SPACE): every adapter passes it, with the same answers as
 * cloud/sql/institutions/008_classroom.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 10);
const TN = 'tn_class01';
const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
const invite = (id: string, code: string, classId: string, by: string, role: Invitation['role'] = 'learner'): Invitation => ({
  id,
  tenantId: TN,
  code,
  role,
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

export function classroomContract(name: string, make: TenancyFactory): void {
  describe(`ClassroomStore contract: ${name}`, () => {
    // o owns the tenant, t and u teach, l and m learn; t's class has l, u's class has m; x is outside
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

    test('a learner sees only the classes they are enrolled in', async () => {
      const run = await school();
      assert.deepEqual(
        (await run('l', tx => tx.classroom.spaces(TN))).map(c => c.id),
        ['cl_tclass1'],
      );
      assert.equal(await run('l', tx => tx.classroom.space('cl_uclass1')), null);
      assert.deepEqual(await run('l', tx => tx.classroom.standing(TN, 'cl_tclass1')), { teacher: false, member: true });
      assert.deepEqual((await run('o', tx => tx.classroom.spaces(TN))).map(c => c.id).sort(), ['cl_tclass1', 'cl_uclass1']);
      assert.deepEqual(await run('x', tx => tx.classroom.spaces(TN)), []);
      // every class's standing in one read (S2-16): the classes the person sees, the same as one by one
      assert.deepEqual([...(await run('l', tx => tx.classroom.standings(TN)))], [['cl_tclass1', { teacher: false, member: true }]]);
      assert.deepEqual(
        [...(await run('t', tx => tx.classroom.standings(TN)))].sort(),
        [['cl_tclass1', { teacher: true, member: true }]].concat(
          (await run('t', tx => tx.classroom.space('cl_uclass1'))) ? [['cl_uclass1', { teacher: false, member: false }]] : [],
        ),
      );
      assert.equal((await run('x', tx => tx.classroom.standings(TN))).size, 0);
    });

    test('a learner and someone outside make no class', async () => {
      const run = await school();
      await assert.rejects(run('l', tx => tx.classroom.createSpace(space('cl_lclass1', 'l'))));
      await assert.rejects(run('x', tx => tx.classroom.createSpace({ ...space('cl_xclass1', 'x') })));
      await assert.rejects(
        run('t', tx => tx.classroom.createSpace(space('cl_tclass2', 'u'))),
        'nobody makes a class in another’s name',
      );
    });

    test('its teacher posts, its members read the stream in pages; nobody else posts or reads', async () => {
      const run = await school();
      for (let k = 0; k < 5; k++)
        await run('t', tx =>
          tx.classroom.post({
            id: `cp_t${String(k)}`,
            tenantId: TN,
            classId: 'cl_tclass1',
            authorId: 't',
            body: `post ${String(k)}`,
            attachments: k === 0 ? [{ kind: 'link', ref: 'https://example.org', title: 'A page' }] : [],
            pinned: k === 0,
            createdAt: T0 + k,
          }),
        );
      const first = await run('l', tx => tx.classroom.stream('cl_tclass1', null, 3));
      assert.deepEqual(
        first.map(p => p.body),
        ['post 4', 'post 3', 'post 2'],
      );
      const last = first[first.length - 1];
      assert.ok(last);
      const next = await run('l', tx => tx.classroom.stream('cl_tclass1', last.seq, 3));
      assert.deepEqual(
        next.map(p => p.body),
        ['post 1', 'post 0'],
      );
      assert.deepEqual(next[1]?.attachments, [{ kind: 'link', ref: 'https://example.org', title: 'A page' }]);
      assert.deepEqual(
        (await run('l', tx => tx.classroom.pinned('cl_tclass1'))).map(p => p.id),
        ['cp_t0'],
      );
      assert.deepEqual(await run('m', tx => tx.classroom.stream('cl_tclass1', null, 10)), []);
      const post = { id: 'cp_x', tenantId: TN, classId: 'cl_tclass1', body: 'hi', attachments: [], pinned: false, createdAt: T0 };
      await assert.rejects(
        run('l', tx => tx.classroom.post({ ...post, authorId: 'l' })),
        'a learner does not post',
      );
      await assert.rejects(
        run('u', tx => tx.classroom.post({ ...post, authorId: 'u' })),
        'another class’s teacher does not post',
      );
      await run('o', tx => tx.classroom.post({ ...post, id: 'cp_o', authorId: 'o' }));
    });

    test('a Roadmap attached reaches the class’s members, once', async () => {
      const run = await school();
      const r = { tenantId: TN, classId: 'cl_tclass1', roadmapId: 'cphys2', title: 'Mechanics', attachedBy: 't', attachedAt: T0 };
      assert.equal(await run('t', tx => tx.classroom.attach(r)), true);
      assert.equal(await run('t', tx => tx.classroom.attach({ ...r, attachedAt: T0 + 5 })), false);
      assert.deepEqual(
        (await run('l', tx => tx.classroom.roadmaps('cl_tclass1'))).map(x => x.roadmapId),
        ['cphys2'],
      );
      assert.deepEqual(await run('m', tx => tx.classroom.roadmaps('cl_tclass1')), []);
      await assert.rejects(run('l', tx => tx.classroom.attach({ ...r, roadmapId: 'cother', attachedBy: 'l' })));
    });

    test('a class’s teachers see its members; a learner sees only themselves; a teacher enrolled as one teaches it', async () => {
      const run = await school();
      assert.deepEqual(
        (await run('t', tx => tx.classroom.members('cl_tclass1'))).map(e => e.personId),
        ['l'],
      );
      assert.deepEqual(
        (await run('l', tx => tx.classroom.members('cl_tclass1'))).map(e => e.personId),
        ['l'],
      );
      assert.deepEqual(await run('u', tx => tx.classroom.members('cl_tclass1')), []);
      await run('o', tx => tx.enrolment.createInvitation(invite('iv_co1', 'CDEFGHJK', 'cl_tclass1', 'o', 'teacher')));
      await run('u', tx => tx.enrolment.accept('CDEFGHJK', 'en_u1', T0 + 2));
      assert.deepEqual(await run('u', tx => tx.classroom.standing(TN, 'cl_tclass1')), { teacher: true, member: true });
      assert.deepEqual((await run('u', tx => tx.classroom.members('cl_tclass1'))).map(e => e.personId).sort(), ['l', 'u']);
    });
  });
}
