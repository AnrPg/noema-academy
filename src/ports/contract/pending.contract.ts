/// <reference types="node" />
/**
 * The PendingWorkStore contract (plan A1-BOARD, docs/adr/046): every adapter passes it, with the same answers as
 * cloud/sql/institutions/023_pending.sql under the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS } from '../../contracts/assignments.ts';
import type { Grade } from '../../contracts/feedback.ts';
import type { WorkFact } from '../../contracts/pending.ts';
import type { Submission } from '../../contracts/submissions.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN, sampleAssignment } from './assignments.contract.ts';
import { gradeSchool } from './gradebook.contract.ts';

const work = (id: string, assignmentId: string, learnerId: string): Submission => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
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
const handed = (s: Submission): Submission => ({
  ...s,
  status: 'submitted',
  clientKey: `key-${s.id}`,
  text: 'done',
  receivedAt: T0 + 20,
  submittedAt: T0 + 20,
  timeSource: 'server',
});
const grade = (s: Submission): Grade => ({
  id: `gr_${s.id.slice(3)}`,
  tenantId: TN,
  classId: s.classId,
  assignmentId: s.assignmentId,
  submissionId: s.id,
  learnerId: s.learnerId,
  choices: [{ criterion: 'ideas', level: 'strong', comment: '' }],
  comment: '',
  points: 4,
  maxPoints: 4,
  penalty: 0,
  final: 4,
  gradedBy: 't',
  gradedAt: T0 + 30,
  version: 1,
});
const brief = (w: WorkFact) => [w.assignmentId, w.learnerId, w.status, w.dueAt, w.submissionId, w.gradedVersion] as const;

export function pendingContract(name: string, make: TenancyFactory): void {
  describe(`PendingWorkStore contract: ${name}`, () => {
    /** t's class with learners l and n (and m elsewhere); g is l's guardian. Three published assignments: one to the whole
     *  class (l hands it in), one to l and zz by name (l has an extension), one still a draft; one in u's class. */
    async function board() {
      const run = await gradeSchool(make);
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 'n', roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      await run('n', tx => tx.enrolment.accept('ABCDEFGH', 'en_n1', T0 + 1));
      await run('t', tx => tx.assign.create({ ...sampleAssignment('as_whole001', 'cl_tclass1', 't'), dueAt: T0 + 2 * DAY_MS }));
      await run('t', tx => tx.assign.create({ ...sampleAssignment('as_named001', 'cl_tclass1', 't', ['l', 'zz']), dueAt: T0 + DAY_MS }));
      await run('t', tx => tx.assign.create(sampleAssignment('as_draft001', 'cl_tclass1', 't')));
      await run('u', tx => tx.assign.create(sampleAssignment('as_uclass01', 'cl_uclass1', 'u')));
      for (const [who, id] of [
        ['t', 'as_whole001'],
        ['t', 'as_named001'],
        ['u', 'as_uclass01'],
      ] as const)
        await run(who, tx => tx.assign.publish(id, T0 + 2));
      await run('t', tx =>
        tx.assign.grantExtension({
          tenantId: TN,
          classId: 'cl_tclass1',
          assignmentId: 'as_named001',
          learnerId: 'l',
          dueAt: T0 + 5 * DAY_MS,
          grantedBy: 't',
          grantedAt: T0 + 3,
        }),
      );
      const s = work('sb_whole0l1', 'as_whole001', 'l');
      await run('l', tx => tx.submit.start(s));
      await run('l', tx => tx.submit.handIn(handed(s)));
      return { run, s };
    }

    test('a class’s teacher reads every learner’s work on what was published; nobody else’s class', async () => {
      const { run } = await board();
      const all = await run('t', tx => tx.pending.work({ tenantId: TN, classIds: ['cl_tclass1'], learnerId: null }));
      assert.deepEqual(all.map(brief), [
        ['as_named001', 'l', 'none', T0 + 5 * DAY_MS, null, null],
        ['as_named001', 'zz', 'none', T0 + DAY_MS, null, null],
        ['as_whole001', 'l', 'submitted', T0 + 2 * DAY_MS, 'sb_whole0l1', null],
        ['as_whole001', 'n', 'none', T0 + 2 * DAY_MS, null, null],
      ]);
      assert.equal(all[2]?.submittedAt, T0 + 20);
      assert.deepEqual(
        await run('u', tx => tx.pending.work({ tenantId: TN, classIds: ['cl_tclass1'], learnerId: null })),
        [],
        'not another class’s teacher',
      );
      const owner = await run('o', tx => tx.pending.work({ tenantId: TN, classIds: null, learnerId: null }));
      assert.deepEqual([...new Set(owner.map(w => w.classId))], ['cl_tclass1', 'cl_uclass1'], 'a manager reads every class');
    });

    test('a learner reads their own work; a grade on the version takes it off', async () => {
      const { run, s } = await board();
      const mine = await run('l', tx => tx.pending.work({ tenantId: TN, classIds: null, learnerId: 'l' }));
      assert.deepEqual(mine.map(brief), [
        ['as_named001', 'l', 'none', T0 + 5 * DAY_MS, null, null],
        ['as_whole001', 'l', 'submitted', T0 + 2 * DAY_MS, 'sb_whole0l1', null],
      ]);
      assert.deepEqual(
        await run('n', tx => tx.pending.work({ tenantId: TN, classIds: null, learnerId: 'l' })),
        [],
        'not another learner’s',
      );
      await run('t', tx =>
        tx.feedback.setRubric({
          tenantId: TN,
          classId: 'cl_tclass1',
          assignmentId: 'as_whole001',
          criteria: [{ id: 'ideas', title: 'Ideas', levels: [{ id: 'strong', label: 'strong', points: 4, description: '' }] }],
          setBy: 't',
          setAt: T0 + 25,
        }),
      );
      await run('t', tx => tx.feedback.grade(grade(s)));
      const after = await run('l', tx => tx.pending.work({ tenantId: TN, classIds: ['cl_tclass1'], learnerId: 'l' }));
      assert.equal(after.find(w => w.assignmentId === 'as_whole001')?.gradedVersion, 1, 'graded, at once');
    });

    test('a guardian reads where their ward’s work stands, never the work’s ids; nobody else does', async () => {
      const { run } = await board();
      const ward = await run('g', tx => tx.pending.wardWork(TN, 'l'));
      assert.deepEqual(ward.map(brief), [
        ['as_named001', 'l', 'none', T0 + 5 * DAY_MS, null, null],
        ['as_whole001', 'l', 'submitted', T0 + 2 * DAY_MS, null, null],
      ]);
      assert.deepEqual(await run('g', tx => tx.pending.wardWork(TN, 'n')), [], 'not someone else’s child');
      assert.deepEqual(await run('n', tx => tx.pending.wardWork(TN, 'l')), [], 'not a classmate');
      assert.deepEqual(await run('t', tx => tx.pending.wardWork(TN, 'l')), [], 'not a teacher (they read the class)');
    });

    test('a window forgets old work not handed in; an excused learner is marked; a guardian reads their ward’s class titles (S2-13)', async () => {
      const { run } = await board();
      const at = (since: number) =>
        run('t', tx => tx.pending.work({ tenantId: TN, classIds: ['cl_tclass1'], learnerId: null, since })).then(ws =>
          [...new Set(ws.map(w => w.assignmentId))].sort(),
        );
      assert.deepEqual(await at(T0 + 3 * DAY_MS), ['as_named001', 'as_whole001'], 'an extension into the window keeps its assignment');
      assert.deepEqual(await at(T0 + 6 * DAY_MS), ['as_whole001'], 'past the window: only work handed in keeps its assignment');
      // the window bounds the rows too (R2-S2-02): of that assignment, only the work that waits for its grade
      assert.deepEqual(
        (await run('t', tx => tx.pending.work({ tenantId: TN, classIds: ['cl_tclass1'], learnerId: null, since: T0 + 6 * DAY_MS }))).map(
          w => [w.assignmentId, w.learnerId, w.status],
        ),
        [['as_whole001', 'l', 'submitted']],
        'past the window: n’s row (nothing handed in) is not read',
      );
      assert.deepEqual(
        (await run('g', tx => tx.pending.wardWork(TN, 'l', T0 + 6 * DAY_MS))).map(w => w.assignmentId),
        ['as_whole001'],
        'the guardian’s view reads the same window',
      );
      await run('t', tx =>
        tx.assign.setVariant({
          tenantId: TN,
          classId: 'cl_tclass1',
          assignmentId: 'as_whole001',
          learnerId: 'n',
          items: null,
          extraDays: 0,
          excused: true,
          setBy: 't',
          setAt: T0 + 4,
        }),
      );
      const all = await run('t', tx => tx.pending.work({ tenantId: TN, classIds: ['cl_tclass1'], learnerId: null }));
      assert.deepEqual(
        all.filter(w => w.excused).map(w => [w.assignmentId, w.learnerId]),
        [['as_whole001', 'n']],
        'n is excused from it',
      );
      const title = (await run('t', tx => tx.classroom.space('cl_tclass1')))?.title;
      assert.deepEqual(await run('g', tx => tx.pending.wardClasses(TN, 'l')), [{ classId: 'cl_tclass1', title }]);
      assert.deepEqual(await run('g', tx => tx.pending.wardClasses(TN, 'n')), [], 'not someone else’s child');
      assert.deepEqual(await run('n', tx => tx.pending.wardClasses(TN, 'l')), [], 'not a classmate');
    });

    test('a reviewer reads the peer reviews they still have to write', async () => {
      const { run } = await board();
      await run('t', tx =>
        tx.peer.assign([
          {
            id: 'pr_pending01',
            tenantId: TN,
            classId: 'cl_tclass1',
            assignmentId: 'as_whole001',
            submissionId: 'sb_whole0l1',
            reviewerId: 'n',
            authors: [],
            anonymous: true,
            status: 'assigned',
            choices: [],
            comment: '',
            assignedBy: 't',
            assignedAt: T0 + 40,
            submittedAt: null,
            version: 1,
          },
        ]),
      );
      assert.deepEqual(
        (await run('n', tx => tx.pending.reviewsToWrite(TN))).map(r => [r.reviewId, r.assignmentId, r.title, r.assignedAt]),
        [['pr_pending01', 'as_whole001', 'Set as_whole001', T0 + 40]],
      );
      assert.deepEqual(await run('l', tx => tx.pending.reviewsToWrite(TN)), [], 'only the reviewer’s');
      await run('n', tx => tx.peer.submit({ id: 'pr_pending01', choices: [], comment: 'good', at: T0 + 50 }));
      assert.deepEqual(await run('n', tx => tx.pending.reviewsToWrite(TN)), [], 'submitted: no longer pending');
    });
  });
}
