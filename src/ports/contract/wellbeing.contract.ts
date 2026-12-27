/// <reference types="node" />
/**
 * The WellbeingStore contract (plan S1-LRS, docs/adr/097): every adapter passes it, with the same answers as
 * cloud/sql/institutions/060_lrs_wellbeing.sql and the generated policies. Strict access: an alert and its history are
 * read and written only by a counsellor or a wellbeing alert reviewer whose role (given in a unit) reaches the learner —
 * never the tenant's owner, a teacher, the learner; an invitation to talk is the counsellor's alone; the learners within
 * reach, their facts, the counsellors and the people to invite are answered only to whom the role reaches.
 * `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrgUnit, UnitKind, UnitRole } from '../../contracts/school.ts';
import { DEFAULT_WELLBEING, type AlertReview, type WellbeingAlert } from '../../contracts/wellbeing.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { assignmentSchool, T0, TN } from './assignments.contract.ts';

const unit = (id: string, parentId: string | null, kind: UnitKind, classId: string | null = null): OrgUnit => ({
  id,
  tenantId: TN,
  parentId,
  kind,
  name: `Unit ${id}`,
  code: null,
  classId,
  status: 'active',
  createdBy: 'o',
  createdAt: T0,
  archivedAt: null,
  updatedAt: T0,
  revision: 1,
});
const given = (id: string, unitId: string, personId: string, role: string): UnitRole => ({
  id,
  tenantId: TN,
  unitId,
  personId,
  role,
  grantedBy: 'o',
  grantedAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const alert = (id: string, learnerId: string, by: string, over: Partial<WellbeingAlert> = {}): WellbeingAlert => ({
  id,
  tenantId: TN,
  learnerId,
  signals: [{ kind: 'activity_drop', key: 'inst.wellbeing.signal.activity_drop', params: { before: 6, after: 1, drop: 8333 }, refs: [] }],
  origin: 'scan',
  raisedBy: by,
  raisedAt: T0 + 1000,
  status: 'new',
  updatedBy: by,
  updatedAt: T0 + 1000,
  revision: 1,
  ...over,
});
const step = (id: string, alertId: string, by: string, action: AlertReview['action'], over: Partial<AlertReview> = {}): AlertReview => ({
  id,
  tenantId: TN,
  alertId,
  learnerId: 'l',
  action,
  routedTo: null,
  recipients: 0,
  note: '',
  reviewedBy: by,
  reviewedAt: T0 + 2000,
  ...over,
});

/**
 * The school of the assignments' contract (teachers t and u, learner l in t's class, m in u's), placed in a tree: the root,
 * a department with t's class under it, u's class under the root. The counsellor c at the root reaches l and m; the
 * reviewer r at the department reaches l only.
 */
async function wellbeingSchool(make: TenancyFactory) {
  const run = await assignmentSchool(make, { kind: 'school', structure: 'units', maxMembers: 3000 });
  for (const p of ['c', 'r'])
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId: p, roles: ['staff'], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
  await run('o', async tx => {
    await tx.school.createUnit(unit('ou_wroot01', null, 'school'));
    await tx.school.createUnit(unit('ou_wdept01', 'ou_wroot01', 'department'));
    await tx.school.createUnit(unit('ou_wtcls01', 'ou_wdept01', 'class', 'cl_tclass1'));
    await tx.school.createUnit(unit('ou_wucls01', 'ou_wroot01', 'class', 'cl_uclass1'));
    await tx.school.assignRole(given('ur_wcoun001', 'ou_wroot01', 'c', 'counsellor'));
    await tx.school.assignRole(given('ur_wrevi001', 'ou_wdept01', 'r', 'wellbeing_reviewer'));
  });
  return run;
}

