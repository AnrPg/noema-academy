import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PortfolioPiece } from '../../../contracts/grades.ts';
import { byGoal, safeUrl, timeline } from './portfolio.ts';

const piece = (id: string, o: Partial<PortfolioPiece> = {}): PortfolioPiece => ({
  id,
  tenantId: 't',
  learnerId: 'l',
  kind: 'work',
  classId: 'c1',
  refId: null,
  title: id,
  note: '',
  url: null,
  outcomes: [],
  takenAt: 1000,
  visibility: 'self',
  starred: false,
  createdAt: 1000,
  updatedAt: 1000,
  revision: 1,
  ...o,
});

const ps = [
  piece('a', { takenAt: 100, outcomes: ['o2'] }),
  piece('b', { takenAt: 300, kind: 'project', classId: null, outcomes: ['o1', 'o2'], starred: true }),
  piece('c', { takenAt: 200, kind: 'exam', classId: 'c2' }),
];
test('portfolio: orders the timeline newest first and narrows it', () => {
  assert.deepEqual(
    timeline(ps).map(p => p.id),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(
    timeline(ps, { kind: 'exam' }).map(p => p.id),
    ['c'],
  );
  assert.deepEqual(
    timeline(ps, { classId: 'c1' }).map(p => p.id),
    ['a'],
  );
  assert.deepEqual(
    timeline(ps, { outcome: 'o2' }).map(p => p.id),
    ['b', 'a'],
  );
  assert.deepEqual(
    timeline(ps, { from: 150, to: 300 }).map(p => p.id),
    ['c'],
  );
  assert.deepEqual(
    timeline(ps, { starred: true }).map(p => p.id),
    ['b'],
  );
});
test('portfolio: groups by goal, a piece under each of its goals, the untagged last', () => {
  const g = byGoal(timeline(ps), o => (o === 'o1' ? 7000 : null));
  assert.deepEqual(
    g.map(x => [x.outcome, x.pieces.map(p => p.id), x.progress]),
    [
      ['o1', ['b'], 7000],
      ['o2', ['b', 'a'], null],
      [null, ['c'], null],
    ],
  );
});
test('portfolio: takes https links only', () => {
  assert.equal(safeUrl('https://example.org/x'), 'https://example.org/x');
  assert.equal(safeUrl('http://example.org/x'), null);
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://u:p@example.org/'), null);
  assert.equal(safeUrl('not a url'), null);
});
