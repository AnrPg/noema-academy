/// <reference types="node" />
/**
 * The WorkloadStore contract (plan S1-ASG, docs/adr/086): every adapter passes it, with the same answers as
 * cloud/sql/institutions/050_workload.sql and the generated policies. Limits: every member reads them, a manager sets the
 * school's, a unit's admin its own, never above a limit higher up (limit_raises); the load of a learner across all their
 * classes is read only by the learner, a manager or a teacher of one of their classes, by the learner's own due time,
 * excused work left out; work over a limit is recorded once; an oral check is of handed-in work, one open per piece of
 * work, moves flagged → scheduled → done (or cancelled) in the name of whoever moves it, and the learner reads it only
 * once it is scheduled. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Assignment } from '../../contracts/assignments.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { OrgUnit, UnitKind } from '../../contracts/school.ts';
import type { Submission } from '../../contracts/submissions.ts';
import { NO_LIMITS, type LoadLimits, type OralCheck, type UnitLoadLimits } from '../../contracts/workload.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2027, 0, 4, 7);
const DAY = 86_400_000;
const TN = 'tn_workld01';
const C1 = 'cl_wclass01';
const C2 = 'cl_wclass02';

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
const lim = (o: Partial<LoadLimits>): LoadLimits => ({ ...NO_LIMITS, ...o });
const limits = (unitId: string, scope: 'school' | 'unit', by: string, o: Partial<LoadLimits>): UnitLoadLimits => ({
  tenantId: TN,
  unitId,
  scope,
  limits: lim(o),
  setBy: by,
  setAt: T0,
});
const assignment = (id: string, classId: string, by: string, dueAt: number, over: Partial<Assignment> = {}): Assignment => ({
  id,
  tenantId: TN,
  classId,
  title: `Work ${id}`,
  instructions: '',
  source: { kind: 'bank', items: ['q1'] },
  learners: null,
  dueAt,
  latePolicy: { kind: 'accept' },
  points: null,
  status: 'draft',
  createdBy: by,
  createdAt: T0,
  publishedAt: null,
  aiDraft: null,
  estimatedMinutes: 30,
  workKind: 'homework',
  ...over,
});
const check = (id: string, s: Submission, by: string): OralCheck => ({
  id,
  tenantId: TN,
  classId: s.classId,
  assignmentId: s.assignmentId,
  submissionId: s.id,
  learnerId: s.learnerId,
  state: 'flagged',
  reason: 'Ask how it was built',
  requestedBy: by,
  requestedAt: T0 + 200,
  scheduledAt: null,
  minutes: null,
  place: null,
  scheduledBy: null,
  notes: null,
  outcome: null,
  outcomeReason: null,
  recordedBy: null,
  recordedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  revision: 1,
});

/** The rule a refusal names (the memory adapter's and the database's, input.constraint). */
const ruled =
  (rule: string) =>
  (e: unknown): boolean => {
    const got = (e as { params?: { rule?: string } }).params?.rule;
    if (got !== rule) console.log(`expected the rule ${rule}, got ${String(got)}:`, e);
    return got === rule;
  };

