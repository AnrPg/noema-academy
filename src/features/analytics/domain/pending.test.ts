import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkFact } from '../../../contracts/pending.ts';
import { classBoards, kindOf, learnerBoard } from './pending.ts';

const DAY = 86_400_000;
const w = (learnerId: string, over: Partial<WorkFact> = {}): WorkFact => ({
  tenantId: 'tn_a',
  classId: 'cl_a',
  assignmentId: 'as_1',
  title: 'Fractions',
  learnerId,
  dueAt: 10 * DAY,
  latePolicy: { kind: 'accept' },
  submissionId: null,
  groupId: null,
  status: 'none',
  version: 0,
  submittedAt: null,
  late: false,
  gradedVersion: null,
  excused: false,
  ...over,
});
const handedIn = (id: string, over: Partial<WorkFact> = {}) => ({
  submissionId: id,
  status: 'submitted' as const,
  version: 1,
  submittedAt: 9 * DAY,
  ...over,
});

test('where work stands: open until due, then late or missing by the late policy; handed in waits for a grade', () => {
  assert.equal(kindOf(w('a'), 10 * DAY), 'open', 'due now is still open');
  assert.equal(kindOf(w('a'), 10 * DAY + 1), 'late');
  assert.equal(kindOf(w('a', { latePolicy: { kind: 'penalty', perDay: 10, max: 50 } }), 20 * DAY), 'late');
  assert.equal(kindOf(w('a', { latePolicy: { kind: 'closed' } }), 10 * DAY + 1), 'missing');
  assert.equal(kindOf(w('a', { status: 'started', submissionId: 'sb_1', version: 1 }), 11 * DAY), 'late', 'started is not handed in');
  assert.equal(kindOf(w('a', handedIn('sb_1')), 20 * DAY), 'to_grade');
  assert.equal(kindOf(w('a', handedIn('sb_1', { gradedVersion: 1 })), 20 * DAY), null, 'graded: no longer pending');
  assert.equal(kindOf(w('a', handedIn('sb_1', { version: 2, gradedVersion: 1 })), 20 * DAY), 'to_grade', 'a new version waits again');
  assert.equal(
    kindOf(w('a', { status: 'started', submissionId: 'sb_1', version: 2, dueAt: null, gradedVersion: 1 }), 99 * DAY),
    'open',
    'asked again with no due time: open',
  );
});

test('a class board counts every kind, lists what to act on, and one group submission is one item', () => {
  const facts = [
    w('a', handedIn('sb_g', { groupId: 'gp_1', submittedAt: 8 * DAY })),
    w('b', handedIn('sb_g', { groupId: 'gp_1', submittedAt: 8 * DAY })),
    w('c', handedIn('sb_c', { submittedAt: 7 * DAY, late: true })),
    w('d'),
    w('e', { latePolicy: { kind: 'closed' }, assignmentId: 'as_2' }),
    w('f', { dueAt: 30 * DAY, assignmentId: 'as_3' }),
    w('a', { classId: 'cl_b' }),
  ];
  const boards = classBoards(facts, 11 * DAY);
  const [a, b] = boards;
  assert.ok(a && b);
  assert.deepEqual(a.counts, { to_grade: 2, open: 1, late: 1, missing: 1, excused: 0 });
  assert.deepEqual(
    a.items.map(i => [i.kind, i.fact.learnerId, i.learners.join(',')]),
    [
      ['to_grade', 'c', 'c'],
      ['to_grade', 'a', 'a,b'],
      ['missing', 'e', 'e'],
      ['late', 'd', 'd'],
    ],
    'to grade (the oldest hand-in first), then missing and late; open only counted',
  );
  assert.deepEqual(b.counts, { to_grade: 0, open: 0, late: 1, missing: 0, excused: 0 });
  assert.equal(classBoards(facts, 11 * DAY, 1)[0]?.items.filter(i => i.kind === 'to_grade').length, 1, 'each list is capped');
});

test('a learner’s board lists their open work too', () => {
  const b = learnerBoard(
    [w('a'), w('a', { assignmentId: 'as_2', dueAt: 5 * DAY }), w('a', { assignmentId: 'as_3', ...handedIn('sb_3', { gradedVersion: 1 }) })],
    6 * DAY,
  );
  assert.deepEqual(b.counts, { to_grade: 0, open: 1, late: 1, missing: 0, excused: 0 });
  assert.deepEqual(
    b.items.map(i => i.kind),
    ['late', 'open'],
  );
});

test('the board forgets: work past its window is no longer missing, excused work is not pending; grading waits (S2-13)', () => {
  const now = 10 * DAY + 61 * DAY;
  assert.equal(kindOf(w('a'), now), null, 'due 61 days ago, never handed in: no longer on the board');
  assert.equal(kindOf(w('a'), 10 * DAY + 59 * DAY), 'late', 'within 60 days: still late (the policy takes it)');
  assert.equal(kindOf(w('a', handedIn('sb_1')), now), 'to_grade', 'work waiting for a grade stays, however old');
  assert.equal(kindOf(w('a', { excused: true }), 11 * DAY), null, 'excused: not late, not missing');
  assert.equal(kindOf(w('a', { excused: true }), 5 * DAY), null, 'nor open');
  assert.equal(kindOf(w('a', { excused: true, ...handedIn('sb_2') }), 11 * DAY), 'to_grade', 'handed in anyway: it is graded');
});

test('excused work is listed as excused and counted apart, never as open, late or missing (R2-S2-09)', () => {
  const now = Date.UTC(2027, 0, 20);
  const base = {
    tenantId: 'tn_1',
    classId: 'cl_1',
    assignmentId: 'as_1',
    title: 'Quiz',
    latePolicy: { kind: 'closed' } as const,
    submissionId: null,
    groupId: null,
    status: 'none' as const,
    version: 0,
    submittedAt: null,
    late: false,
    gradedVersion: null,
  };
  const facts = [
    { ...base, learnerId: 'a', dueAt: now - 86_400_000, excused: true },
    { ...base, learnerId: 'b', dueAt: now - 86_400_000, excused: false },
  ];
  const [board] = classBoards(facts, now);
  assert.deepEqual(board?.counts, { to_grade: 0, open: 0, late: 0, missing: 1, excused: 1 });
  assert.deepEqual(
    board?.items.map(i => [i.learners.join(), i.kind, i.excused]),
    [
      ['b', 'missing', false],
      ['a', 'missing', true],
    ],
  );
  assert.deepEqual(learnerBoard(facts.slice(0, 1), now).counts, { to_grade: 0, open: 0, late: 0, missing: 0, excused: 1 });
});
