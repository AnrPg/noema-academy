/// <reference types="node" />
/**
 * The EnrolmentStore contract (plan E1-INV; the lifecycle, applications and the student record of S1-ENR, docs/adr/077):
 * every adapter passes it, with the same answers as cloud/sql/institutions/007_enrolment.sql, 043_enrolment_life.sql and
 * the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Application, Enrolment, EnrolmentChange, GuardianLink, Intake, Invitation } from '../../contracts/enrolment.ts';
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

    /* ── S1-ENR ─────────────────────────────────────────────────────────────────────────────────────────────────── */
    // s is staff (the office), g a guardian member; t teaches class cl_enro001, which l joins
    async function school() {
      const run = await practice();
      for (const [personId, role] of [
        ['s', 'staff'],
        ['g', 'guardian'],
        ['m', 'learner'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('t', tx =>
        tx.classroom.createSpace({ id: 'cl_enro001', tenantId: TN, title: '2B', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_class01', 'KQSSABCD', 't', { classId: 'cl_enro001' })));
      await run('l', tx => tx.enrolment.accept('KQSSABCD', 'en_class01', T0 + 1));
      return run;
    }
    const intake = (over: Partial<Intake> = {}): Intake => ({
      id: 'in_000001',
      tenantId: TN,
      name: 'Year 1',
      unitId: null,
      classId: 'cl_enro001',
      places: 2,
      open: true,
      offerDays: 14,
      updatedBy: 's',
      updatedAt: T0,
      revision: 1,
      ...over,
    });
    const application = (id: string, over: Partial<Application> = {}): Application => ({
      id,
      tenantId: TN,
      intakeId: 'in_000001',
      kind: 'admission',
      applicantId: 'p',
      unitId: null,
      classId: 'cl_enro001',
      status: 'submitted',
      detailsSealed: 'fe1.k.sealed',
      submittedAt: T0 + 10,
      waitlistedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionSealed: null,
      invitationId: null,
      offerCode: null,
      offerExpiresAt: null,
      learnerId: null,
      enrolmentId: null,
      updatedBy: 'p',
      updatedAt: T0 + 10,
      revision: 1,
      ...over,
    });

    test('S1-ENR intakes: the office keeps them, every member reads them, anyone signed in the open ones', async () => {
      const run = await school();
      assert.equal(await run('s', tx => tx.enrolment.saveIntake(intake(), 0)), true);
      assert.equal(await run('s', tx => tx.enrolment.saveIntake(intake(), 0)), false, 'a new one once');
      await assert.rejects(
        run('l', tx => tx.enrolment.saveIntake(intake({ id: 'in_000002', updatedBy: 'l' }), 0)),
        'a learner does not',
      );
      await assert.rejects(
        run('s', tx => tx.enrolment.saveIntake(intake({ id: 'in_000002', updatedBy: 'o' }), 0)),
        'it names its maker',
      );
      assert.equal(await run('s', tx => tx.enrolment.saveIntake(intake({ places: 3, revision: 2 }), 2)), false, 'a stale revision');
      assert.equal(await run('s', tx => tx.enrolment.saveIntake(intake({ places: 3, revision: 2 }), 1)), true);
      assert.equal((await run('l', tx => tx.enrolment.intake(TN, 'in_000001')))?.places, 3);
      assert.equal((await run('p', tx => tx.enrolment.intakes(TN))).length, 1, 'an outsider sees an open intake');
      assert.equal(await run('s', tx => tx.enrolment.saveIntake(intake({ open: false, revision: 3 }), 2)), true);
      assert.deepEqual(await run('p', tx => tx.enrolment.intakes(TN)), [], '… not a closed one');
      assert.equal(await run('s', tx => tx.enrolment.intakeTaken(TN, 'in_000001', T0)), 1, 'the running enrolment in its class');
      // many at once (phase-5 review S1-10): the same counts, an unknown intake 0; the intakes named
      assert.deepEqual(await run('s', tx => tx.enrolment.intakeSeats(TN, ['in_000001', 'in_zzzzzz'], T0)), [
        { intakeId: 'in_000001', taken: 1, waiting: 0 },
        { intakeId: 'in_zzzzzz', taken: 0, waiting: 0 },
      ]);
      assert.deepEqual(await run('s', tx => tx.enrolment.intakeSeats(TN, [], T0)), []);
      assert.deepEqual(
        (await run('s', tx => tx.enrolment.intakes(TN, ['in_000001', 'in_zzzzzz']))).map(i => i.id),
        ['in_000001'],
      );
      assert.deepEqual(await run('s', tx => tx.enrolment.intakes(TN, [])), []);
    });

    test('S1-ENR applications: a family applies to an open intake, sees its own; an offer accepted enrols and names it', async () => {
      const run = await school();
      await run('s', tx => tx.enrolment.saveIntake(intake(), 0));
      assert.equal(await run('p', tx => tx.enrolment.submitApplication(application('ap_000001'))), 'ok');
      assert.equal(await run('q', tx => tx.enrolment.submitApplication(application('ap_000002', { applicantId: 'q' }))), 'ok');
      const mine = await run('p', tx => tx.enrolment.applications(TN, { mine: true }));
      assert.deepEqual([mine.map(a => a.id), mine[0]?.applicantId, mine[0]?.status], [['ap_000001'], 'p', 'submitted']);
      assert.equal((await run('s', tx => tx.enrolment.applications(TN, {}))).length, 2, 'the office sees every one');
      assert.equal((await run('s', tx => tx.enrolment.applications(TN, { intakeIds: ['in_000001', 'in_zzzzzz'] }))).length, 2);
      assert.deepEqual(await run('s', tx => tx.enrolment.applications(TN, { intakeIds: ['in_zzzzzz'] })), []);
      assert.deepEqual(await run('t', tx => tx.enrolment.applications(TN, {})), [], 'a teacher none');
      assert.equal(await run('p', tx => tx.enrolment.application(TN, 'ap_000002')), null, 'a family not another’s');
      // the office waitlists one and offers the other a place: a one-use learner invitation
      const q = (await run('s', tx => tx.enrolment.application(TN, 'ap_000002'))) as Application;
      assert.equal(
        await run('s', tx =>
          tx.enrolment.saveApplication(
            { ...q, status: 'waitlisted', waitlistedAt: T0 + 20, decidedBy: 's', updatedBy: 's', revision: 2 },
            1,
          ),
        ),
        true,
      );
      assert.equal(
        await run('t', tx => tx.enrolment.saveApplication({ ...q, status: 'declined', updatedBy: 't', revision: 3 }, 2)),
        false,
        'a teacher decides nothing',
      );
      assert.equal(
        await run('s', tx => tx.enrolment.createInvitation(invite('iv_offer01', 'PFFERABC', 's', { maxUses: 1, classId: 'cl_enro001' }))),
        true,
      );
      const a = (await run('s', tx => tx.enrolment.application(TN, 'ap_000001'))) as Application;
      const offered = {
        ...a,
        status: 'offered' as const,
        invitationId: 'iv_offer01',
        offerCode: 'PFFERABC',
        offerExpiresAt: T0 + 86_400_000,
        updatedBy: 's',
        revision: 2,
      };
      assert.equal(await run('s', tx => tx.enrolment.saveApplication(offered, 1)), true);
      assert.equal(await run('s', tx => tx.enrolment.intakeTaken(TN, 'in_000001', T0 + 30)), 2, 'an open offer takes a place');
      assert.equal(await run('s', tx => tx.enrolment.intakeTaken(TN, 'in_000001', T0 + 2 * 86_400_000)), 1, '… until it runs out');
      // two offices offer at once (S2-06): the second count waits for the first's offer to commit, and counts it
      assert.equal(
        await run('s', tx => tx.enrolment.createInvitation(invite('iv_offer02', 'PFFERDEF', 's', { maxUses: 1, classId: 'cl_enro001' }))),
        true,
      );
      const order: string[] = [];
      let release = (): void => undefined;
      const hold = new Promise<void>(r => {
        release = r;
      });
      const first = run('s', async tx => {
        // a path that offers locks first (review S2-R2-07), the given order aside: by id
        await tx.enrolment.lockIntakes(TN, ['in_000001', 'in_000001']);
        order.push(`first counts ${String(await tx.enrolment.intakeTaken(TN, 'in_000001', T0 + 30))}`);
        const w = (await tx.enrolment.application(TN, 'ap_000002')) as Application;
        await tx.enrolment.saveApplication(
          {
            ...w,
            status: 'offered',
            invitationId: 'iv_offer02',
            offerCode: 'PFFERDEF',
            offerExpiresAt: T0 + 3_600_000,
            updatedBy: 's',
            revision: w.revision + 1,
          },
          w.revision,
        );
        await hold;
        order.push('first commits');
      });
      await new Promise(r => setTimeout(r, 30));
      const second = run('s', async tx => {
        await tx.enrolment.lockIntakes(TN, ['in_000001']);
        order.push(`second counts ${String(await tx.enrolment.intakeTaken(TN, 'in_000001', T0 + 30))}`);
      });
      await new Promise(r => setTimeout(r, 60));
      release();
      await Promise.all([first, second]);
      assert.deepEqual(order, ['first counts 2', 'first commits', 'second counts 3'], 'the second waited for the first offer');
      await run('p', tx => tx.enrolment.accept('PFFERABC', 'en_offer01', T0 + 40));
      const done = await run('p', tx => tx.enrolment.application(TN, 'ap_000001'));
      assert.deepEqual([done?.status, done?.learnerId, done?.enrolmentId], ['enrolled', 'p', 'en_offer01']);
      assert.equal((await run('p', tx => tx.enrolment.enrolment('en_offer01')))?.applicationId, 'ap_000001');
      // closed: nobody applies
      await run('s', tx => tx.enrolment.saveIntake(intake({ open: false, revision: 2 }), 1));
      assert.equal(await run('r', tx => tx.enrolment.submitApplication(application('ap_000003', { applicantId: 'r' }))), 'closed');
    });

    test('S1-ENR the lifecycle: the office changes a learner’s enrolment at its revision, keeps its history; others do not', async () => {
      const run = await school();
      const e = (await run('s', tx => tx.enrolment.enrolment('en_class01'))) as Enrolment;
      assert.deepEqual([e.state, e.revision, e.role], ['active', 1, 'learner']);
      const suspended: Enrolment = { ...e, state: 'suspended', revision: 2, updatedAt: T0 + 5 };
      assert.equal(await run('t', tx => tx.enrolment.saveEnrolment(suspended, 1)), false, 'a teacher does not');
      assert.equal(await run('s', tx => tx.enrolment.saveEnrolment(suspended, 2)), false, 'a stale revision');
      await assert.rejects(
        run('s', tx => tx.enrolment.saveEnrolment({ ...suspended, until: T0 + 5 }, 1)),
        'a running one has no end',
      );
      assert.equal(await run('s', tx => tx.enrolment.saveEnrolment(suspended, 1)), true);
      const moved: Enrolment = { ...suspended, state: 'moved', until: T0 + 6, revision: 3, updatedAt: T0 + 6 };
      assert.equal(await run('s', tx => tx.enrolment.saveEnrolment(moved, 2)), true);
      await run('t', tx =>
        tx.classroom.createSpace({ id: 'cl_enro002', tenantId: TN, title: '2C', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      const next: Enrolment = {
        ...e,
        id: 'en_next001',
        invitationId: null,
        classId: 'cl_enro002',
        from: T0 + 6,
        previousId: e.id,
        updatedAt: T0 + 6,
      };
      await assert.rejects(
        run('t', tx => tx.enrolment.startEnrolment(next)),
        'a teacher starts none',
      );
      await run('s', tx => tx.enrolment.startEnrolment(next));
      const change: EnrolmentChange = {
        id: 'ec_000001',
        tenantId: TN,
        enrolmentId: e.id,
        personId: 'l',
        action: 'change_section',
        fromState: 'active',
        toState: 'moved',
        fromClassId: 'cl_enro001',
        toClassId: 'cl_enro002',
        nextEnrolmentId: 'en_next001',
        unitId: null,
        destination: null,
        reasonSealed: 'fe1.k.reason',
        changedBy: 's',
        changedAt: T0 + 6,
      };
      await assert.rejects(
        run('s', tx => tx.enrolment.addChange({ ...change, changedBy: 'o' })),
        'it names who changed it',
      );
      await run('s', tx => tx.enrolment.addChange(change));
      assert.deepEqual(
        (await run('l', tx => tx.enrolment.changes(TN, 'l'))).map(c => c.id),
        ['ec_000001'],
        'the learner sees their history',
      );
      assert.deepEqual(await run('m', tx => tx.enrolment.changes(TN, 'l')), [], 'another learner does not');
      assert.deepEqual(
        (await run('s', tx => tx.enrolment.enrolmentsOf(TN, 'l'))).map(x => [x.id, x.state]),
        [
          ['en_class01', 'moved'],
          ['en_next001', 'active'],
        ],
      );
      assert.deepEqual(await run('m', tx => tx.enrolment.learnerPlaces(TN, 'l')), { classIds: ['cl_enro002'], unitIds: [] });
    });

    test('S1-ENR the record: details for the office and the family, accommodations for support and teachers, the plan as shared', async () => {
      const run = await school();
      const part = (by: string, revision = 1) => ({
        tenantId: TN,
        personId: 'l',
        sealed: `fe1.k.${by}`,
        updatedBy: by,
        updatedAt: T0,
        revision,
      });
      assert.equal(await run('s', tx => tx.enrolment.saveRecordPart('details', part('s'), 0)), true);
      assert.equal(await run('s', tx => tx.enrolment.saveRecordPart('details', part('s'), 0)), false, 'new once');
      assert.equal(await run('t', tx => tx.enrolment.saveRecordPart('details', part('t', 2), 1)), false, 'a teacher keeps no details');
      await assert.rejects(
        run('t', tx => tx.enrolment.saveRecordPart('details', { ...part('t'), personId: 'm' }, 0)),
        '… nor starts them',
      );
      assert.equal((await run('l', tx => tx.enrolment.recordPart(TN, 'l', 'details')))?.sealed, 'fe1.k.s', 'the learner reads theirs');
      assert.equal(await run('m', tx => tx.enrolment.recordPart(TN, 'l', 'details')), null, 'another learner does not');
      assert.equal(await run('t', tx => tx.enrolment.recordPart(TN, 'l', 'details')), null, 'nor a teacher');
      // accommodations: record.support (a manager here); the learner's teacher reads them, the office does not
      await assert.rejects(
        run('s', tx => tx.enrolment.saveRecordPart('accommodations', part('s'), 0)),
        'the office keeps no support part',
      );
      assert.equal(await run('a', tx => tx.enrolment.saveRecordPart('accommodations', part('a'), 0)), true);
      assert.equal((await run('t', tx => tx.enrolment.recordPart(TN, 'l', 'accommodations')))?.sealed, 'fe1.k.a');
      assert.equal(await run('s', tx => tx.enrolment.recordPart(TN, 'l', 'accommodations')), null);
      assert.equal(await run('a', tx => tx.enrolment.saveRecordPart('plan', { ...part('a'), audience: 'support' }, 0)), true);
      assert.equal(await run('t', tx => tx.enrolment.recordPart(TN, 'l', 'plan')), null, 'a plan for support only');
      assert.equal(await run('a', tx => tx.enrolment.saveRecordPart('plan', { ...part('a', 2), audience: 'teachers' }, 1)), true);
      assert.equal((await run('t', tx => tx.enrolment.recordPart(TN, 'l', 'plan')))?.revision, 2, 'shared with the teachers');
    });

    test('S1-ENR guardians: the office links one, once per member; the guardian and the learner see the link', async () => {
      const run = await school();
      const link = (id: string, over: Partial<GuardianLink> = {}): GuardianLink => ({
        id,
        tenantId: TN,
        learnerId: 'l',
        guardianId: 'g',
        relationship: 'parent',
        responsibility: true,
        receivesReports: true,
        emergency: true,
        priority: 1,
        contactSealed: 'fe1.k.contact',
        linkedBy: 's',
        linkedAt: T0,
        revision: 1,
        ...over,
      });
      await assert.rejects(
        run('t', tx => tx.enrolment.saveGuardianLink(link('gl_000001', { linkedBy: 't' }), 0)),
        'a teacher links none',
      );
      assert.equal(await run('s', tx => tx.enrolment.saveGuardianLink(link('gl_000001'), 0)), true);
      assert.equal(await run('s', tx => tx.enrolment.saveGuardianLink(link('gl_000002'), 0)), false, 'the same guardian once');
      assert.equal(await run('s', tx => tx.enrolment.saveGuardianLink(link('gl_000002', { guardianId: null, priority: 2 }), 0)), true);
      assert.equal(await run('s', tx => tx.enrolment.saveGuardianLink(link('gl_000001', { emergency: false, revision: 2 }), 1)), true);
      assert.deepEqual(
        (await run('l', tx => tx.enrolment.guardianLinks(TN, 'l'))).map(x => x.id),
        ['gl_000001', 'gl_000002'],
      );
      assert.deepEqual(
        (await run('g', tx => tx.enrolment.guardianLinks(TN, 'l'))).map(x => x.id),
        ['gl_000001'],
        'a guardian their own link',
      );
      assert.deepEqual(await run('m', tx => tx.enrolment.guardianLinks(TN, 'l')), []);
    });
  });
}
