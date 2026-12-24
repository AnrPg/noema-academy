/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SharedEvent } from '../../../contracts/share.ts';
import { classInsight, misconceptionMap, voidedKey } from './insight.ts';

const T0 = Date.UTC(2027, 1, 1, 9);
let seq = 0;
const hlc = (t: number): string => `${String(t).padStart(15, '0')}-${String(++seq).padStart(5, '0')}-dev1`;
const answer = (learner: string, item: string, ok: boolean, choice: number | null, t: number, subject = 'phys-s01'): SharedEvent => ({
  tenantId: 'tn_x',
  contractId: `sc_${learner}`,
  enrolmentId: `en_${learner}`,
  personId: learner,
  classId: 'cl_x',
  eventId: `ev_${String(seq + 1)}`,
  type: 'answer.given',
  subject,
  item,
  day: new Date(t).toISOString().slice(0, 10),
  hlc: hlc(t),
  detail: 'raw',
  data: { ok, ...(choice !== null ? { choice } : {}) },
  receivedAt: t,
});
const total = (learner: string, subject: string, count: number, correct: number): SharedEvent => ({
  ...answer(learner, 'x', true, null, T0, subject),
  eventId: `agg:2027-02-01:${subject}:answer.given`,
  item: null,
  detail: 'aggregate',
  data: { count, correct },
});
const L = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

test('an item is known, or stuck, by the learners’ last answers; cells under 5 learners are held back', () => {
  const ev = [
    // q1: 6 learners, all right at last (b was wrong first)
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((l, i) => answer(l, 'q1', true, 0, T0 + 10 + i)),
    answer('b', 'q1', false, 2, T0 + 1),
    // q2: 6 learners, 5 of them give option 1, wrong
    ...['a', 'b', 'c', 'd', 'e'].map((l, i) => answer(l, 'q2', false, 1, T0 + 20 + i)),
    answer('f', 'q2', true, 0, T0 + 30),
    // q3: only 3 learners: held back
    ...['a', 'b', 'c'].map((l, i) => answer(l, 'q3', false, 3, T0 + 40 + i)),
  ];
  const p = classInsight(ev, L);
  assert.equal(p.learners, 7);
  assert.equal(p.sharing, 6);
  assert.deepEqual(p.knows.items, [{ subject: 'phys-s01', item: 'q1', learners: 6, right: 10_000, range: [6097, 10_000] }]);
  assert.deepEqual(p.stuck, [
    { subject: 'phys-s01', item: 'q2', learners: 6, right: 1667, range: [301, 5635], commonWrong: { choice: '1', learners: 5 } },
  ]);
  assert.deepEqual(p.reteach, [{ subject: 'phys-s01', item: 'q2', choice: '1', learners: ['a', 'b', 'c', 'd', 'e'] }]);
  assert.ok(!JSON.stringify(p).includes('q3'), 'q3 is never named');
  assert.equal(p.hidden, 1);
});

test('who needs help: half or fewer right over 5 items or more; daily totals count answers', () => {
  const ev = [
    ...[1, 2, 3, 4, 5].map(k => answer('a', `q${k}`, k === 1, 1, T0 + k)),
    ...[1, 2, 3].map(k => answer('b', `q${k}`, false, 1, T0 + k)),
    total('c', 'phys-s02', 10, 3),
    total('d', 'phys-s02', 10, 9),
  ];
  const p = classInsight(ev, L);
  assert.deepEqual(p.needHelp, [
    { learnerId: 'a', basis: 'items', n: 5, right: 2000 },
    { learnerId: 'c', basis: 'answers', n: 10, right: 3000 },
  ]);
});

test('learners outside the class, other subjects and older answers do not count', () => {
  const ev = [...L.slice(0, 5).map((l, i) => answer(l, 'q1', true, 0, T0 + i)), answer('zz', 'q1', false, 1, T0 + 9)];
  assert.equal(classInsight(ev, L).knows.items[0]?.learners, 5);
  assert.equal(classInsight(ev, L, { subject: 'chem' }).sharing, 0);
  assert.equal(classInsight(ev, L, { subject: 'phys' }).sharing, 5);
  assert.equal(classInsight(ev, L, { from: T0 + 3 }).knows.items.length, 0);
});

