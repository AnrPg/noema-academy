import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjust as adjustOr, adjustByIrt, paramsProblem, statsOf, type Adjusted, type RawMark } from './normalise.ts';
import type { IrtResult } from './irt.ts';

const marks = (xs: readonly number[]): RawMark[] =>
  xs.map((raw, i) => ({ entryId: `ge_${String(i)}`, learnerId: `l${String(i)}`, classId: 'cl_a', raw }));
const group = marks([4000, 5000, 6000, 7000, 8000]);
/** the adjusted marks, failing the test on a refusal */
const adjust = (...a: Parameters<typeof adjustOr>): readonly Adjusted[] => {
  const r = adjustOr(...a);
  if (typeof r === 'string') assert.fail(`refused: ${r}`);
  return r;
};

test('normalise: z and T scores against the group’s mean and population sd; the raw marks stay', () => {
  const s = statsOf(group.map(m => m.raw));
  assert.equal(s.mean, 6000);
  assert.equal(Math.round(s.sd), 1414);
  const z = adjust('z', {}, group);
  assert.deepEqual(
    z.map(m => m.value),
    [-1.4142, -0.7071, 0, 0.7071, 1.4142],
  );
  assert.deepEqual(
    z.map(m => m.adjusted),
    [3586, 4293, 5000, 5707, 6414],
  );
  const t = adjust('t', { mean: 6000, spread: 1500 }, group);
  assert.deepEqual(
    t.map(m => m.value),
    [35.8579, 42.9289, 50, 57.0711, 64.1421],
  );
  assert.equal(t[2]?.adjusted, 6000);
  assert.deepEqual(
    t.map(m => m.raw),
    group.map(m => m.raw),
    'the raw marks are carried, unchanged',
  );
});

test('normalise: the mid-rank percentile, ties shared', () => {
  const p = adjust('percentile', {}, marks([5000, 5000, 6000, 7000, 9000]));
  assert.deepEqual(
    p.map(m => m.value),
    [20, 20, 50, 70, 90],
  );
  assert.deepEqual(
    p.map(m => m.adjusted),
    [2000, 2000, 5000, 7000, 9000],
  );
});

test('normalise: curves add (capped), scale to a top, or take the root; never lower a grade', () => {
  const add = adjust('curve', { curve: 'add', points: 2500 }, group);
  assert.deepEqual(
    add.map(m => m.adjusted),
    [6500, 7500, 8500, 9500, 10000],
  );
  const top = adjust('curve', { curve: 'top', top: 10000 }, group);
  assert.deepEqual(
    top.map(m => m.adjusted),
    [5000, 6250, 7500, 8750, 10000],
  );
  const root = adjust('curve', { curve: 'root' }, group);
  assert.deepEqual(
    root.map(m => m.adjusted),
    [6325, 7071, 7746, 8367, 8944],
  );
  assert.ok(root.every((m, i) => m.adjusted >= (group[i]?.raw ?? 0)));
  assert.equal(adjustOr('curve', { curve: 'top', top: 7000 }, group), 'curve_lowers');
});

test('normalise: groups under five are never compared; no spread, no z', () => {
  assert.equal(adjustOr('z', {}, group.slice(0, 4)), 'group_too_small');
  assert.equal(adjustOr('percentile', {}, group.slice(0, 4)), 'group_too_small');
  assert.equal(adjustOr('z', {}, marks([5000, 5000, 5000, 5000, 5000])), 'no_spread');
});

test('normalise: each method takes its own settings', () => {
  assert.equal(paramsProblem('z', {}), null);
  assert.equal(paramsProblem('z', { curve: 'add' }), 'params');
  assert.equal(paramsProblem('curve', { curve: 'add' }), 'params', 'add needs points');
  assert.equal(paramsProblem('curve', { curve: 'add', points: 500 }), null);
  assert.equal(paramsProblem('curve', { curve: 'top', points: 5 }), 'params');
  assert.equal(paramsProblem('curve', {}), 'params');
  assert.equal(paramsProblem('irt', { model: 'rasch' }), 'params', 'IRT needs the exam');
  assert.equal(paramsProblem('irt', { model: '2pl', examId: 'ex_abcdef' }), null);
  assert.equal(paramsProblem('percentile', { mean: 1 }), 'params');
});

test('normalise: IRT adjusts by the expected fraction; learners it did not measure are skipped', () => {
  const res: IrtResult = {
    model: 'rasch',
    converged: true,
    iterations: 10,
    logLikelihood: -1,
    items: [],
    excludedItems: [],
    persons: new Map([
      ['l0', { theta: -1.23456, se: 0.5, expected: 0.25, extreme: false }],
      ['l1', { theta: 0.5, se: 0.5, expected: 0.6, extreme: false }],
    ]),
  };
  const r = adjustByIrt(res, group.slice(0, 3));
  assert.deepEqual(
    r.adjusted.map(m => [m.learnerId, m.adjusted, m.value]),
    [
      ['l0', 2500, -1.2346],
      ['l1', 6000, 0.5],
    ],
  );
  assert.deepEqual(r.skipped, ['l2']);
});
