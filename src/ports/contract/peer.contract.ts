/// <reference types="node" />
/**
 * The PeerStore contract (plan A1-ASG, part 6): every adapter passes it, with the same answers as
 * cloud/sql/institutions/017_peer.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PeerReview } from '../../contracts/peer.ts';
import type { Submission } from '../../contracts/submissions.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { assignmentSchool, sampleAssignment, T0, TN } from './assignments.contract.ts';

const work = (id: string, learnerId: string): Submission => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  assignmentId: 'as_peer0001',
  learnerId,
  status: 'started',
  startedAt: T0 + 3,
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
const review = (id: string, submissionId: string, reviewerId: string, by = 't'): PeerReview => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  assignmentId: 'as_peer0001',
  submissionId,
  reviewerId,
  authors: [],
  anonymous: true,
  status: 'assigned',
  choices: [],
  comment: '',
  assignedBy: by,
  assignedAt: T0 + 6,
  submittedAt: null,
  version: 1,
});

export function peerContract(name: string, make: TenancyFactory): void {
  describe(`PeerStore contract: ${name}`, () => {
    test('reviews of handed-in work, never by its authors; the reviewer reads the work and submits once; the authors read it then', async () => {
      const run = await assignmentSchool(make);
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 'n', roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      await run('n', tx => tx.enrolment.accept('ABCDEFGH', 'en_n1', T0 + 1));
      await run('t', tx => tx.assign.create(sampleAssignment('as_peer0001', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.publish('as_peer0001', T0 + 2));
      for (const [id, p] of [
        ['sb_peerl001', 'l'],
        ['sb_peern001', 'n'],
      ] as const) {
        const s = work(id, p);
        await run(p, tx => tx.submit.start(s));
        await run(p, tx =>
          tx.submit.handIn({
            ...s,
            status: 'submitted',
            clientKey: `key-${p}-peer001`,
            text: `by ${p}`,
            receivedAt: T0 + 4,
            submittedAt: T0 + 4,
            timeSource: 'server',
          }),
        );
      }
      await assert.rejects(
        run('l', tx => tx.peer.assign([review('pr_bylearner', 'sb_peern001', 'l', 'l')])),
        'a learner assigns none',
      );
      await assert.rejects(
        run('t', tx => tx.peer.assign([review('pr_ownwork01', 'sb_peerl001', 'l')])),
        'not by its own author',
      );
      await run('t', tx => tx.peer.assign([review('pr_lonn0001', 'sb_peern001', 'l'), review('pr_nonl0001', 'sb_peerl001', 'n')]));
      const got = await run('t', tx => tx.peer.reviews('as_peer0001'));
      assert.deepEqual(
        got.map(r => [r.id, r.authors]),
        [
          ['pr_nonl0001', ['l']],
          ['pr_lonn0001', ['n']],
        ],
        'the authors copied from the work',
      );
      const w = await run('l', tx => tx.peer.work('pr_lonn0001'));
      assert.equal(w?.submission.text, 'by n', 'the reviewer reads the work');
      assert.equal(w.submission.learnerId, '', 'not who wrote it');
      assert.equal(await run('n', tx => tx.peer.work('pr_lonn0001')), null, 'nobody else reads it that way');
      assert.deepEqual(
        (await run('n', tx => tx.peer.reviews('as_peer0001'))).map(r => r.id),
        ['pr_nonl0001'],
        'before it is submitted, the author does not read it (only their own to write)',
      );
      const say = { id: 'pr_lonn0001', choices: [], comment: 'Nice.', at: T0 + 9 };
      assert.equal(await run('n', tx => tx.peer.submit(say)), false, 'only the reviewer submits it');
      assert.equal(await run('l', tx => tx.peer.submit(say)), true);
      assert.equal(await run('l', tx => tx.peer.submit({ ...say, comment: 'again' })), false, 'once');
      assert.deepEqual(
        (await run('n', tx => tx.peer.reviews('as_peer0001'))).map(r => r.id),
        ['pr_nonl0001'],
        'the author reads no review row of their work (S2-22)',
      );
      const seen = (await run('n', tx => tx.peer.feedbackOn('as_peer0001'))).find(r => r.id === 'pr_lonn0001');
      assert.deepEqual(
        [seen?.status, seen?.comment, seen?.submittedAt, seen?.reviewerId, seen?.assignedBy, seen?.authors],
        ['submitted', 'Nice.', T0 + 9, '', '', []],
        'the author reads it once submitted, through feedbackOn, which names nobody on an anonymous review',
      );
      assert.deepEqual(await run('l', tx => tx.peer.feedbackOn('as_peer0001')), [], 'l’s work has no submitted review yet');
      assert.deepEqual(await run('m', tx => tx.peer.reviews('as_peer0001')), [], 'nobody else');
      assert.deepEqual(await run('m', tx => tx.peer.feedbackOn('as_peer0001')), []);
      assert.equal(got[0]?.version, 1, 'the version reviewed is kept');
    });

    test('after the work is asked for again, the reviewer still reads the version they were given (S2-11)', async () => {
      const run = await assignmentSchool(make);
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 'n', roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      await run('n', tx => tx.enrolment.accept('ABCDEFGH', 'en_n1', T0 + 1));
      await run('t', tx => tx.assign.create(sampleAssignment('as_peer0001', 'cl_tclass1', 't')));
      await run('t', tx => tx.assign.publish('as_peer0001', T0 + 2));
      const s = work('sb_peern001', 'n');
      await run('n', tx => tx.submit.start(s));
      const handed = {
        ...s,
        status: 'submitted' as const,
        clientKey: 'key-n-peer001',
        text: 'by n',
        receivedAt: T0 + 4,
        submittedAt: T0 + 4,
        timeSource: 'server' as const,
      };
      await run('n', tx => tx.submit.handIn(handed));
      await run('t', tx => tx.peer.assign([review('pr_lonn0001', 'sb_peern001', 'l')]));
      assert.equal(
        await run('t', tx => tx.submit.reopen({ submission: handed, by: 't', reason: 'again', nextDueAt: null, at: T0 + 5 })),
        2,
      );
      const w = await run('l', tx => tx.peer.work('pr_lonn0001'));
      assert.deepEqual(
        [w?.submission.text, w?.submission.version, w?.submission.status],
        ['by n', 1, 'submitted'],
        'version 1, as handed in',
      );
    });
  });
}
