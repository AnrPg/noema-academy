/// <reference types="node" />
/**
 * The ProgrammeLearningStore and ProgrammeWork contract (plan LX-INST, docs/adr/096): every adapter passes it, with the same
 * answers as cloud/sql/institutions/059_programme_learning.sql and the generated policies. The worker finds the tenants
 * due a run (a school structure, the switches not off, no run, an old one, or a refresh asked for), reads their structure
 * and evidence (only shared raw answers on mapped items, in the window), and saves; the managers read every unit's rows,
 * a role allowing learning.overview in a unit that unit's and those below it, the staff the run; a learner, a teacher
 * without such a role and an outsider read nothing; a refresh is asked for by a manager or whoever may overview the root.
 * `make()` gives a fresh, empty unit of work and the worker's side over the same data.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { CoverageRow, ProgrammeRun, ResultCell } from '../../contracts/programme.ts';
import type { OrgUnit, UnitKind } from '../../contracts/school.ts';
import type { ShareContract, SharedEvent } from '../../contracts/share.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import type { ProgrammeWork } from '../programme.ts';
import { sampleTenant } from './tenancy.contract.ts';

export type ProgrammeFactory = () => Promise<{ readonly transact: TenancyUnitOfWork; readonly work: ProgrammeWork }>;

const T0 = Date.UTC(2027, 0, 11, 9);
const TN = 'tn_prog0001';
const CL = 'cl_progA001';
const LEARNERS = ['l1', 'l2', 'l3'];
const DAY = 86_400_000;

const unit = (id: string, parentId: string | null, kind: UnitKind, over: Partial<OrgUnit> = {}): OrgUnit => ({
  id,
  tenantId: TN,
  parentId,
  kind,
  name: `Unit ${id}`,
  code: null,
  classId: null,
  status: 'active',
  createdBy: 'o',
  createdAt: T0,
  archivedAt: null,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const space: ClassSpace = { id: CL, tenantId: TN, title: 'A', unitId: null, createdBy: 't', createdAt: T0 };
const invite: Invitation = {
  id: 'iv_progA001',
  tenantId: TN,
  code: 'PQRSTUVW',
  role: 'learner',
  classId: CL,
  maxUses: 10,
  uses: 0,
  expiresAt: T0 + DAY,
  status: 'active',
  createdBy: 't',
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
};
const contract = (person: string): ShareContract => ({
  id: `sc_p${person}000001`,
  tenantId: TN,
  enrolmentId: `en_p${person}`,
  personId: person,
  classId: CL,
  subjects: ['math'],
  types: ['answer.given'],
  detail: 'raw',
  from: T0,
  until: null,
  status: 'proposed',
  proposedBy: 't',
  proposedAt: T0,
  acceptedAt: null,
  endedBy: null,
  endedAt: null,
});
const answer = (person: string, n: number, item: string, at: number): SharedEvent => ({
  tenantId: TN,
  contractId: `sc_p${person}000001`,
  enrolmentId: `en_p${person}`,
  personId: person,
  classId: CL,
  eventId: `ev_${person}_${String(n)}`,
  type: 'answer.given',
  subject: 'math',
  item,
  day: new Date(at).toISOString().slice(0, 10),
  hlc: `${String(at).padStart(15, '0')}-00000-dev1`,
  detail: 'raw',
  data: { ok: n % 2 === 0 },
  receivedAt: at + 5,
});
const run0 = (over: Partial<ProgrammeRun> = {}): ProgrammeRun => ({
  tenantId: TN,
  from: '2027-01-04',
  to: '2027-01-11',
  weeks: 2,
  timeZone: 'UTC',
  term: false,
  units: 2,
  outcomes: 1,
  shown: 1,
  hidden: 1,
  cut: false,
  computedAt: T0 + 1000,
  requestedAt: null,
  ...over,
});
const cov = (unitId: string, classes: number): CoverageRow => ({
  tenantId: TN,
  unitId,
  outcomeId: 'lo_prog0001',
  classes,
  syllabus: 0,
  planned: classes,
  taught: classes,
  assigned: 0,
  examined: 0,
});
const cell = (unitId: string, outcomeId: string, week: number, hidden: ResultCell['hidden'] = null): ResultCell => ({
  tenantId: TN,
  unitId,
  outcomeId,
  week,
  n: hidden ? 0 : 6,
  counted: hidden ? 0 : 6,
  mastered: hidden ? 0 : 4,
  developing: 0,
  notYet: hidden ? 0 : 2,
  none: 0,
  exams: 0,
  practice: hidden ? 0 : 6,
  hidden,
});
const event: CloudEvent = {
  specversion: '1.0',
  id: 'evt_prog0001',
  source: '/noema/report',
  type: 'noema.report.ProgrammeLearningRefreshed.v1',
  subject: TN,
  time: new Date(T0).toISOString(),
  datacontenttype: 'application/json',
  tenantid: TN,
  data: { tenantId: TN },
};

/** o owns a school: root → maths (department) → class A (t's, learners l1–l3 sharing math); h may overview maths; x is outside */
async function programmeSchool(run: TenancyUnitOfWork) {
  const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
  const members: [string, Role][] = [
    ['h', 'teacher'],
    ['t', 'teacher'],
    ['s', 'staff'],
    ...LEARNERS.map((l): [string, Role] => [l, 'learner']),
  ];
  for (const [personId, role] of members)
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
  await run('o', tx =>
    tx.consent.signDpa({ tenantId: TN, textVersion: 'dpa@2026-12-23', signedBy: 'o', signerName: 'O', signerRole: 'Owner', signedAt: T0 }),
  );
  await run('t', tx => tx.classroom.createSpace(space));
  await run('t', tx => tx.enrolment.createInvitation(invite));
  for (const l of LEARNERS) await run(l, tx => tx.enrolment.accept('PQRSTUVW', `en_p${l}`, T0 + 1));
  await run('o', async tx => {
    await tx.school.createUnit(unit('ou_progroot', null, 'school'));
    await tx.school.createUnit(unit('ou_progmath', 'ou_progroot', 'department'));
    await tx.school.createUnit(unit('ou_progclsA', 'ou_progmath', 'class', { classId: CL }));
    await tx.school.saveRole(
      {
        id: 'rl_overv001',
        tenantId: TN,
        name: 'Head',
        actions: ['learning.overview'],
        createdBy: 'o',
        createdAt: T0,
        updatedAt: T0,
        revision: 1,
      },
      0,
    );
    await tx.school.assignRole({
      id: 'ur_overv001',
      tenantId: TN,
      unitId: 'ou_progmath',
      personId: 'h',
      role: 'rl_overv001',
      grantedBy: 'o',
      grantedAt: T0,
      revokedBy: null,
      revokedAt: null,
    });
    await tx.plans.addOutcome({
      id: 'lo_prog0001',
      tenantId: TN,
      frameworkId: null,
      code: 'F1',
      text: 'Fractions',
      lang: 'en',
      subject: 'math',
      taxonomy: null,
      levels: [],
      release: null,
      madeBy: 'o',
      madeAt: T0,
    });
    await tx.plans.addMap({
      id: 'om_prog0001',
      tenantId: TN,
      outcomeId: 'lo_prog0001',
      kind: 'item',
      subject: 'math',
      item: 'q1',
      target: null,
      madeBy: 'o',
      madeAt: T0,
    });
  });
  for (const l of LEARNERS) {
    await run('t', tx => tx.share.propose(contract(l)));
    await run(l, tx => tx.share.setStatus(`sc_p${l}000001`, 'proposed', 'accepted', T0 + 2));
  }
}

