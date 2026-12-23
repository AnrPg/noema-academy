import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorProblem, maxPointsOf, rubricProblem, scaled, scoreOf } from './grading.ts';
import type { RubricCriterion } from '../../../contracts/feedback.ts';
import type { SubmissionPart } from '../../../contracts/submissions.ts';

const lv = (id: string, points: number) => ({ id, label: id, points, description: '' });
const rubric: RubricCriterion[] = [
  { id: 'ideas', title: 'Ideas', levels: [lv('weak', 0), lv('ok', 2.5), lv('strong', 5)] },
  { id: 'form', title: 'Form', levels: [lv('weak', 1), lv('good', 3)] },
];

test('a rubric: unique ids, 2 to 10 levels, points in halves, each criterion worth something', () => {
  assert.equal(rubricProblem(rubric), null);
  assert.equal(rubricProblem([...rubric, rubric[0] as RubricCriterion]), 'duplicate_id');
  assert.equal(rubricProblem([{ id: 'a', title: 'A', levels: [lv('x', 1)] }]), 'levels');
  assert.equal(rubricProblem([{ id: 'a', title: 'A', levels: [lv('x', 1), lv('x', 2)] }]), 'duplicate_id');
  assert.equal(rubricProblem([{ id: 'a', title: 'A', levels: [lv('x', 0.3), lv('y', 1)] }]), 'points');
  assert.equal(rubricProblem([{ id: 'a', title: 'A', levels: [lv('x', 0), lv('y', 0)] }]), 'worth_nothing');
  assert.equal(maxPointsOf(rubric), 8);
});

test('the points come from the rubric, the same every time; the penalty takes its percent', () => {
  const choices = [
    { criterion: 'form', level: 'good' },
    { criterion: 'ideas', level: 'ok' },
  ];
  assert.deepEqual(scoreOf(rubric, choices, 0), { points: 5.5, maxPoints: 8, penalty: 0, final: 5.5 });
  assert.deepEqual(scoreOf(rubric, choices, 10), { points: 5.5, maxPoints: 8, penalty: 10, final: 5 });
  assert.deepEqual(scoreOf(rubric, choices, 10), scoreOf(rubric, [...choices].reverse(), 10));
  assert.equal(scoreOf(rubric, [choices[0] as never], 0), 'choices');
  assert.equal(scoreOf(rubric, [choices[0] as never, choices[0] as never], 0), 'choices');
  assert.equal(
    scoreOf(
      rubric,
      [
        { criterion: 'form', level: 'good' },
        { criterion: 'ideas', level: 'great' },
      ],
      0,
    ),
    'choices',
  );
  assert.equal(scaled(5, 8, 20), 12.5);
  assert.equal(scaled(5, 8, null), null);
});

test('a comment sits in the text, on a photo’s region or a recording’s moment', () => {
  const part = (id: string, kind: SubmissionPart['kind'], mime: string) => ({ id, kind, mime }) as SubmissionPart;
  const parts = [part('sp_photo01', 'photo', 'image/png'), part('sp_audio01', 'audio', 'audio/webm')];
  assert.equal(anchorProblem({ kind: 'text', start: 0, end: 4 }, 'four', parts), null);
  assert.equal(anchorProblem({ kind: 'text', start: 2, end: 5 }, 'four', parts), 'anchor');
  const region = { kind: 'region' as const, partId: 'sp_photo01', page: null, x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  assert.equal(anchorProblem(region, '', parts), null);
  assert.equal(anchorProblem({ ...region, w: 0.95 }, '', parts), 'anchor');
  assert.equal(anchorProblem({ ...region, partId: 'sp_audio01' }, '', parts), 'anchor');
  assert.equal(anchorProblem({ kind: 'time', partId: 'sp_audio01', startMs: 1000, endMs: 3000 }, '', parts), null);
  assert.equal(anchorProblem({ kind: 'time', partId: 'sp_photo01', startMs: 0, endMs: null }, '', parts), 'anchor');
  assert.equal(anchorProblem({ kind: 'time', partId: 'sp_nosuch1', startMs: 0, endMs: null }, '', parts), 'anchor');
});
