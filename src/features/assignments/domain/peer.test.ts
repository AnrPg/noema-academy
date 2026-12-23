import { test } from 'node:test';
import assert from 'node:assert/strict';
import { peerPlan } from './peer.ts';

test('peer review: n reviewers a work, never its own authors, every author group reviewing n works', () => {
  const works = [
    { submissionId: 's1', authors: ['a'] },
    { submissionId: 's2', authors: ['b', 'c'] },
    { submissionId: 's3', authors: ['d'] },
    { submissionId: 's4', authors: ['e'] },
  ];
  const plan = peerPlan(works, 2, 'seed');
  assert.ok(Array.isArray(plan));
  for (const w of works) {
    const by: string[] = plan.filter(p => p.submissionId === w.submissionId).map(p => p.reviewerId);
    assert.equal(by.length, 2);
    assert.equal(new Set(by).size, 2);
    assert.ok(
      by.every((r: string) => !w.authors.includes(r)),
      'never their own',
    );
  }
  assert.equal(plan.filter(p => p.reviewerId === 'b' || p.reviewerId === 'c').length, 2, 'a group reviews n works, taking turns');
  assert.deepEqual(peerPlan(works, 2, 'seed'), plan, 'the same seed, the same plan');
  assert.equal(peerPlan(works, 4, 'x'), 'too_few');
});