export function programmeContract(name: string, make: ProgrammeFactory): void {
  describe(`ProgrammeLearningStore contract: ${name}`, () => {
    test('the worker finds the school, reads its structure and the window’s mapped answers, saves; readers see what is theirs', async () => {
      const { transact: run, work } = await make();
      await programmeSchool(run);
      assert.deepEqual(await work.due(T0 + 1000, DAY, 3_600_000, 10), [TN], 'a school with no run is due');
      const s = await work.sources(TN, 2000);
      assert.deepEqual(
        s.units.map(u => `${u.id}:${u.kind}:${u.classId ?? ''}`),
        ['ou_progclsA:class:cl_progA001', 'ou_progmath:department:', 'ou_progroot:school:'],
      );
      assert.ok(
        s.teachers.some(x => x.classId === CL && x.personId === 't'),
        'the class’s maker teaches it',
      );
      assert.deepEqual(s.outcomes, [{ id: 'lo_prog0001' }]);
      assert.deepEqual(s.maps, [{ outcomeId: 'lo_prog0001', subject: 'math', item: 'q1' }]);
      assert.equal(s.timeZone.length > 0, true);

      for (const [i, l] of LEARNERS.entries())
        await run(l, tx =>
          tx.share.receive([
            answer(l, i * 2, 'q1', T0 + 10 + i),
            answer(l, i * 2 + 1, 'q9', T0 + 20 + i),
            answer(l, 50 + i, 'q1', T0 + 30 * DAY),
          ]),
        );
      const ev = await work.evidence(TN, T0, T0 + 7 * DAY, 100, 100);
      assert.deepEqual(
        ev.answers.map(a => `${a.personId}:${a.item}:${String(a.ok)}:${String(a.at - T0)}`),
        ['l1:q1:true:10', 'l2:q1:true:11', 'l3:q1:true:12'],
        'only mapped items, in the window, oldest first, at their stamp',
      );
      assert.deepEqual(ev.diagnoses, []);
      assert.equal(ev.cut, false);
      const cutting = await work.evidence(TN, T0, T0 + 7 * DAY, 2, 100);
      assert.deepEqual(
        cutting.answers.map(a => a.personId),
        ['l2', 'l3'],
        'over the limit: the newest kept, and said',
      );
      assert.equal(cutting.cut, true);

      await work.save(
        run0(),
        [cov('ou_progroot', 1), cov('ou_progmath', 1), cov('ou_progclsA', 1)],
        [
          cell('ou_progroot', 'lo_prog0001', 1),
          cell('ou_progroot', 'lo_prog0001', 2),
          cell('ou_progmath', 'lo_prog0001', 2, 'differencing'),
        ],
        [
          {
            tenantId: TN,
            unitId: 'ou_progroot',
            code: 'heavier_faster',
            classes: 2,
            ofClasses: 2,
            counted: 9,
            seen: 6,
            still: 3,
            hidden: null,
          },
          { tenantId: TN, unitId: 'ou_progroot', code: 'used_up', classes: 1, ofClasses: 2, counted: 9, seen: 5, still: 1, hidden: null },
          {
            tenantId: TN,
            unitId: 'ou_progmath',
            code: 'heavier_faster',
            classes: 0,
            ofClasses: 0,
            counted: 0,
            seen: 0,
            still: 0,
            hidden: 'differencing',
          },
        ],
        [event],
        T0 + 500,
      );
      assert.deepEqual(await work.due(T0 + 2000, DAY, 3_600_000, 10), [], 'a fresh run is not due');
      assert.deepEqual(await work.due(T0 + 1000 + DAY, DAY, 3_600_000, 10), [TN], 'a day later it is');

      const units = ['ou_progroot', 'ou_progmath', 'ou_progclsA'];
      const read = (p: string) =>
        run(p, async tx => ({
          run: await tx.programme.run(TN),
          cov: (await tx.programme.coverage(TN, units, ['lo_prog0001'])).map(c => c.unitId),
          cells: (await tx.programme.cells(TN, units, ['lo_prog0001', ''], null)).map(
            c => `${c.unitId}:${String(c.week)}:${c.hidden ?? ''}`,
          ),
          mis: (await tx.programme.misconceptions(TN, units)).map(m => `${m.unitId}:${m.code}:${String(m.still)}:${m.hidden ?? ''}`),
        }));
      const o = await read('o');
      assert.equal(o.run?.weeks, 2);
      assert.deepEqual(o.cov, ['ou_progclsA', 'ou_progmath', 'ou_progroot'], 'a manager reads every unit');
      assert.deepEqual(o.cells, ['ou_progmath:2:differencing', 'ou_progroot:1:', 'ou_progroot:2:']);
      assert.deepEqual(
        o.mis,
        ['ou_progmath:heavier_faster:0:differencing', 'ou_progroot:heavier_faster:3:', 'ou_progroot:used_up:1:'],
        'the misconceptions by unit, the most widely seen first (S3-04)',
      );
      const h = await read('h');
      assert.deepEqual(h.cov, ['ou_progclsA', 'ou_progmath'], 'a head of maths: maths and below, never the school');
      assert.deepEqual(h.cells, ['ou_progmath:2:differencing']);
      assert.deepEqual(h.mis, ['ou_progmath:heavier_faster:0:differencing'], 'a head of maths: maths only');
      assert.ok(h.run, 'the run (window, counts) is the staff’s');
      const t = await read('t');
      assert.deepEqual([t.cov, t.cells, t.mis], [[], [], []], 'a teacher without the role reads no unit');
      for (const p of ['l1', 'x']) {
        const r = await read(p);
        assert.deepEqual([r.run, r.cov, r.cells, r.mis], [null, [], [], []], `${p} reads nothing`);
      }
      const one = await run('o', tx => tx.programme.cells(TN, ['ou_progroot'], ['lo_prog0001'], 2));
      assert.deepEqual(
        one.map(c => [c.week, c.n, c.mastered, c.notYet]),
        [[2, 6, 4, 2]],
        'one week',
      );

      // a refresh: a manager asks, a head of maths may not (not the root), the run is due within the hour
      assert.equal(await run('h', tx => tx.programme.requestRefresh(TN, T0 + 3000)), false);
      assert.equal(await run('t', tx => tx.programme.requestRefresh(TN, T0 + 3000)), false);
      assert.equal(await run('o', tx => tx.programme.requestRefresh(TN, T0 + 3000)), true);
      assert.equal((await run('o', tx => tx.programme.run(TN)))?.requestedAt, T0 + 3000);
      assert.deepEqual(await work.due(T0 + 2000, DAY, 3_600_000, 10), [], 'not twice within the hour');
      assert.deepEqual(await work.due(T0 + 1000 + 3_600_000, DAY, 3_600_000, 10), [TN]);
      // a save answers the refresh asked for before it started, and keeps one asked for while it ran
      await work.save(run0({ computedAt: T0 + 5000 }), [], [], [], [], T0 + 2500);
      assert.equal((await run('o', tx => tx.programme.run(TN)))?.requestedAt, T0 + 3000, 'asked while the run was worked out');
      await work.save(run0({ computedAt: T0 + 6000 }), [], [], [], [], T0 + 5500);
      assert.equal((await run('o', tx => tx.programme.run(TN)))?.requestedAt, null);
      assert.deepEqual(await run('o', tx => tx.programme.cells(TN, units, ['lo_prog0001', ''], null)), [], 'a save replaces every row');
      assert.deepEqual(await run('o', tx => tx.programme.misconceptions(TN, units)), [], '… the misconceptions too');
    });

    test('a school with a switch off is not due; a tenant without units never is', async () => {
      const { transact: run, work } = await make();
      await programmeSchool(run);
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'programme_learning', enabled: false, setBy: 'o', setAt: T0 }));
      assert.deepEqual(await work.due(T0 + 1000, DAY, 3_600_000, 10), []);
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'programme_learning', enabled: true, setBy: 'o', setAt: T0 }));
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'school', enabled: false, setBy: 'o', setAt: T0 }));
      assert.deepEqual(await work.due(T0 + 1000, DAY, 3_600_000, 10), []);
    });

    test('a tenant whose run failed waits the gap and goes after the others; a saved run clears it (S1-03)', async () => {
      const { transact: run, work } = await make();
      await programmeSchool(run);
      await work.failed(TN, T0 + 1000);
      assert.deepEqual(await work.due(T0 + 2000, DAY, 3_600_000, 10), [], 'not again within the gap');
      assert.deepEqual(await work.due(T0 + 1000 + 3_600_000, DAY, 3_600_000, 10), [TN], 'after it, again');
      // a failure stamped late (the run at T0 + 1000 saved after it): left in place, it would hold the tenant back a day on
      await work.failed(TN, T0 + DAY);
      await work.save(run0(), [], [], [], [], T0 + 1000);
      assert.deepEqual(await work.due(T0 + 2000 + DAY, DAY, 3_600_000, 10), [TN], 'the failure cleared: due a day after its run');
    });

    test('nobody writes the rows but the worker', async () => {
      const { transact: run, work } = await make();
      await programmeSchool(run);
      await work.save(run0(), [cov('ou_progroot', 1)], [], [], [], T0);
      // the API's port has no write; the policies give a person no insert (insert: { any: [] })
      const r = await run('o', tx => tx.programme.run(TN));
      assert.equal(r?.units, 2);
    });
  });
}
