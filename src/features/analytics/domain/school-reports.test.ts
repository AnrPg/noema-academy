import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binned, mergeBins, suppressed } from './k-anon.ts';
import { learnerReport, treeRows, weeklyMinutes, workloadReport, type ResultsFacts, type Scope } from './school-reports.ts';
import { cleanAnswers, questionsProblem, resultsOf, windowOk } from './evaluation.ts';
import type { Question } from '../../../contracts/school-reports.ts';

const scope: Scope = {
  unitId: null,
  label: 'School',
  units: [
    { id: 'ou_y7', parentId: null, name: 'Year 7' },
    { id: 'ou_y8', parentId: null, name: 'Year 8' },
  ],
  classes: [
    { id: 'cl_7b', unitId: 'ou_y7', title: '7B' },
    { id: 'cl_7a', unitId: 'ou_y7', title: '7A' },
    { id: 'cl_8a', unitId: 'ou_y8', title: '8A' },
  ],
};
const span = { termId: 'cp_t1', from: '2027-01-11', to: '2027-03-31' };
const learners = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${String(i)}`);
const results = (p: string, n: number, score: number): ResultsFacts => ({
  learners: learners(p, n),
  finals: learners(p, n).map(learnerId => ({ learnerId, final: score, passes: score >= 5000 })),
});

test('the tree’s order: the top, each unit with its classes by name — never by a number', () => {
  const rows = treeRows(scope);
  assert.deepEqual(
    rows.map(r => `${r.level}:${r.id ?? ''}`),
    ['school:', 'unit:ou_y7', 'class:cl_7a', 'class:cl_7b', 'unit:ou_y8', 'class:cl_8a'],
  );
  assert.deepEqual(rows[1]?.classIds.sort(), ['cl_7a', 'cl_7b']);
});

test('a class of fewer than five is suppressed, and a sibling with it, so the unit’s total does not give it away', () => {
  const t = learnerReport(
    'results',
    scope,
    span,
    new Map([
      ['cl_7a', results('a', 3, 9000)],
      ['cl_7b', results('b', 8, 6000)],
      ['cl_8a', results('c', 6, 7000)],
    ]),
  );
  const row = (id: string) => t.rows.find(r => r.id === id);
  assert.equal(row('cl_7a')?.cells['mean'], null);
  assert.deepEqual(row('cl_7a')?.suppressed, ['mean', 'passing']);
  assert.equal(row('cl_7b')?.cells['mean'], null, 'the complementary cell');
  assert.equal(row('ou_y7')?.cells['mean'], Math.round((3 * 9000 + 8 * 6000) / 11), 'the unit pools both');
  assert.equal(row('cl_8a')?.cells['mean'], 7000);
  assert.equal(row('cl_8a')?.cells['passing'], 10_000);
  assert.equal(row('cl_7a')?.distribution, undefined, 'no distribution of a suppressed row');
  for (const r of t.rows) for (const b of r.distribution ?? []) assert.ok(b.count === 0 || b.count >= 5, 'no small bin');
  assert.equal(t.minGroup, 5);
});

test('small bins merge with their neighbours until none holds 1–4', () => {
  const m = mergeBins(binned([100, 2500, 2600, 2700, 5000, 5100, 5200, 5300, 5400, 9000]));
  assert.ok(
    m.every(b => b.count === 0 || b.count >= 5),
    JSON.stringify(m),
  );
  assert.equal(
    m.reduce((s, b) => s + b.count, 0),
    10,
  );
  assert.deepEqual(
    suppressed([
      { key: 'p', parentKey: null, learners: 20 },
      { key: 'a', parentKey: 'p', learners: 2 },
      { key: 'b', parentKey: 'p', learners: 18 },
    ]),
    new Set(['a', 'b']),
  );
});

test('the workload: a fact sheet by person, no learners’ results, never ordered by a number', () => {
  const staff = [
    { personId: 'u_b', classes: 1, taught: 900, scheduled: 100, marking: 3, officeWeekly: 60, bookings: 2 },
    { personId: 'u_a', classes: 3, taught: 100, scheduled: 900, marking: 0, officeWeekly: 0, bookings: 0 },
  ];
  const t = workloadReport({ unitId: null, label: 'School' }, span, staff);
  assert.deepEqual(
    t.rows.map(r => r.id),
    [null, 'u_a', 'u_b'],
  );
  assert.equal(t.rows[0]?.cells['taught'], 1000);
  assert.ok(!t.columns.some(c => /mean|pass|grade|result|rank/i.test(c.key)));
  assert.equal(
    weeklyMinutes([
      { start: '14:00', end: '15:30' },
      { start: '09:00', end: '09:45' },
    ]),
    135,
  );
});

const qs: Question[] = [
  { id: 'q1', kind: 'likert', prompt: 'Clear', options: [], multiple: false, required: true },
  { id: 'q2', kind: 'choice', prompt: 'Pace', options: ['slow', 'right', 'fast'], multiple: false, required: false },
  { id: 'q3', kind: 'choice', prompt: 'Liked', options: ['labs', 'talks'], multiple: true, required: false },
  { id: 'q4', kind: 'text', prompt: 'More?', options: [], multiple: false, required: false },
];

test('questionnaires and answers are checked; free text goes apart', () => {
  assert.equal(questionsProblem(qs), null);
  assert.equal(questionsProblem([{ ...qs[1], options: ['one'] } as Question]), 'options');
  assert.equal(questionsProblem([qs[0] as Question, qs[0] as Question]), 'id');
  assert.equal(cleanAnswers(qs, { q2: 1 }), 'answers', 'a required question');
  assert.equal(cleanAnswers(qs, { q1: 6 }), 'answers');
  assert.equal(cleanAnswers(qs, { q1: 3, q9: 1 }), 'answers', 'an unknown question');
  assert.equal(cleanAnswers(qs, { q1: 3, q2: [0, 1] }), 'answers', 'one option only');
  const a = cleanAnswers(qs, { q1: 3, q3: [1, 0], q4: '  more labs ' });
  assert.notEqual(a, 'answers');
  if (a === 'answers') return;
  assert.deepEqual(a.values, { q1: 3, q3: [0, 1] });
  assert.deepEqual(a.texts, [{ questionId: 'q4', body: 'more labs' }]);
  assert.ok(windowOk(0, 86_400_000, 10));
  assert.ok(!windowOk(0, 61 * 86_400_000, 10));
});

test('results per question: numbers only over five answers or more', () => {
  const answers = [1, 2, 4, 5, 5].map(p => ({ values: { q1: p, q2: 1 } }));
  const r = resultsOf(qs, answers, [{ questionId: 'q4', body: 'ok' }]);
  assert.deepEqual(r[0]?.counts, [1, 1, 0, 1, 2]);
  assert.equal(r[0].mean, 340);
  assert.deepEqual(r[1]?.counts, [0, 5, 0]);
  assert.equal(r[2]?.suppressed, true, 'nobody answered q3');
  assert.deepEqual(r[3]?.texts, ['ok']);
  assert.equal(resultsOf(qs, answers.slice(0, 4), [])[0]?.suppressed, true);
});
