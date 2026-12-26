/// <reference types="node" />
/**
 * Marking's domain (plan S1-MARK, docs/adr/089): anonymous codes, points and rubrics, a response's state through first
 * and second marks, moderation and appeal, the key's marks, who marks what, the sample marked twice, and item analysis
 * with its minimum group. Pure: no store, no clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_GROUP, type Round, type Score } from '../../../contracts/marking.ts';
import { analyse, correlation, flagsOf, tail, type TakenScript } from './analysis.ts';
import {
  autoMark,
  cleanAnswer,
  dealPapers,
  effective,
  markersFor,
  newCode,
  roundFor,
  rubricPoints,
  secondSample,
  stateOf,
  validPoints,
} from './marks.ts';

const bytes = (seed: number) => {
  let x = seed;
  return (n: number) => Uint8Array.from({ length: n }, () => (x = (x * 1103515245 + 12345) % 2 ** 31) % 256);
};
let k = 0;
const score = (round: Round, points: number, markedBy: string, extra: Partial<Score> = {}): Score => ({
  id: `xk_score${String(++k).padStart(4, '0')}`,
  tenantId: 'tn_abcdef',
  examId: 'ex_abcdef',
  classId: null,
  unitId: null,
  code: 'ABCD-EFGH',
  position: 1,
  round,
  points,
  levels: null,
  note: '',
  replaces: null,
  reason: '',
  markers: [],
  markedBy,
  markedAt: k,
  ...extra,
});

test('codes: XXXX-XXXX of the unambiguous alphabet, never one taken', () => {
  const taken = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const c = newCode(bytes(i + 1), taken);
    assert.match(c, /^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$/);
    assert.ok(!taken.has(c));
    taken.add(c);
  }
  const first = newCode(bytes(7), new Set());
  assert.notEqual(newCode(bytes(7), new Set([first])), first, 'a code taken is drawn again');
});

test('points in halves within the item; a rubric gives the sum of its levels', () => {
  assert.ok(validPoints(1.5, 2) && validPoints(0, 2) && validPoints(2, 2));
  assert.ok(!validPoints(1.25, 2) && !validPoints(-1, 2) && !validPoints(3, 2) && !validPoints(Number.NaN, 2));
  const criteria = [
    {
      id: 'a',
      title: 'A',
      levels: [
        { id: 'no', label: 'No', points: 0, description: '' },
        { id: 'yes', label: 'Yes', points: 2, description: '' },
      ],
    },
    {
      id: 'b',
      title: 'B',
      levels: [
        { id: 'no', label: 'No', points: 0, description: '' },
        { id: 'yes', label: 'Yes', points: 3, description: '' },
      ],
    },
  ];
  assert.equal(rubricPoints(criteria, { a: 'yes', b: 'yes' }), 5);
  assert.equal(rubricPoints(criteria, { a: 'yes' }), null, 'every criterion');
  assert.equal(rubricPoints(criteria, { a: 'yes', b: 'great' }), null, 'a level it has');
  assert.equal(rubricPoints(criteria, { a: 'yes', b: 'no', c: 'yes' }), null, 'no other criterion');
});

test('a response’s state: first, the sample’s second, a disagreement, moderation and appeal settle it', () => {
  const sample = { second: true };
  assert.equal(stateOf(sample, [], 1).state, 'unmarked');
  const f = score('first', 4, 'mk');
  assert.equal(stateOf(sample, [f], 1).state, 'awaiting_second');
  assert.equal(stateOf({ second: false }, [f], 1).state, 'marked', 'outside the sample, one mark');
  assert.equal(stateOf(sample, [score('auto', 2, 't')], 1).state, 'marked', 'the key’s mark needs no second');
  const s1 = score('second', 3, 'mk2');
  assert.deepEqual(
    [stateOf(sample, [f, s1], 1).state, stateOf(sample, [f, s1], 1).points],
    ['marked', 4],
    'within the threshold the first stands',
  );
  const s2 = score('second', 0, 'mk2');
  assert.equal(stateOf(sample, [f, s2], 1).state, 'disagreement');
  const m = score('moderation', 2, 't', { reason: 'Agreed' });
  const st = stateOf(sample, [f, s2, m], 1);
  assert.deepEqual([st.state, st.points, st.settledBy], ['marked', 2, 'moderation']);
  const a = score('appeal', 3, 't', { reason: 'Regrade', replaces: m.id });
  const sa = stateOf(sample, [f, s2, m, a], 1);
  assert.deepEqual([sa.points, sa.settledBy, sa.current?.id], [3, 'appeal', a.id]);
  assert.deepEqual(
    effective([f, s2, m, a]).map(x => x.id),
    [f.id, s2.id, a.id],
    'a replaced mark is history, never overwritten',
  );
});

test('the round of a new mark: the first marker changes theirs, another gives the second, a third has none', () => {
  const f = score('first', 4, 'mk');
  assert.equal(roundFor({ second: true }, [], 'mk'), 'first');
  assert.equal(roundFor({ second: true }, [f], 'mk'), 'first');
  assert.equal(roundFor({ second: true }, [f], 'mk2'), 'second');
  assert.equal(roundFor({ second: false }, [f], 'mk2'), 'first');
  assert.equal(roundFor({ second: true }, [f, score('second', 4, 'mk2')], 'mk3'), 'done');
});

test('the key’s marks: a choice exactly right, a short answer among the key’s, the rest for a person', () => {
  const choice = { kind: 'choice' as const, order: [2, 0, 1], values: {}, max: 2 };
  // the learner saw the options in the order 2, 0, 1: position 1 is option 0
  assert.equal(autoMark({ ...choice, answer: { choices: [1] } }, { key: '0' }), 2);
  assert.equal(autoMark({ ...choice, answer: { choices: [0] } }, { key: '0' }), 0);
  assert.equal(autoMark({ ...choice, answer: { choices: [1, 2] } }, { key: '0' }), 0, 'not more than the right ones');
  const short = { kind: 'short' as const, order: [], values: { a: 3 }, max: 1 };
  assert.equal(autoMark({ ...short, answer: { text: ' Four  sevenths ' } }, { key: '{{a}}/7|four sevenths' }), 1);
  assert.equal(autoMark({ ...short, answer: { text: '3/7' } }, { key: '{{a}}/7|four sevenths' }), 1, 'with the variant’s values');
  assert.equal(autoMark({ ...short, answer: { text: '5/7' } }, { key: '{{a}}/7' }), null, 'a person reads what the key does not hold');
  assert.equal(autoMark({ kind: 'open', order: [], values: {}, max: 4, answer: null }, { key: 'x' }), 0, 'unanswered: none');
  assert.equal(autoMark({ kind: 'open', order: [], values: {}, max: 4, answer: { text: 'Because' } }, { key: 'x' }), null);
});

test('answers fit their item', () => {
  assert.deepEqual(cleanAnswer('choice', 4, { choices: [2, 0, 2] }, 100), { choices: [0, 2] });
  assert.equal(cleanAnswer('choice', 4, { choices: [4] }, 100), 'invalid');
  assert.equal(cleanAnswer('choice', 4, { text: 'b' }, 100), 'invalid');
  assert.equal(cleanAnswer('open', 0, { choices: [0] }, 100), 'invalid');
  assert.equal(cleanAnswer('open', 0, { text: 'x'.repeat(101) }, 100), 'invalid');
  assert.equal(cleanAnswer('open', 0, null, 100), null);
});

test('who marks: a cell’s rule, else the pool; by paper, turns in the seed’s order; the sample from the seed', () => {
  const setup = { allocation: 'question' as const, markers: ['a', 'b'], rules: [{ outcomeId: 'lo_x', level: 'apply', markers: ['c'] }] };
  assert.deepEqual(markersFor(setup, { outcomeId: 'lo_x', level: 'apply' }, null), ['c']);
  assert.deepEqual(markersFor(setup, { outcomeId: 'lo_y', level: 'apply' }, null), ['a', 'b']);
  assert.deepEqual(markersFor({ ...setup, allocation: 'paper' }, { outcomeId: 'lo_x', level: 'apply' }, 'b'), ['b']);
  const codes = ['AAAA-AAAA', 'BBBB-BBBB', 'CCCC-CCCC', 'DDDD-DDDD'];
  const dealt = dealPapers('seed1', codes, ['a', 'b']);
  assert.deepEqual([...dealt.values()].sort(), ['a', 'a', 'b', 'b'], 'evenly');
  assert.deepEqual(dealPapers('seed1', [...codes].reverse(), ['a', 'b']), dealt, 'the same seed, the same deal');
  assert.equal(secondSample('seed1', codes, 50).size, 2);
  assert.equal(secondSample('seed1', codes, 1).size, 1, 'at least one');
  assert.equal(secondSample('seed1', codes, 0).size, 0);
  assert.deepEqual(secondSample('seed1', codes, 50), secondSample('seed1', [...codes].reverse(), 50));
});

const taken = (points: number, chosen: number[], rest: number, variantId = 'xv_1'): TakenScript => ({
  variantId,
  items: [
    {
      itemId: 'xi_choice',
      version: 1,
      kind: 'choice',
      outcomeId: 'lo_x',
      level: 'apply',
      difficulty: 2,
      points,
      max: 2,
      options: 4,
      right: [1],
      chosen,
    },
    {
      itemId: 'xi_open',
      version: 1,
      kind: 'open',
      outcomeId: 'lo_y',
      level: 'understand',
      difficulty: 3,
      points: rest,
      max: 8,
      options: 0,
      right: [],
      chosen: [],
    },
  ],
});

test('item analysis: p-value, point-biserial, upper − lower, options; flags; nothing under five', () => {
  assert.equal(correlation([1, 1, 1], [0, 1, 2]), null, 'no variation, no figure');
  assert.equal(tail(10), 3);
  const scripts = [taken(2, [1], 8), taken(2, [1], 7), taken(2, [1], 6), taken(0, [0], 2), taken(0, [0], 1), taken(0, [2], 0)];
  const a = analyse(scripts, [{ id: 'xv_1', number: 1, difficulty: 250 }]);
  const c = a.items.find(i => i.itemId === 'xi_choice');
  assert.ok(c && !a.suppressed);
  assert.equal(c.p, 500);
  assert.ok((c.pointBiserial ?? 0) > 800, 'the strong answer it rightly');
  assert.equal(c.upperLower, 1000);
  assert.deepEqual(
    c.options.map(o => [o.option, o.key, o.chosen]),
    [
      [0, false, 2],
      [1, true, 3],
      [2, false, 1],
      [3, false, 0],
    ],
  );
  assert.deepEqual(c.flags, ['distractor_unused']);
  assert.equal(a.variants[0]?.n, 6);
  const few = analyse(scripts.slice(0, MIN_GROUP - 1), []);
  assert.ok(
    few.suppressed && few.items.every(i => i.p === null && i.options.length === 0 && i.flags.length === 0),
    'fewer than five: no figures',
  );
  const reversed = analyse(
    [taken(0, [0], 8), taken(0, [0], 7), taken(0, [0], 6), taken(2, [1], 2), taken(2, [1], 1), taken(2, [1], 0)],
    [],
  );
  assert.ok(reversed.items.find(i => i.itemId === 'xi_choice')?.flags.includes('negative_discrimination'));
  assert.deepEqual(flagsOf({ kind: 'open', p: 950, pointBiserial: 500, options: [] }), ['too_easy']);
  assert.deepEqual(flagsOf({ kind: 'open', p: 100, pointBiserial: 100, options: [] }), ['too_hard', 'low_discrimination']);
});