export function workloadContract(name: string, make: TenancyFactory): void {
  describe(`WorkloadStore contract: ${name}`, () => {
    // o owns a school: root → year → the class units of C1 (t teaches) and C2 (u teaches); a is an admin of C1's unit;
    // l learns in both classes, m only in C2; x is a learner of no class
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['a', 'staff'],
        ['l', 'learner'],
        ['m', 'learner'],
        ['x', 'learner'],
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
      for (const [id, by] of [
        [C1, 't'],
        [C2, 'u'],
      ] as const)
        await run(by, tx => tx.classroom.createSpace({ id, tenantId: TN, title: id, unitId: null, createdBy: by, createdAt: T0 }));
      await run('o', async tx => {
        await tx.school.createUnit(unit('ou_wroot001', null, 'school'));
        await tx.school.createUnit(unit('ou_wyear001', 'ou_wroot001', 'section'));
        await tx.school.createUnit(unit('ou_wcls0001', 'ou_wyear001', 'class', C1));
        await tx.school.createUnit(unit('ou_wcls0002', 'ou_wyear001', 'class', C2));
        await tx.school.assignRole({
          id: 'ur_wadmin01',
          tenantId: TN,
          unitId: 'ou_wcls0001',
          personId: 'a',
          role: 'admin',
          grantedBy: 'o',
          grantedAt: T0,
          revokedBy: null,
          revokedAt: null,
        });
      });
      const invite = (id: string, code: string, classId: string, by: string) =>
        run(by, tx =>
          tx.enrolment.createInvitation({
            id,
            tenantId: TN,
            code,
            role: 'learner',
            classId,
            maxUses: 10,
            uses: 0,
            expiresAt: T0 + DAY,
            status: 'active',
            createdBy: by,
            createdAt: T0,
            revokedBy: null,
            revokedAt: null,
          }),
        );
      await invite('iv_wclass01', 'WKXDCMDA', C1, 't');
      await invite('iv_wclass02', 'WKXDCMDB', C2, 'u');
      await run('l', tx => tx.enrolment.accept('WKXDCMDA', 'en_wl00001', T0 + 1));
      await run('l', tx => tx.enrolment.accept('WKXDCMDB', 'en_wl00002', T0 + 1));
      await run('m', tx => tx.enrolment.accept('WKXDCMDB', 'en_wm00001', T0 + 1));
      return run;
    }

    test('limits: every member reads them; the school’s are a manager’s; a unit’s admin only lowers its own', async () => {
      const run = await school();
      await assert.rejects(
        run('t', tx => tx.workload.saveLimits(limits('ou_wyear001', 'school', 't', { minutesPerDay: 90 }))),
        'not a teacher',
      );
      await run('o', tx => tx.workload.saveLimits(limits('ou_wyear001', 'school', 'o', { minutesPerDay: 90, testsPerWeek: 2 })));
      await assert.rejects(
        run('a', tx => tx.workload.saveLimits(limits('ou_wcls0001', 'school', 'a', { minutesPerDay: 60 }))),
        'the school’s scope',
      );
      await assert.rejects(
        run('a', tx => tx.workload.saveLimits(limits('ou_wyear001', 'unit', 'a', { minutesPerDay: 60 }))),
        'not above its unit',
      );
      await assert.rejects(
        run('a', tx => tx.workload.saveLimits(limits('ou_wcls0001', 'unit', 'o', { minutesPerDay: 60 }))),
        'in its own name',
      );
      await assert.rejects(
        run('a', tx => tx.workload.saveLimits(limits('ou_wcls0001', 'unit', 'a', { minutesPerDay: 120 }))),
        ruled('limit_raises'),
      );
      await run('a', tx => tx.workload.saveLimits(limits('ou_wcls0001', 'unit', 'a', { minutesPerDay: 60, testsPerDay: 1 })));
      await run('a', tx => tx.workload.saveLimits(limits('ou_wcls0001', 'unit', 'a', { minutesPerDay: 45 })));
      // a manager may lower the year below a unit's own: what holds is the lowest
      await run('o', tx => tx.workload.saveLimits(limits('ou_wyear001', 'school', 'o', { minutesPerDay: 40 })));
      const seen = await run('l', tx => tx.workload.limits(TN));
      assert.deepEqual(
        seen.map(r => [r.unitId, r.scope, r.limits.minutesPerDay, r.limits.testsPerDay]),
        [
          ['ou_wcls0001', 'unit', 45, null],
          ['ou_wyear001', 'school', 40, null],
        ],
      );
      assert.equal(await run('t', tx => tx.workload.clearLimits(TN, 'ou_wcls0001', 'unit')), false, 'not a teacher');
      assert.equal(await run('a', tx => tx.workload.clearLimits(TN, 'ou_wyear001', 'school')), false, 'not the school’s');
      assert.equal(await run('a', tx => tx.workload.clearLimits(TN, 'ou_wcls0001', 'unit')), true);
      assert.deepEqual(
        (await run('o', tx => tx.workload.limits(TN))).map(r => r.unitId),
        ['ou_wyear001'],
      );
    });

    test('load: across every class, by the learner’s own due time, excused work left out; read by whom it concerns', async () => {
      const run = await school();
      const due = T0 + 3 * DAY;
      await run('t', async tx => {
        await tx.assign.create(assignment('as_wload001', C1, 't', due));
        await tx.assign.create(assignment('as_wload002', C1, 't', due, { workKind: 'test', estimatedMinutes: null }));
        await tx.assign.create(assignment('as_wload003', C1, 't', due));
        await tx.assign.create(assignment('as_wdraft01', C1, 't', due));
        for (const id of ['as_wload001', 'as_wload002', 'as_wload003']) await tx.assign.publish(id, T0 + 2);
        await tx.assign.setVariant({
          tenantId: TN,
          classId: C1,
          assignmentId: 'as_wload002',
          learnerId: 'l',
          items: null,
          extraDays: 2,
          setBy: 't',
          setAt: T0 + 3,
        });
        await tx.assign.setVariant({
          tenantId: TN,
          classId: C1,
          assignmentId: 'as_wload003',
          learnerId: 'l',
          items: null,
          extraDays: 0,
          excused: true,
          setBy: 't',
          setAt: T0 + 3,
        });
        await tx.assign.setEstimate('as_wload001', 40, 'homework');
      });
      await run('u', async tx => {
        await tx.assign.create(assignment('as_wload004', C2, 'u', due, { estimatedMinutes: 20 }));
        await tx.assign.publish('as_wload004', T0 + 2);
      });
      const window = (who: string, learners: string[]) => run(who, tx => tx.workload.loadOf(TN, learners, T0, T0 + 10 * DAY));
      const mine = await window('l', ['l']);
      assert.deepEqual(
        mine.map(e => [e.assignmentId, e.classId, e.dueAt - T0, e.minutes, e.kind]),
        [
          ['as_wload001', C1, 3 * DAY, 40, 'homework'],
          ['as_wload004', C2, 3 * DAY, 20, 'homework'],
          ['as_wload002', C1, 5 * DAY, null, 'test'],
        ],
      );
      assert.deepEqual(await window('l', ['m']), [], 'a learner weighs only themselves');
      assert.equal((await window('t', ['l', 'm'])).filter(e => e.learnerId === 'l').length, 3, 't teaches l: all their classes');
      assert.equal((await window('t', ['l', 'm'])).filter(e => e.learnerId === 'm').length, 0, 'but not m, whom t does not teach');
      assert.equal((await window('o', ['m'])).length, 1, 'a manager weighs anyone');
      assert.deepEqual(await window('x', ['l']), []);
      assert.deepEqual(await run('l', tx => tx.workload.loadOf(TN, ['l'], T0 + 4 * DAY, T0 + 5 * DAY)), [], '[from, to)');
    });

    test('a variant’s extra days keep the time of day on the tenant’s calendar, across a daylight-saving change (S2-21)', async () => {
      const run = await school();
      // due Friday 26 March 2027 at 18:00 in Athens (the tenant's country's zone); the clocks go forward on the 28th
      const fri = Date.UTC(2027, 2, 26, 16);
      await run('t', async tx => {
        await tx.assign.create(assignment('as_wdst0001', C1, 't', fri));
        await tx.assign.publish('as_wdst0001', T0 + 2);
        await tx.assign.setVariant({
          tenantId: TN,
          classId: C1,
          assignmentId: 'as_wdst0001',
          learnerId: 'l',
          items: null,
          extraDays: 3,
          setBy: 't',
          setAt: T0 + 3,
        });
      });
      const load = await run('l', tx => tx.workload.loadOf(TN, ['l'], fri, fri + 10 * DAY));
      assert.deepEqual(
        load.map(e => [e.assignmentId, new Date(e.dueAt).toISOString()]),
        [['as_wdst0001', '2027-03-29T15:00:00.000Z']],
        'Monday at 18:00 summer time, not 19:00',
      );
      const mine = await run('l', tx => tx.assign.publishedFor(TN, 'l', { since: Date.UTC(2027, 2, 29, 14, 30) }));
      assert.deepEqual(
        mine.map(a => a.id),
        ['as_wdst0001'],
        'still due after 16:30 UTC on the 29th',
      );
      assert.deepEqual(
        await run('l', tx => tx.assign.publishedFor(TN, 'l', { since: Date.UTC(2027, 2, 29, 15, 30) })),
        [],
        'and no longer after 18:30',
      );
    });

    test('work published over a limit is recorded once, read by the class’s teachers and the managers', async () => {
      const run = await school();
      await run('t', async tx => {
        await tx.assign.create(assignment('as_wover001', C1, 't', T0 + 3 * DAY));
        await tx.assign.publish('as_wover001', T0 + 2);
      });
      const record = {
        tenantId: TN,
        classId: C1,
        assignmentId: 'as_wover001',
        publishedAt: T0 + 2,
        learners: 3,
        days: ['2027-01-07'],
        measures: ['minutesPerDay' as const],
      };
      await assert.rejects(
        run('u', tx => tx.workload.recordOverride({ ...record, publishedBy: 'u' })),
        'not their class',
      );
      await assert.rejects(
        run('t', tx => tx.workload.recordOverride({ ...record, publishedBy: 'o' })),
        'in their own name',
      );
      await run('t', tx => tx.workload.recordOverride({ ...record, publishedBy: 't' }));
      await assert.rejects(
        run('t', tx => tx.workload.recordOverride({ ...record, publishedBy: 't' })),
        'once',
      );
      assert.equal((await run('o', tx => tx.workload.overrides(TN, T0, T0 + DAY))).length, 1);
      assert.deepEqual((await run('t', tx => tx.workload.overrides(TN, T0, T0 + DAY)))[0]?.days, ['2027-01-07']);
      assert.equal((await run('u', tx => tx.workload.overrides(TN, T0, T0 + DAY))).length, 0);
      assert.equal((await run('l', tx => tx.workload.overrides(TN, T0, T0 + DAY))).length, 0);
    });

    test('an oral check: of handed-in work, one open at a time, flagged → scheduled → done in its keeper’s name', async () => {
      const run = await school();
      await run('t', async tx => {
        await tx.assign.create(assignment('as_woral001', C1, 't', T0 + 3 * DAY));
        await tx.assign.publish('as_woral001', T0 + 2);
      });
      const started: Submission = {
        id: 'sb_woral001',
        tenantId: TN,
        classId: C1,
        assignmentId: 'as_woral001',
        learnerId: 'l',
        status: 'started',
        startedAt: T0 + 10,
        clientKey: null,
        text: '',
        results: [],
        receivedAt: null,
        deviceAt: null,
        submittedAt: null,
        timeSource: null,
        offline: false,
        late: false,
        penalty: 0,
        version: 1,
        dueAt: null,
        groupId: null,
        members: null,
      };
      await run('l', tx => tx.submit.start(started));
      await assert.rejects(
        run('t', tx => tx.workload.addOralCheck(check('oc_woral001', started, 't'))),
        ruled('not_handed_in'),
      );
      const handed: Submission = {
        ...started,
        status: 'submitted',
        clientKey: 'key-0000wk01',
        text: 'my essay',
        receivedAt: T0 + 100,
        submittedAt: T0 + 100,
        timeSource: 'server',
      };
      assert.equal(await run('l', tx => tx.submit.handIn(handed)), true);
      await assert.rejects(
        run('u', tx => tx.workload.addOralCheck(check('oc_woral001', handed, 'u'))),
        'not their class',
      );
      await assert.rejects(run('t', tx => tx.workload.addOralCheck({ ...check('oc_woral001', handed, 't'), state: 'scheduled' })));
      await run('t', tx => tx.workload.addOralCheck(check('oc_woral001', handed, 't')));
      await assert.rejects(
        run('o', tx => tx.workload.addOralCheck(check('oc_woral002', handed, 'o'))),
        ruled('oral_check_open'),
      );
      assert.equal(await run('l', tx => tx.workload.oralCheck(TN, 'oc_woral001')), null, 'flagged: staff only');
      assert.equal(await run('u', tx => tx.workload.oralCheck(TN, 'oc_woral001')), null);
      const c = await run('t', tx => tx.workload.oralCheck(TN, 'oc_woral001'));
      assert.ok(c);
      assert.equal(c.reason, 'Ask how it was built');
      await assert.rejects(
        run('t', tx =>
          tx.workload.saveOralCheck(
            { ...c, state: 'done', recordedBy: 't', recordedAt: T0, notes: 'n', outcome: 'explained', outcomeReason: 'r' },
            1,
          ),
        ),
        ruled('oral_check_state'),
      );
      const scheduled: OralCheck = { ...c, state: 'scheduled', scheduledAt: T0 + DAY, minutes: 10, place: 'Room 12', scheduledBy: 't' };
      await assert.rejects(
        run('t', tx => tx.workload.saveOralCheck({ ...scheduled, scheduledBy: 'o' }, 1)),
        'in their own name',
      );
      assert.equal(await run('u', tx => tx.workload.saveOralCheck({ ...scheduled, scheduledBy: 'u' }, 1)), false);
      assert.equal(await run('t', tx => tx.workload.saveOralCheck(scheduled, 1)), true);
      assert.equal(await run('t', tx => tx.workload.saveOralCheck(scheduled, 1)), false, 'moved on');
      assert.equal((await run('l', tx => tx.workload.oralCheck(TN, 'oc_woral001')))?.state, 'scheduled', 'the learner sees it now');
      assert.deepEqual(
        (await run('t', tx => tx.workload.oralChecks(TN, { classId: C1, states: ['flagged', 'scheduled'] }))).map(x => x.id),
        ['oc_woral001'],
      );
      const done: OralCheck = {
        ...scheduled,
        reason: 'changed on the way',
        revision: 2,
        state: 'done',
        notes: 'Explained the sources',
        outcome: 'explained',
        outcomeReason: 'Knew it well',
        recordedBy: 't',
        recordedAt: T0 + 2 * DAY,
      };
      assert.equal(await run('t', tx => tx.workload.saveOralCheck(done, 2)), true);
      const after = await run('o', tx => tx.workload.oralCheck(TN, 'oc_woral001'));
      assert.deepEqual([after?.state, after?.outcome, after?.revision], ['done', 'explained', 3]);
      assert.equal(after?.reason, 'Ask how it was built', 'what it is about and why it was asked are never written');
      await assert.rejects(
        run('t', tx =>
          tx.workload.saveOralCheck({ ...done, revision: 3, state: 'cancelled', cancelledBy: 't', cancelledAt: T0 + 3 * DAY }, 3),
        ),
        ruled('oral_check_state'),
      );
      // closed: a new check of the same work may open
      await run('t', tx => tx.workload.addOralCheck(check('oc_woral003', handed, 't')));
      assert.equal((await run('t', tx => tx.workload.oralChecks(TN, { learnerId: 'l' }))).length, 2);
    });
  });
}
