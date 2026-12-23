import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_CELL, classTiles, learnerTiles, tenantTiles, type LearnerFigures } from './dashboard.ts';

const lf = (learnerId: string, final: number | null, outcomes: [string, boolean][] = []): LearnerFigures => ({
  learnerId,
  final,
  passes: final === null ? null : final >= 5000,
  entries: final === null ? 0 : 2,
  outcomes: outcomes.map(([outcome, mastered]) => ({ outcome, mastered })),
});
const ref = { tenantId: 'tn_a', classId: 'cl_a' };
const tile = (ts: ReturnType<typeof classTiles>, key: string) => {
  const t = ts.find(x => x.key === key);
  assert.ok(t, key);
  return t;
};

test('every tile says where its number comes from', () => {
  const ts = classTiles(ref, [lf('a', 8000), lf('b', 6000)], { toGrade: 2, open: 1, late: 1, missing: 0 });
  for (const t of ts) {
    assert.ok(t.source.op.length > 0, t.key);
    assert.equal(t.source.input['tenantId'], 'tn_a');
    assert.ok(t.source.records >= 0);
  }
  assert.equal(tile(ts, 'late').source.op, 'report.get_pending_work');
  assert.equal(tile(ts, 'mean_final').source.formula, 'mean');
});

test(`a number about fewer than ${String(MIN_CELL)} learners is not shown`, () => {
  const four = ['a', 'b', 'c', 'd'].map((x, i) => lf(x, 5000 + i * 1000));
  const t4 = tile(classTiles(ref, four, null), 'mean_final');
  assert.equal(t4.value, null);
  assert.equal(t4.missing, 'small_cell');
  assert.equal(t4.source.records, 4);
  const five = [...four, lf('e', 9000)];
  const t5 = classTiles(ref, five, null);
  assert.equal(tile(t5, 'mean_final').value, 7000);
  assert.equal(tile(t5, 'passing').value, 10_000);
  assert.equal(tile(t5, 'learners').value, 5, 'counts are shown');
});

test('ungraded learners count as learners, not in the mean; outcomes per learner who has them', () => {
  const ls = [
    lf('a', 4000, [['fr', false]]),
    lf('b', 6000, [['fr', true]]),
    lf('c', 8000, [['fr', true]]),
    lf('d', 9000, [['fr', true]]),
    lf('e', 7000, [
      ['fr', false],
      ['ra', true],
    ]),
    lf('f', null),
  ];
  const ts = classTiles(ref, ls, null);
  assert.equal(tile(ts, 'learners').value, 6);
  assert.equal(tile(ts, 'graded').value, 5);
  assert.equal(tile(ts, 'mean_final').value, 6800);
  assert.equal(tile(ts, 'passing').value, 8000);
  assert.equal(tile(ts, 'outcome:fr').value, 6000);
  assert.equal(tile(ts, 'outcome:ra').missing, 'small_cell');
});

test('a learner: their final grade with its entries, outcomes mastered of all, their work', () => {
  const ts = learnerTiles(
    { ...ref, learnerId: 'a' },
    lf('a', 8000, [
      ['fr', true],
      ['ra', false],
    ]),
    { toGrade: 0, open: 2, late: 1, missing: 0 },
  );
  assert.deepEqual(
    ts.map(t => [t.key, t.value]),
    [
      ['final', 8000],
      ['outcomes_mastered', 1],
      ['to_grade', 0],
      ['open', 2],
      ['late', 1],
      ['missing', 0],
    ],
  );
  assert.equal(ts[1]?.of, 2);
  assert.equal(ts[0]?.source.input['learnerId'], 'a');
  assert.equal(learnerTiles({ ...ref, learnerId: 'x' }, lf('x', null), null)[0]?.missing, 'no_data');
});

test('the tenant: classes, distinct learners, the mean over all graded learners, work in all', () => {
  const c1 = { classId: 'cl_1', learners: ['a', 'b', 'c'].map(x => lf(x, 6000)), pending: { toGrade: 1, open: 0, late: 2, missing: 1 } };
  const c2 = { classId: 'cl_2', learners: ['a', 'd', 'e'].map(x => lf(x, 9000)), pending: { toGrade: 3, open: 1, late: 0, missing: 0 } };
  const ts = tenantTiles('tn_a', [c1, c2]);
  assert.equal(tile(ts, 'classes').value, 2);
  assert.equal(tile(ts, 'learners').value, 5);
  assert.equal(tile(ts, 'mean_final').value, 7500);
  assert.equal(tile(ts, 'to_grade').value, 4);
  assert.equal(tile(ts, 'late').value, 2);
  assert.equal(tile(tenantTiles('tn_a', [c1]), 'mean_final').missing, 'small_cell');
});
