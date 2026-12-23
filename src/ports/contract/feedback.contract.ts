/// <reference types="node" />
/**
 * The FeedbackStore contract (plan A1-ASG, part 3): every adapter passes it, with the same answers as
 * cloud/sql/institutions/015_feedback.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Grade, InlineComment, Rubric } from '../../contracts/feedback.ts';
import type { Submission } from '../../contracts/submissions.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { assignmentSchool, sampleAssignment, T0, TN } from './assignments.contract.ts';

const lv = (id: string, points: number) => ({ id, label: id, points, description: '' });
const rubric = (by: string): Rubric => ({
  tenantId: TN,
  classId: 'cl_tclass1',
  assignmentId: 'as_feed0001',
  criteria: [{ id: 'ideas', title: 'Ideas', levels: [lv('weak', 0), lv('strong', 4)] }],
  setBy: by,
  setAt: T0 + 2,
});
const submission = (status: Submission['status']): Submission => ({
  id: 'sb_feed0001',
  tenantId: TN,
  classId: 'cl_tclass1',
  assignmentId: 'as_feed0001',
  learnerId: 'l',
  status,
  startedAt: T0 + 3,
  clientKey: status === 'submitted' ? 'key-feed0001' : null,
  text: 'my answer',
  results: [],
  receivedAt: status === 'submitted' ? T0 + 4 : null,
  deviceAt: null,
  submittedAt: status === 'submitted' ? T0 + 4 : null,
  timeSource: status === 'submitted' ? 'server' : null,
  offline: false,
  late: false,
  penalty: 0,
  version: 1,
  dueAt: null,
  groupId: null,
  members: null,
});
const grade = (id: string, by: string, at: number, level = 'strong'): Grade => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  assignmentId: 'as_feed0001',
  submissionId: 'sb_feed0001',
  learnerId: 'l',
  choices: [{ criterion: 'ideas', level, comment: '' }],
  comment: '',
  points: level === 'strong' ? 4 : 0,
  maxPoints: 4,
  penalty: 0,
  final: level === 'strong' ? 4 : 0,
  gradedBy: by,
  gradedAt: at,
  version: 1,
});
const remark = (id: string, by: string): InlineComment => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  submissionId: 'sb_feed0001',
  learnerId: 'l',
  anchor: { kind: 'text', start: 0, end: 2 },
  body: 'Say more.',
  by,
  at: T0 + 6,
  version: 1,
});

export function feedbackContract(name: string, make: TenancyFactory): void {
  describe(`FeedbackStore contract: ${name}`, () => {
    async function handedIn(hand = true) {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.assign.create(sampleAssignment('as_feed0001', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.publish('as_feed0001', T0 + 1));
      await run('l', tx => tx.submit.start(submission('started')));
      if (hand) await run('l', tx => tx.submit.handIn(submission('submitted')));
      return run;
    }

    test('the class’s teachers set the rubric in their own name; its class reads it; it is fixed once used', async () => {
      const run = await handedIn();
      await assert.rejects(
        run('l', tx => tx.feedback.setRubric(rubric('l'))),
        'not a learner',
      );
      await assert.rejects(
        run('u', tx => tx.feedback.setRubric(rubric('u'))),
        'not another class’s teacher',
      );
      await assert.rejects(
        run('t', tx => tx.feedback.setRubric(rubric('o'))),
        'not in another’s name',
      );
      await run('t', tx => tx.feedback.setRubric(rubric('t')));
      await run('o', tx => tx.feedback.setRubric({ ...rubric('o'), setAt: T0 + 3 }));
      assert.equal((await run('l', tx => tx.feedback.rubric('as_feed0001')))?.setBy, 'o', 'a learner of the class reads it');
      assert.equal(await run('m', tx => tx.feedback.rubric('as_feed0001')), null, 'another class’s learner does not');
      await run('t', tx => tx.feedback.grade(grade('gr_feed0001', 't', T0 + 5)));
      await assert.rejects(
        run('t', tx => tx.feedback.setRubric({ ...rubric('t'), setAt: T0 + 9 })),
        'fixed once used',
      );
    });

    test('grades and comments: only handed-in work, by its teachers in their own name; the learner reads their own', async () => {
      const open = await handedIn(false);
      await assert.rejects(
        open('t', tx => tx.feedback.grade(grade('gr_feed0000', 't', T0 + 5))),
        'not before the hand-in',
      );
      await open('t', tx => tx.feedback.comment(remark('cm_feed0000', 't')));
      const run = await handedIn();
      await assert.rejects(
        run('l', tx => tx.feedback.grade(grade('gr_feed0002', 'l', T0 + 5))),
        'not the learner',
      );
      await assert.rejects(
        run('u', tx => tx.feedback.grade(grade('gr_feed0002', 'u', T0 + 5))),
        'not another class’s teacher',
      );
      await assert.rejects(
        run('t', tx => tx.feedback.grade(grade('gr_feed0002', 'o', T0 + 5))),
        'not in another’s name',
      );
      await assert.rejects(
        run('t', tx => tx.feedback.grade({ ...grade('gr_feed0002', 't', T0 + 5), learnerId: 'm' })),
        'names its work truly',
      );
      await run('t', tx => tx.feedback.grade(grade('gr_feed0002', 't', T0 + 5, 'weak')));
      await run('o', tx => tx.feedback.grade(grade('gr_feed0003', 'o', T0 + 7)));
      const gs = await run('l', tx => tx.feedback.grades('sb_feed0001'));
      assert.deepEqual(
        gs.map(g => g.id),
        ['gr_feed0003', 'gr_feed0002'],
        'the newest first',
      );
      assert.equal(gs[0]?.final, 4);
      assert.deepEqual(gs[0].choices, [{ criterion: 'ideas', level: 'strong', comment: '' }]);
      assert.deepEqual(
        (await run('t', tx => tx.feedback.latestGrades('as_feed0001'))).map(g => g.id),
        ['gr_feed0003'],
      );
      assert.deepEqual(await run('m', tx => tx.feedback.grades('sb_feed0001')), [], 'another learner reads none');
      await assert.rejects(
        run('l', tx => tx.feedback.comment(remark('cm_feed0001', 'l'))),
        'a learner comments not',
      );
      await run('t', tx => tx.feedback.comment(remark('cm_feed0001', 't')));
      const cs = await run('l', tx => tx.feedback.comments('sb_feed0001'));
      assert.equal(cs.length, 1);
      assert.deepEqual(cs[0]?.anchor, { kind: 'text', start: 0, end: 2 });
      assert.equal(cs[0].by, 't');
      assert.deepEqual(await run('u', tx => tx.feedback.comments('sb_feed0001')), []);
    });
  });
}