export function wellbeingContract(name: string, make: TenancyFactory): void {
  describe(`WellbeingStore contract: ${name}`, () => {
    test('a wellbeing role reaches the learners at or below its unit; nobody else reaches anyone', async () => {
      const run = await wellbeingSchool(make);
      assert.deepEqual(await run('c', tx => tx.wellbeing.reach(TN)), ['l', 'm']);
      assert.deepEqual(await run('r', tx => tx.wellbeing.reach(TN)), ['l']);
      for (const who of ['o', 't', 'l']) assert.deepEqual(await run(who, tx => tx.wellbeing.reach(TN)), [], `${who} reaches nobody`);
      const facts = await run('r', tx => tx.wellbeing.facts(TN, ['l', 'm'], T0, T0 + 86_400_000));
      assert.deepEqual(
        facts.map(f => f.learnerId),
        ['l'],
        'the facts of whom the role reaches only',
      );
      assert.deepEqual(await run('t', tx => tx.wellbeing.facts(TN, ['l'], T0, T0 + 86_400_000)), []);
    });

    test('an alert is read and written by the two roles only, as far as they reach', async () => {
      const run = await wellbeingSchool(make);
      await assert.rejects(
        run('t', tx => tx.wellbeing.saveAlert(alert('wa_teach001', 'l', 't'), 0)),
        'a teacher raises none',
      );
      await assert.rejects(
        run('o', tx => tx.wellbeing.saveAlert(alert('wa_owner001', 'l', 'o'), 0)),
        'nor the owner',
      );
      await assert.rejects(
        run('r', tx => tx.wellbeing.saveAlert(alert('wa_far00001', 'm', 'r'), 0)),
        'nor a reviewer out of reach',
      );
      await assert.rejects(
        run('r', tx => tx.wellbeing.saveAlert(alert('wa_name0001', 'l', 'c'), 0)),
        'nor in another’s name',
      );
      assert.equal(await run('r', tx => tx.wellbeing.saveAlert(alert('wa_l0000001', 'l', 'r'), 0)), true);
      assert.equal(await run('c', tx => tx.wellbeing.saveAlert(alert('wa_m0000001', 'm', 'c'), 0)), true);
      assert.deepEqual((await run('c', tx => tx.wellbeing.alerts(TN, { limit: 10 }))).map(a => a.id).sort(), [
        'wa_l0000001',
        'wa_m0000001',
      ]);
      assert.deepEqual(
        (await run('r', tx => tx.wellbeing.alerts(TN, { limit: 10 }))).map(a => a.id),
        ['wa_l0000001'],
      );
      for (const who of ['o', 't', 'u', 'l', 'm']) {
        assert.deepEqual(await run(who, tx => tx.wellbeing.alerts(TN, { limit: 10 })), [], `${who} reads no alert`);
        assert.equal(await run(who, tx => tx.wellbeing.alert(TN, 'wa_l0000001')), null);
      }
      const a = await run('c', tx => tx.wellbeing.alert(TN, 'wa_l0000001'));
      assert.ok(a);
      assert.deepEqual(a.signals, alert('wa_l0000001', 'l', 'r').signals, 'the signals as written');
      const next = { ...a, status: 'acknowledged' as const, updatedBy: 'c', updatedAt: T0 + 3000, revision: 2 };
      assert.equal(await run('c', tx => tx.wellbeing.saveAlert(next, 1)), true);
      assert.equal(await run('r', tx => tx.wellbeing.saveAlert({ ...next, revision: 3, updatedBy: 'r' }, 1)), false, 'a stale revision');
      assert.equal(await run('t', tx => tx.wellbeing.saveAlert({ ...next, revision: 3, updatedBy: 't' }, 2)), false, 'nor a teacher');
      assert.deepEqual(
        (await run('c', tx => tx.wellbeing.alerts(TN, { statuses: ['new'], limit: 10 }))).map(x => x.id),
        ['wa_m0000001'],
        'filtered by status',
      );
      assert.deepEqual(
        (await run('c', tx => tx.wellbeing.alerts(TN, { learnerId: 'l', limit: 10 }))).map(x => x.id),
        ['wa_l0000001'],
      );
    });

    test('the history: a reviewer reviews and hands on; only a counsellor invites someone to talk', async () => {
      const run = await wellbeingSchool(make);
      await run('r', tx => tx.wellbeing.saveAlert(alert('wa_l0000001', 'l', 'r'), 0));
      await run('r', tx => tx.wellbeing.addReview(step('wv_r0000001', 'wa_l0000001', 'r', 'acknowledge')));
      await run('r', tx =>
        tx.wellbeing.addReview(step('wv_r0000002', 'wa_l0000001', 'r', 'escalate', { routedTo: 'counsellor', recipients: 1 })),
      );
      await assert.rejects(
        run('r', tx => tx.wellbeing.addReview(step('wv_r0000003', 'wa_l0000001', 'r', 'contact', { routedTo: 'learner', recipients: 1 }))),
        'a reviewer invites nobody',
      );
      await assert.rejects(
        run('t', tx => tx.wellbeing.addReview(step('wv_t0000001', 'wa_l0000001', 't', 'note'))),
        'nor a teacher notes',
      );
      await assert.rejects(
        run('c', tx => tx.wellbeing.addReview(step('wv_c0000009', 'wa_l0000001', 'c', 'note', { learnerId: 'm' }))),
        'a review is of its alert’s learner',
      );
      await run('c', tx =>
        tx.wellbeing.addReview(step('wv_c0000001', 'wa_l0000001', 'c', 'contact', { routedTo: 'learner', recipients: 1, note: 'talk' })),
      );
      const history = await run('r', tx => tx.wellbeing.reviews(TN, 'wa_l0000001'));
      assert.deepEqual(
        history.map(h => h.id),
        ['wv_c0000001', 'wv_r0000001', 'wv_r0000002'].sort(),
      );
      assert.equal(history.find(h => h.id === 'wv_c0000001')?.note, 'talk');
      for (const who of ['o', 't', 'l'])
        assert.deepEqual(await run(who, tx => tx.wellbeing.reviews(TN, 'wa_l0000001')), [], `${who} reads none`);
    });

    test('the counsellors and the people to invite, answered only to the roles', async () => {
      const run = await wellbeingSchool(make);
      assert.deepEqual(await run('r', tx => tx.wellbeing.counsellors(TN, 'l')), ['c']);
      assert.deepEqual(await run('c', tx => tx.wellbeing.counsellors(TN, 'm')), ['c']);
      assert.deepEqual(await run('r', tx => tx.wellbeing.counsellors(TN, 'm')), [], 'not out of reach');
      assert.deepEqual(await run('t', tx => tx.wellbeing.counsellors(TN, 'l')), [], 'nor to a teacher');
      assert.deepEqual(await run('c', tx => tx.wellbeing.contacts(TN, 'l', 'learner')), ['l']);
      assert.deepEqual(await run('c', tx => tx.wellbeing.contacts(TN, 'l', 'teachers')), ['t']);
      assert.deepEqual(await run('c', tx => tx.wellbeing.contacts(TN, 'm', 'teachers')), ['u']);
      assert.deepEqual(await run('c', tx => tx.wellbeing.contacts(TN, 'l', 'guardians')), []);
      assert.deepEqual(await run('r', tx => tx.wellbeing.contacts(TN, 'l', 'learner')), [], 'a reviewer is told nobody');
      assert.deepEqual(await run('o', tx => tx.wellbeing.contacts(TN, 'l', 'learner')), [], 'nor the owner');
    });

    test('nobody gives themselves a wellbeing role; who is told of one given or ended (phase-4 review S1-01)', async () => {
      const run = await wellbeingSchool(make);
      for (const role of ['counsellor', 'wellbeing_reviewer'])
        await assert.rejects(
          run('o', tx => tx.school.assignRole({ ...given('ur_oself001', 'ou_wroot01', 'o', role), grantedBy: 'o' })),
          (e: unknown) => (e as { params?: { rule?: string } }).params?.rule === 'wellbeing_self',
          `the owner gives themselves no ${role} role`,
        );
      // the other counsellors of the school: c, but not the person the role is about
      assert.deepEqual(await run('o', tx => tx.wellbeing.roleWatchers(TN, 'ou_wdept01', 'r')), ['c']);
      // with no other counsellor, the owners
      assert.deepEqual(await run('o', tx => tx.wellbeing.roleWatchers(TN, 'ou_wroot01', 'c')), ['o']);
      // answered only to whom may give roles in the unit
      for (const who of ['t', 'c', 'r', 'l'])
        assert.deepEqual(await run(who, tx => tx.wellbeing.roleWatchers(TN, 'ou_wroot01', 'x')), [], `${who} is answered nothing`);
      // an ended counsellor role is nobody's to be told any more
      await run('o', tx => tx.school.revokeRole(TN, 'ur_wcoun001', 'o', T0 + 5000));
      assert.deepEqual(await run('o', tx => tx.wellbeing.roleWatchers(TN, 'ou_wroot01', 'r')), ['o']);
      // with no counsellor, the admins as well as the owners (phase-4 review S1-R2-07)
      await run('o', tx => tx.tenancy.setRoles(TN, 't', ['staff', 'admin'], T0 + 6000));
      assert.deepEqual(await run('o', tx => tx.wellbeing.roleWatchers(TN, 'ou_wroot01', 'r')), ['o', 't']);
    });

    test('the thresholds: set by a manager or the school’s counsellor, read by every member', async () => {
      const run = await wellbeingSchool(make);
      const rules = (by: string, revision = 1) => ({
        tenantId: TN,
        unitId: 'ou_wroot01',
        thresholds: { ...DEFAULT_WELLBEING, lateNights: 5 },
        setBy: by,
        setAt: T0,
        revision,
      });
      await assert.rejects(
        run('t', tx => tx.wellbeing.saveRules(rules('t'), 0)),
        'a teacher sets none',
      );
      await assert.rejects(
        run('r', tx => tx.wellbeing.saveRules(rules('r'), 0)),
        'nor a reviewer',
      );
      assert.equal(await run('c', tx => tx.wellbeing.saveRules(rules('c'), 0)), true);
      assert.equal(await run('o', tx => tx.wellbeing.saveRules(rules('o', 2), 1)), true);
      assert.equal(await run('o', tx => tx.wellbeing.saveRules(rules('o', 2), 1)), false, 'a stale revision');
      for (const who of ['t', 'l', 'r']) {
        const r = await run(who, tx => tx.wellbeing.rules(TN));
        assert.equal(r?.thresholds.lateNights, 5, `${who} reads them`);
        assert.equal(r.revision, 2);
      }
    });
  });
}
