/// <reference types="node" />
/**
 * The SubmissionStore contract (plan A1-ASG, part 2): every adapter passes it, with the same answers as
 * cloud/sql/institutions/014_submissions.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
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
  });
}