test('the misconception map: wrong options per item, then per misconception and failure across items', () => {
  const ev = [
    ...['a', 'b', 'c', 'd', 'e'].map((l, i) => answer(l, 'q1', false, 1, T0 + i)),
    ...['a', 'b', 'c'].map((l, i) => answer(l, 'q2', false, 2, T0 + 10 + i)),
    ...['d', 'f'].map((l, i) => answer(l, 'q2', false, 2, T0 + 20 + i)),
    answer('a', 'q1', false, 1, T0 + 30),
  ];
  const tags = [
    { item: 'q1', choice: '1', misconception: 'heat-is-a-substance', failure: 'near_neighbor_swap' },
    { item: 'q2', choice: '2', misconception: 'heat-is-a-substance' },
  ];
  const m = misconceptionMap(ev, L, tags);
  const q1 = m.items.find(i => i.item === 'q1');
  assert.deepEqual(q1?.wrong, [
    { choice: '1', learners: 5, answers: 6, misconception: 'heat-is-a-substance', failure: 'near_neighbor_swap' },
  ]);
  assert.equal(m.items.find(i => i.item === 'q2')?.wrong[0]?.learners, 5);
  assert.deepEqual(
    m.misconceptions.map(x => [x.misconception, x.learners, x.answers, x.options.length]),
    [['heat-is-a-substance', 6, 11, 2]],
  );
  assert.deepEqual(m.failures, [{ failure: 'near_neighbor_swap', learners: 5, answers: 6 }]);
  // a tag naming its subject is for that subject only
  const other = misconceptionMap(ev, L, [{ subject: 'chem', item: 'q1', choice: '1', misconception: 'x' }]);
  assert.equal(other.misconceptions.length, 0);
  assert.equal(other.hidden, 0);
  // four learners only: nothing shown
  const few = misconceptionMap(
    ev.filter(e => e.personId !== 'e' && e.personId !== 'f'),
    L,
    tags,
  );
  assert.deepEqual(few.misconceptions, []);
  assert.deepEqual(few.failures, []);
  assert.ok(few.items.every(i => i.wrong.length === 0));
  assert.ok(few.hidden >= 3);
});

test('a misconception names only the options whose own cells are shown; the others are counted (S2-23)', () => {
  const ev = [
    ...['a', 'b', 'c', 'd', 'e'].map((l, i) => answer(l, 'q1', false, 1, T0 + i)),
    // q3: two learners only, its option held back, but counted towards the misconception
    ...['f', 'g'].map((l, i) => answer(l, 'q3', false, 4, T0 + 10 + i)),
  ];
  const m = misconceptionMap(ev, L, [
    { item: 'q1', choice: '1', misconception: 'heat-is-a-substance' },
    { item: 'q3', choice: '4', misconception: 'heat-is-a-substance' },
  ]);
  assert.deepEqual(
    m.misconceptions.map(x => [x.learners, x.options.map(o => o.item), x.hiddenOptions]),
    [[7, ['q1'], 1]],
  );
  assert.ok(!JSON.stringify(m).includes('q3'), 'q3 is never named');
});

test('an exercise voided by the content-quality analysis counts for nothing in the picture (S2-27)', () => {
  const ev = [
    ...['a', 'b', 'c', 'd', 'e'].map((l, i) => answer(l, 'q1', false, 1, T0 + i)),
    ...['a', 'b', 'c', 'd', 'e'].map((l, i) => answer(l, `q${i + 2}`, false, 1, T0 + 10 + i)),
  ];
  const voided = new Set([voidedKey('phys-s01', 'q1')]);
  const p = classInsight(ev, L, { voided });
  assert.ok(!JSON.stringify(p).includes('"q1"'), 'q1 is not in the picture');
  assert.equal(classInsight(ev, L).stuck.length, 1, 'without the analysis, q1 is where the class gets stuck');
});
