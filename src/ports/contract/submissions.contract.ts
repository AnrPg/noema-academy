/// <reference types="node" />
/**
 * The SubmissionStore contract (plan A1-ASG, part 2): every adapter passes it, with the same answers as
 * cloud/sql/institutions/014_submissions.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Group } from '../../contracts/groups.ts';
import type { Submission, SubmissionPart } from '../../contracts/submissions.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { assignmentSchool, sampleAssignment, T0, TN } from './assignments.contract.ts';

const submission = (id: string, assignmentId: string, learnerId: string, classId = 'cl_tclass1'): Submission => ({
  id,
  tenantId: TN,
  classId,
  assignmentId,
  learnerId,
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
});
const part = (id: string, s: Submission, name = 'page.jpg'): SubmissionPart => ({
  id,
  tenantId: s.tenantId,
  classId: s.classId,
  submissionId: s.id,
  learnerId: s.learnerId,
  kind: 'photo',
  name,
  mime: 'image/jpeg',
  size: 1000,
  path: `${s.tenantId}/${s.assignmentId}/${s.learnerId}/${id}/${name}`,
  status: 'pending',
  createdAt: T0 + 20,
  uploadedAt: null,
  version: s.version,
});

export function submissionsContract(name: string, make: TenancyFactory): void {
  describe(`SubmissionStore contract: ${name}`, () => {
    async function published() {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.assign.create(sampleAssignment('as_subm0001', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.create(sampleAssignment('as_draft001', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.create(sampleAssignment('as_other001', 'cl_tclass1', 't', ['zz'])));
      await run('t', tx => tx.assign.publish('as_subm0001', T0 + 1));
      await run('t', tx => tx.assign.publish('as_other001', T0 + 1));
      return run;
    }

    test('two starts at once (a double tap): one starts, the other answers false, neither fails (S2-06)', async () => {
      const run = await published();
      const s = submission('sb_subm0003', 'as_subm0001', 'l');
      const twice = await Promise.all([run('l', tx => tx.submit.start(s)), run('l', tx => tx.submit.start({ ...s, id: 'sb_subm0004' }))]);
      assert.deepEqual([...twice].sort(), [false, true]);
    });

    test('a learner starts their own submission, once, only for what was published to them', async () => {
      const run = await published();
      const s = submission('sb_subm0001', 'as_subm0001', 'l');
      await assert.rejects(
        run('t', tx => tx.submit.start(s)),
        'not in someone else’s name',
      );
      await assert.rejects(run('l', tx => tx.submit.start({ ...s, learnerId: 'm' })));
      await assert.rejects(
        run('m', tx => tx.submit.start({ ...s, learnerId: 'm' })),
        'not in the class',
      );
      await assert.rejects(
        run('l', tx => tx.submit.start(submission('sb_draft001', 'as_draft001', 'l'))),
        'a draft',
      );
      await assert.rejects(
        run('l', tx => tx.submit.start(submission('sb_other001', 'as_other001', 'l'))),
        'not addressed',
      );
      assert.equal(await run('l', tx => tx.submit.start(s)), true);
      assert.equal(await run('l', tx => tx.submit.start({ ...s, id: 'sb_subm0002' })), false, 'one per learner');
      assert.equal((await run('l', tx => tx.submit.of('as_subm0001', 'l')))?.id, 'sb_subm0001');
      assert.equal((await run('t', tx => tx.submit.get('sb_subm0001')))?.learnerId, 'l', 'the class’s teacher');
      assert.equal((await run('o', tx => tx.submit.forAssignment('as_subm0001'))).length, 1, 'a manager');
      assert.equal(await run('u', tx => tx.submit.get('sb_subm0001')), null, 'not another class’s teacher');
      assert.equal(await run('m', tx => tx.submit.of('as_subm0001', 'l')), null, 'nor another learner');
    });

    test('parts go on the learner’s open submission; the hand-in happens once; a removed part leaves its file to the worker', async () => {
      const run = await published();
      const s = submission('sb_subm0003', 'as_subm0001', 'l');
      await run('l', tx => tx.submit.start(s));
      await assert.rejects(
        run('t', tx => tx.submit.addPart(part('sp_bytchr01', s))),
        'not the teacher',
      );
      await assert.rejects(run('l', tx => tx.submit.addPart({ ...part('sp_wrong001', s), classId: 'cl_uclass1' })));
      await run('l', tx => tx.submit.addPart(part('sp_page0001', s)));
      await run('l', tx => tx.submit.addPart(part('sp_page0002', s, 'p2.jpg')));
      await run('l', tx => tx.submit.markUploaded('sp_page0001', T0 + 30));
      const ps = await run('t', tx => tx.submit.parts(s.id));
      assert.deepEqual(
        ps.map(p => [p.id, p.status]),
        [
          ['sp_page0001', 'uploaded'],
          ['sp_page0002', 'pending'],
        ],
      );
      assert.equal(ps[0]?.uploadedAt, T0 + 30);
      assert.deepEqual(await run('m', tx => tx.submit.parts(s.id)), []);
      const handed: Submission = {
        ...s,
        status: 'submitted',
        clientKey: 'key-00000001',
        text: 'done',
        results: [{ item: 'q1', correct: true }],
        receivedAt: T0 + 100,
        deviceAt: T0 + 90,
        submittedAt: T0 + 90,
        timeSource: 'device',
        offline: false,
        late: false,
        penalty: 0,
      };
      assert.equal(await run('t', tx => tx.submit.handIn(handed)), false, 'only the learner');
      assert.equal(await run('l', tx => tx.submit.handIn(handed)), true);
      assert.equal(await run('l', tx => tx.submit.handIn({ ...handed, text: 'again' })), false, 'once');
      const got = await run('t', tx => tx.submit.get(s.id));
      assert.equal(got?.status, 'submitted');
      assert.equal(got.text, 'done');
      assert.deepEqual(got.results, [{ item: 'q1', correct: true }]);
      assert.equal(got.submittedAt, T0 + 90);
      assert.equal(got.timeSource, 'device');
      await assert.rejects(
        run('l', tx => tx.submit.addPart(part('sp_late0001', s))),
        'no part after the hand-in',
      );
    });

    test('a teacher asks for handed-in work again: the hand-in is kept as a version, the next one opens with its own parts', async () => {
      const run = await published();
      const s = submission('sb_subm0005', 'as_subm0001', 'l');
      await run('l', tx => tx.submit.start(s));
      await run('l', tx => tx.submit.addPart(part('sp_vers0001', s)));
      const ask = (by: string, x: Submission = s) => ({ submission: x, by, reason: 'units', nextDueAt: T0 + 500, at: T0 + 200 });
      assert.equal(await run('t', tx => tx.submit.reopen(ask('t'))), null, 'not handed in yet');
      const handed: Submission = {
        ...s,
        status: 'submitted',
        clientKey: 'key-vers0001',
        text: 'first',
        receivedAt: T0 + 100,
        submittedAt: T0 + 100,
        timeSource: 'server',
        late: true,
        penalty: 10,
      };
      await run('l', tx => tx.submit.handIn(handed));
      await assert.rejects(
        run('l', tx => tx.submit.reopen(ask('l', handed))),
        'not the learner',
      );
      assert.equal(await run('u', tx => tx.submit.reopen(ask('u', handed))), null, 'not another class’s teacher');
      await assert.rejects(
        run('t', tx => tx.submit.reopen(ask('o', handed))),
        'only in their own name',
      );
      assert.equal(await run('t', tx => tx.submit.reopen(ask('t', handed))), 2);
      assert.equal(await run('o', tx => tx.submit.reopen(ask('o', handed))), null, 'version 1 is no longer the one handed in');
      const now = await run('l', tx => tx.submit.of('as_subm0001', 'l'));
      assert.deepEqual(
        [now?.status, now?.version, now?.dueAt, now?.text, now?.clientKey, now?.late, now?.penalty],
        ['started', 2, T0 + 500, '', null, false, 0],
      );
      const vs = await run('l', tx => tx.submit.versions(s.id));
      assert.deepEqual(
        vs.map(v => [v.version, v.text, v.clientKey, v.late, v.penalty, v.reopenedBy, v.reason, v.nextDueAt]),
        [[1, 'first', 'key-vers0001', true, 10, 't', 'units', T0 + 500]],
      );
      assert.equal((await run('t', tx => tx.submit.versions(s.id))).length, 1, 'the teacher reads them');
      assert.deepEqual(await run('m', tx => tx.submit.versions(s.id)), [], 'nor another learner');
      const opened = { ...s, version: 2 };
      await assert.rejects(
        run('l', tx => tx.submit.addPart(part('sp_vers0002', s))),
        'a part of version 1 no longer',
      );
      await run('l', tx => tx.submit.addPart(part('sp_vers0003', opened)));
      assert.deepEqual(
        (await run('t', tx => tx.submit.parts(s.id))).map(p => [p.id, p.version]),
        [
          ['sp_vers0001', 1],
          ['sp_vers0003', 2],
        ],
      );
      assert.equal(await run('l', tx => tx.submit.handIn({ ...handed, version: 3 })), false, 'only the open version');
      const again: Submission = {
        ...handed,
        version: 2,
        dueAt: T0 + 500,
        clientKey: 'key-vers0002',
        text: 'second',
        late: false,
        penalty: 0,
      };
      assert.equal(await run('l', tx => tx.submit.handIn(again)), true);
      assert.equal((await run('t', tx => tx.submit.get(s.id)))?.text, 'second');
    });

    test('a group hands in one submission: any member starts it and sends parts, every member reads it; groups stay once work started', async () => {
      const run = await published();
      // a second learner in t's class
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 'n', roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      await run('n', tx => tx.enrolment.accept('ABCDEFGH', 'en_n1', T0 + 1));
      const group = (id: string, number: number, members: string[], by = 't'): Group => ({
        id,
        tenantId: TN,
        classId: 'cl_tclass1',
        assignmentId: 'as_subm0001',
        number,
        name: null,
        members,
        formedBy: by,
        formedAt: T0 + 5,
      });
      await assert.rejects(
        run('l', tx => tx.assign.setGroups('as_subm0001', [group('gp_bylearner', 1, ['l', 'n'], 'l')])),
        'a learner forms none',
      );
      await assert.rejects(
        run('t', tx => tx.assign.setGroups('as_subm0001', [group('gp_twice001', 1, ['l', 'n']), group('gp_twice002', 2, ['n'])])),
        'a learner in one group',
      );
      await run('t', tx => tx.assign.setGroups('as_subm0001', [group('gp_first001', 1, ['l'])]));
      await run('t', tx => tx.assign.setGroups('as_subm0001', [group('gp_pair0001', 1, ['l', 'n'])]));
      assert.deepEqual(
        (await run('n', tx => tx.assign.groups('as_subm0001'))).map(g => [g.id, g.members]),
        [['gp_pair0001', ['l', 'n']]],
        'formed again: replaced; the class reads them',
      );
      await assert.rejects(
        run('l', tx => tx.assign.setGroups('as_subm0001', [])),
        'a learner removes none',
      );
      const own = submission('sb_grp00001', 'as_subm0001', 'l');
      await assert.rejects(
        run('l', tx => tx.submit.start(own)),
        'in a group, not on their own',
      );
      const s: Submission = { ...own, groupId: 'gp_pair0001', members: ['l', 'n'] };
      assert.equal(await run('l', tx => tx.submit.start(s)), true);
      assert.equal(await run('n', tx => tx.submit.start({ ...s, id: 'sb_grp00002', learnerId: 'n' })), false, 'one per group');
      assert.equal((await run('n', tx => tx.submit.of('as_subm0001', 'n')))?.id, 'sb_grp00001', 'the other member finds it');
      await run('n', tx => tx.submit.addPart({ ...part('sp_grpn0001', s), learnerId: 'n' }));
      assert.deepEqual(
        (await run('l', tx => tx.submit.parts(s.id))).map(p => [p.id, p.learnerId]),
        [['sp_grpn0001', 'n']],
        'a member reads the parts another sent',
      );
      assert.deepEqual(
        (await run('t', tx => tx.submit.partsOf([s.id, 'sb_nothing1']))).map(p => p.id),
        ['sp_grpn0001'],
        'several submissions’ parts at once',
      );
      assert.deepEqual(await run('m', tx => tx.submit.partsOf([s.id])), [], 'none for someone else');
      assert.deepEqual(await run('t', tx => tx.submit.partsOf([])), []);
      await run('l', tx => tx.submit.markUploaded('sp_grpn0001', T0 + 30));
      const handed: Submission = {
        ...s,
        status: 'submitted',
        clientKey: 'key-grp00001',
        text: 'ours',
        receivedAt: T0 + 100,
        submittedAt: T0 + 100,
        timeSource: 'server',
      };
      assert.equal(await run('n', tx => tx.submit.handIn(handed)), true, 'any member hands it in');
      assert.equal((await run('l', tx => tx.submit.get(s.id)))?.text, 'ours');
      assert.equal(await run('m', tx => tx.submit.get(s.id)), null, 'nobody else');
      await run('t', tx =>
        tx.feedback.grade({
          id: 'gr_grp00001',
          tenantId: TN,
          classId: 'cl_tclass1',
          assignmentId: 'as_subm0001',
          submissionId: s.id,
          learnerId: 'l',
          choices: [{ criterion: 'c1', level: 'hi', comment: '' }],
          comment: '',
          points: 3,
          maxPoints: 4,
          penalty: 0,
          final: 3,
          gradedBy: 't',
          gradedAt: T0 + 200,
          version: 1,
        }),
      );
      assert.deepEqual(
        (await run('n', tx => tx.feedback.latestGrades('as_subm0001'))).map(g => [g.id, g.learnerId, g.members]),
        [['gr_grp00001', 'l', ['l', 'n']]],
        'a group’s grade names its members, so each one takes it into the gradebook (S2-04)',
      );
      await assert.rejects(
        run('t', tx => tx.assign.setGroups('as_subm0001', [])),
        'the groups stay once work started',
      );
    });

    test('a hand-in’s times and lateness hold: believable times, late past the due time (S2-22)', async () => {
      const run = await published();
      const s = submission('sb_hand0001', 'as_subm0001', 'l');
      await run('l', tx => tx.submit.start(s));
      const due = T0 + 7 * 86_400_000;
      const base = { ...s, status: 'submitted' as const, clientKey: 'key-hand0001', receivedAt: due + 3_600_000 };
      await assert.rejects(
        run('l', tx => tx.submit.handIn({ ...base, submittedAt: due + 7_200_000, timeSource: 'server' })),
        'not counted after it arrived',
      );
      await assert.rejects(
        run('l', tx => tx.submit.handIn({ ...base, submittedAt: due - 1, timeSource: 'server' })),
        'the server’s time is the arrival’s',
      );
      await assert.rejects(
        run('l', tx => tx.submit.handIn({ ...base, submittedAt: due - 80 * 3_600_000, timeSource: 'device' })),
        'a device’s time at most 72 hours back',
      );
      await assert.rejects(
        run('l', tx => tx.submit.handIn({ ...base, submittedAt: base.receivedAt, timeSource: 'server', late: false })),
        'past the due time it is late',
      );
      assert.equal(
        await run('l', tx => tx.submit.handIn({ ...base, submittedAt: due - 60_000, timeSource: 'device', late: false })),
        true,
        'the device’s time before the due time: on time',
      );
    });

    test('forming groups and a learner starting their own work never both commit (S2-09)', async () => {
      const run = await published();
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 'n', roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      await run('n', tx => tx.enrolment.accept('ABCDEFGH', 'en_n1', T0 + 1));
      const pair: Group = {
        id: 'gp_race0001',
        tenantId: TN,
        classId: 'cl_tclass1',
        assignmentId: 'as_subm0001',
        number: 1,
        name: null,
        members: ['l', 'n'],
        formedBy: 't',
        formedAt: T0 + 5,
      };
      const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
      // the teacher forms the groups and holds the transaction open; meanwhile l starts their own work
      const forming = run('t', async tx => {
        await tx.assign.setGroups('as_subm0001', [pair]);
        await pause(300);
      }).then(
        () => true,
        () => false,
      );
      await pause(50);
      const starting = run('l', tx => tx.submit.start(submission('sb_race0001', 'as_subm0001', 'l'))).then(
        started => started,
        () => false,
      );
      const [formed, started] = await Promise.all([forming, starting]);
      assert.ok(formed !== started, `exactly one of them (formed ${String(formed)}, started ${String(started)})`);
    });
  });
}
