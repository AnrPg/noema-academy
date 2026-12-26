/// <reference types="node" />
/**
 * The AssignmentStore contract (plan A1-ASG): every adapter passes it, with the same answers as
 * cloud/sql/institutions/013_assignments.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import { draftRefOfAssignment, type Assignment } from '../../contracts/assignments.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role, Tenant } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

export const T0 = Date.UTC(2026, 11, 23, 10);
export const TN = 'tn_assign1';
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

export const sampleAssignment = (id: string, classId: string, by: string, learners: string[] | null = null): Assignment => ({
  id,
  tenantId: TN,
  classId,
  title: `Set ${id}`,
  instructions: '',
  source: { kind: 'bank', items: ['q1', 'q2'] },
  learners,
  dueAt: T0 + 7 * 86_400_000,
  latePolicy: { kind: 'accept' },
  points: null,
  status: 'draft',
  createdBy: by,
  createdAt: T0,
  publishedAt: null,
  aiDraft: null,
  estimatedMinutes: null,
  workKind: 'homework',
});

// o owns the tenant, t and u teach, l and m learn; t's class has l, u's class has m; x is outside
/** `over`: the tenant's own fields (a school with units, for the contracts that place classes in a tree) */
export async function assignmentSchool(make: TenancyFactory, over: Partial<Tenant> = {}) {
  const run = await make();
  const s = sampleTenant(TN, 'o', over);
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

export function assignmentsContract(name: string, make: TenancyFactory): void {
  describe(`AssignmentStore contract: ${name}`, () => {
    const school = () => assignmentSchool(make);

    test('a class’s teachers make and run its assignments; a learner reads what is published to them', async () => {
      const run = await school();
      await assert.rejects(run('l', tx => tx.assign.create(sampleAssignment('as_bylearner', 'cl_tclass1', 'l'))));
      await assert.rejects(run('u', tx => tx.assign.create(sampleAssignment('as_byother1', 'cl_tclass1', 'u'))));
      await assert.rejects(run('t', tx => tx.assign.create(sampleAssignment('as_inname01', 'cl_tclass1', 'o'))));
      await assert.rejects(
        run('t', tx => tx.assign.create({ ...sampleAssignment('as_published', 'cl_tclass1', 't'), status: 'published', publishedAt: T0 })),
      );
      await run('t', tx => tx.assign.create(sampleAssignment('as_whole001', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.create(sampleAssignment('as_named001', 'cl_tclass1', 't', ['zz'])));
      await run('o', tx => tx.assign.create(sampleAssignment('as_byowner1', 'cl_tclass1', 'o', ['l'])));
      assert.equal((await run('t', tx => tx.assign.forClass('cl_tclass1'))).length, 3);
      assert.equal((await run('o', tx => tx.assign.forTenant(TN))).length, 3);
      assert.equal((await run('l', tx => tx.assign.forClass('cl_tclass1'))).length, 0, 'no draft for a learner');
      assert.equal((await run('u', tx => tx.assign.forTenant(TN))).length, 0, 'nor for a teacher of another class');
      assert.equal(await run('l', tx => tx.assign.publish('as_whole001', T0 + 1)), false);
      for (const id of ['as_whole001', 'as_named001', 'as_byowner1'])
        assert.equal(await run('t', tx => tx.assign.publish(id, T0 + 1)), true);
      assert.equal(await run('t', tx => tx.assign.publish('as_whole001', T0 + 2)), false, 'published once');
      assert.deepEqual((await run('l', tx => tx.assign.forTenant(TN))).map(a => a.id).sort(), ['as_byowner1', 'as_whole001']);
      assert.equal((await run('m', tx => tx.assign.forTenant(TN))).length, 0, 'a learner of another class sees none');
      const got = await run('l', tx => tx.assign.get('as_whole001'));
      assert.equal(got?.status, 'published');
      assert.equal(got.publishedAt, T0 + 1);
      assert.deepEqual(got.source, { kind: 'bank', items: ['q1', 'q2'] });
      await assert.rejects(run('l', tx => tx.assign.setLatePolicy('as_whole001', { kind: 'closed' })));
      await run('t', tx => tx.assign.setLatePolicy('as_whole001', { kind: 'penalty', perDay: 10, max: 30 }));
      assert.deepEqual((await run('l', tx => tx.assign.get('as_whole001')))?.latePolicy, { kind: 'penalty', perDay: 10, max: 30 });
    });

    test('an agent’s draft: made with no approval; publishing it names the person and settles its review item', async () => {
      const run = await school();
      const ref = draftRefOfAssignment('as_aidraft01');
      // a draft carries its own ref, never a call's or another assignment's (phase-3 review S1-02)
      await assert.rejects(
        run('t', tx =>
          tx.assign.create({
            ...sampleAssignment('as_aidraft02', 'cl_tclass1', 't'),
            aiDraft: { ref, approvedBy: null, approvedAt: null },
          }),
        ),
      );
      await run('t', tx =>
        tx.assign.create({
          ...sampleAssignment('as_aidraft01', 'cl_tclass1', 't'),
          aiDraft: { ref, approvedBy: 'o', approvedAt: T0 },
        }),
      );
      assert.deepEqual((await run('t', tx => tx.assign.get('as_aidraft01')))?.aiDraft, { ref, approvedBy: null, approvedAt: null });
      await run('t', tx =>
        tx.oversight.enqueue({
          id: 'ov_draft0001',
          tenantId: TN,
          kind: 'review',
          operation: 'assign.draft_from_lesson',
          inputHash: 'b'.repeat(64),
          requestedBy: 't',
          status: 'pending',
          decidedBy: null,
          createdAt: T0,
          decidedAt: null,
          resultRef: ref,
        }),
      );
      assert.deepEqual(
        (await run('o', tx => tx.oversight.pending(TN))).map(i => i.id),
        ['ov_draft0001'],
      );
      assert.equal(await run('t', tx => tx.assign.publish('as_aidraft01', T0 + 5)), true);
      assert.deepEqual((await run('t', tx => tx.assign.get('as_aidraft01')))?.aiDraft, { ref, approvedBy: 't', approvedAt: T0 + 5 });
      assert.deepEqual(await run('o', tx => tx.oversight.pending(TN)), [], 'the review item is settled');
      // a draft whose review item a manager rejected is never published (phase-3 review S1-03)
      const ref3 = draftRefOfAssignment('as_aidraft03');
      await run('t', tx =>
        tx.assign.create({
          ...sampleAssignment('as_aidraft03', 'cl_tclass1', 't'),
          aiDraft: { ref: ref3, approvedBy: null, approvedAt: null },
        }),
      );
      await run('t', tx =>
        tx.oversight.enqueue({
          id: 'ov_draft0003',
          tenantId: TN,
          kind: 'review',
          operation: 'assign.draft_from_lesson',
          inputHash: 'd'.repeat(64),
          requestedBy: 't',
          status: 'pending',
          decidedBy: null,
          createdAt: T0,
          decidedAt: null,
          resultRef: ref3,
        }),
      );
      assert.equal(await run('o', tx => tx.oversight.decide(TN, 'ov_draft0003', 'rejected', T0 + 6)), true);
      await assert.rejects(run('t', tx => tx.assign.publish('as_aidraft03', T0 + 7)));
      assert.equal((await run('t', tx => tx.assign.get('as_aidraft03')))?.status, 'draft');
      // a person's own assignment has no draft to approve
      await run('t', tx => tx.assign.create(sampleAssignment('as_ownmade01', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.publish('as_ownmade01', T0 + 5));
      assert.equal((await run('t', tx => tx.assign.get('as_ownmade01')))?.aiDraft, null);
    });

    test('variants and extensions: set by a teacher in their own name, replaced, read by the learner they are for', async () => {
      const run = await school();
      await run('t', tx => tx.assign.create(sampleAssignment('as_whole002', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.publish('as_whole002', T0 + 1));
      const v = {
        tenantId: TN,
        classId: 'cl_tclass1',
        assignmentId: 'as_whole002',
        learnerId: 'l',
        items: ['q9'],
        extraDays: 2,
        setBy: 't',
        setAt: T0,
      };
      await assert.rejects(run('l', tx => tx.assign.setVariant({ ...v, setBy: 'l' })));
      await assert.rejects(run('u', tx => tx.assign.setVariant({ ...v, setBy: 'u' })));
      await assert.rejects(run('t', tx => tx.assign.setVariant({ ...v, setBy: 'o' })));
      await assert.rejects(
        run('t', tx => tx.assign.setVariant({ ...v, classId: 'cl_uclass1' })),
        'the assignment’s own class',
      );
      await run('t', tx => tx.assign.setVariant(v));
      await run('t', tx => tx.assign.setVariant({ ...v, items: null, extraDays: 3, setAt: T0 + 5 }));
      const vs = await run('l', tx => tx.assign.variants('as_whole002'));
      assert.equal(vs.length, 1);
      assert.equal(vs[0]?.items, null);
      assert.equal(vs[0].extraDays, 3);
      assert.deepEqual(await run('m', tx => tx.assign.variants('as_whole002')), []);
      const x = {
        tenantId: TN,
        classId: 'cl_tclass1',
        assignmentId: 'as_whole002',
        learnerId: 'l',
        dueAt: T0 + 9 * 86_400_000,
        grantedBy: 't',
        grantedAt: T0,
      };
      await assert.rejects(run('l', tx => tx.assign.grantExtension({ ...x, grantedBy: 'l' })));
      await run('t', tx => tx.assign.grantExtension(x));
      await run('o', tx => tx.assign.grantExtension({ ...x, dueAt: x.dueAt + 1, grantedBy: 'o' }));
      const xs = await run('l', tx => tx.assign.extensions('as_whole002'));
      assert.equal(xs.length, 1);
      assert.equal(xs[0]?.dueAt, x.dueAt + 1);
      assert.equal(xs[0].grantedBy, 'o');
      assert.deepEqual(await run('u', tx => tx.assign.extensions('as_whole002')), []);
      // a learner's own, read at once across the tenant's assignments
      await run('t', tx => tx.assign.create(sampleAssignment('as_draft003', 'cl_tclass1', 't')));
      assert.deepEqual(
        (await run('l', tx => tx.assign.publishedFor(TN, 'l'))).map(a => a.id),
        ['as_whole002'],
        'published ones only, those addressed to the learner',
      );
      // bounded by the learner's own due time (S2-16): due T0 + 7 days, extra 3 days, extended to T0 + 9 days
      const DAY = 86_400_000;
      const ids = async (bound: { since?: number | null; limit?: number }) =>
        (await run('l', tx => tx.assign.publishedFor(TN, 'l', bound))).map(a => a.id);
      assert.deepEqual(await ids({ since: T0 + 8 * DAY }), ['as_whole002'], 'past its own due time, but not the learner’s');
      assert.deepEqual(await ids({ since: T0 + 10 * DAY }), ['as_whole002'], 'the variant’s extra days count');
      assert.deepEqual(await ids({ since: T0 + 11 * DAY }), [], 'due before the bound for this learner: left out');
      assert.deepEqual(await ids({ limit: 0 }), [], 'a limit');
      const terms = await run('l', tx => tx.assign.termsOf(TN, 'l'));
      assert.deepEqual([terms.variants.map(y => y.assignmentId), terms.extensions.map(y => y.dueAt)], [['as_whole002'], [x.dueAt + 1]]);
      const others = await run('m', tx => tx.assign.termsOf(TN, 'l'));
      assert.deepEqual([others.variants, others.extensions], [[], []], 'never another learner’s');
      assert.equal((await run('t', tx => tx.assign.termsOf(TN, 'l'))).variants.length, 1, 'the class’s teacher reads them');
    });
  });
}
