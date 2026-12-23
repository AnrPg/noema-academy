import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GradeEntry } from '../../../contracts/gradebook.ts';
import { categoriesProblem, finalGrade, outcomeProgress, standing } from './book.ts';

const e = (id: string, category: string, score: number, over: Partial<GradeEntry> = {}): GradeEntry => ({
  id,
  tenantId: 'tn_a',
  classId: 'cl_a',
  learnerId: 'l',
  category,
  score,
  raw: '',
  outcomes: [],
  assignmentId: null,
  takenAt: 1,
  replaces: null,
  reason: '',
  recordedBy: 't',
  recordedAt: 1,
  ...over,
});
const cats = [
  { key: 'homework', name: 'Homework', weight: 30 },
  { key: 'tests', name: 'Tests', weight: 70 },
];

test('the entries that count leave out the ones corrected', () => {
  const xs = [e('a', 'tests', 5000), e('b', 'tests', 9000, { replaces: 'a', takenAt: 2 }), e('c', 'tests', 7000, { takenAt: 0 })];
  assert.deepEqual(
    standing(xs).map(x => x.id),
    ['c', 'b'],
  );
});

test('the final grade is the weighted mean of the categories’ means', () => {
  const g = finalGrade(cats, [e('a', 'homework', 6000), e('b', 'homework', 8000), e('c', 'tests', 9000)]);
  assert.deepEqual(
    g.categories.map(c => [c.key, c.entries, c.mean]),
    [
      ['homework', 2, 7000],
      ['tests', 1, 9000],
    ],
  );
  assert.equal(g.final, 8400);
});

test('a category with no entry yet: the others’ weights are rescaled; none at all: no final grade', () => {
  const g = finalGrade(cats, [e('c', 'tests', 9000)]);
  assert.equal(g.categories[0]?.mean, null);
  assert.equal(g.final, 9000);
  assert.equal(finalGrade(cats, []).final, null);
  assert.equal(
    finalGrade([{ key: 'x', name: 'X', weight: 0 }, ...cats], [e('a', 'x', 0), e('c', 'tests', 9000)]).final,
    9000,
    'weight 0 does not count',
  );
});

test('a correction changes the final grade', () => {
  const xs = [e('a', 'tests', 5000), e('b', 'tests', 9000, { replaces: 'a', reason: 'typo' })];
  assert.equal(finalGrade(cats, xs).final, 9000);
});

test('outcomes: the mean of the entries tagged with each, mastered at the threshold', () => {
  const xs = [
    e('a', 'tests', 9000, { outcomes: ['fractions', 'ratios'] }),
    e('b', 'homework', 8000, { outcomes: ['fractions'] }),
    e('c', 'tests', 7000, { outcomes: ['ratios'] }),
  ];
  assert.deepEqual(outcomeProgress(xs, 8500), [
    { outcome: 'fractions', entries: 2, mean: 8500, mastered: true },
    { outcome: 'ratios', entries: 2, mean: 8000, mastered: false },
  ]);
  assert.deepEqual(outcomeProgress(xs, 7500)[1]?.mastered, true);
});

test('categories: each key once, some weight', () => {
  assert.equal(categoriesProblem(cats), null);
  assert.equal(categoriesProblem([...cats, { key: 'homework', name: 'Again', weight: 1 }]), 'category_keys');
  assert.equal(categoriesProblem([{ key: 'x', name: 'X', weight: 0 }]), 'weights');
});
