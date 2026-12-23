/** Content quality from mistakes (plan LX-QUAL, docs/adr/048): the item analysis of shared answers, its flags, the
    voiding of an exercise whose wrong option the strongest choose, and the strengths worked out again without it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, firstAnswers, raisedSince } from './distractor_stats.ts';
import type { SharedAnswer } from '../../../contracts/quality.ts';

let seq = 0;
const answer = (person: string, item: string, ok: boolean, choice: string | null, extra: Partial<SharedAnswer> = {}): SharedAnswer => ({
  person,
  item,
  hlc: `h${String(++seq).padStart(6, '0')}`,
  ok,
  choice,
  ms: 9000,
  hints: 0,
  ...extra,
});
const L = (i: number): string => `p${String(i).padStart(2, '0')}`;

/** 20 learners, p00 weakest … p19 strongest; q1…q8 told apart cleanly (stronger right more); qbad keyed wrongly */
function classAnswers(withBad = true): SharedAnswer[] {
  const out: SharedAnswer[] = [];
  for (let i = 0; i < 20; i++)
    for (let j = 1; j <= 8; j++) {
      const ok = i >= j * 2;
      out.push(answer(L(i), `q${String(j)}`, ok, ok ? '0' : i % 2 ? '1' : '2'));
    }
  if (withBad)
    for (let i = 0; i < 20; i++) {
      // the strongest choose option 2 (the real answer, keyed wrong); the weaker pick the "key" 1
      const strong = i >= 12;
      out.push(answer(L(i), 'qbad', !strong, strong ? '2' : i % 3 ? '1' : '3'));
    }
  return out;
}

test('a wrong option the strongest choose is flagged, the exercise voided and the strengths worked out again', () => {
  const a = analyse(classAnswers());
  const bad = a.items.find(i => i.item === 'qbad');
  assert.ok(bad);
  assert.ok(bad.flags.includes('chosen_by_best'), 'chosen by the best');
  assert.ok(bad.flags.includes('negative_discrimination'), 'and it tells the groups apart the wrong way');
  assert.deepEqual(bad.options.find(o => o.option === '2')?.flags, ['chosen_by_best']);
  assert.equal(bad.options.find(o => o.option === '1')?.key, true);
  assert.equal(bad.voided, true);
  assert.deepEqual(a.voided, ['qbad']);
  assert.equal(a.rounds, 2, 'a second round once it was voided');
  // the evidence is worked out again: every other exercise reads exactly as if qbad had never been answered
  const clean = analyse(classAnswers(false));
  for (const i of clean.items) {
    const again = a.items.find(x => x.item === i.item);
    assert.deepEqual({ ...again, voided: false }, i, `${i.item} without qbad`);
  }
  // the clean ones are not flagged; they tell the stronger from the weaker
  for (const i of clean.items) {
    assert.deepEqual(i.flags, [], i.item);
    assert.ok(i.d > 0, `${i.item} D > 0`);
  }
});

test('a voided exercise stays voided', () => {
  const a = analyse(classAnswers(false), { voided: new Set(['q3']) });
  assert.equal(a.items.find(i => i.item === 'q3')?.voided, true);
  assert.deepEqual(a.voided, ['q3']);
});

test('a wrong option almost nobody chooses is unused; nobody at all, when the options are known', () => {
  const out: SharedAnswer[] = [];
  for (let i = 0; i < 25; i++) out.push(answer(L(i), 'q', i % 2 === 0, i % 2 === 0 ? '0' : i === 1 ? '2' : '1'));
  const a = analyse(out);
  const q = a.items[0];
  assert.ok(q);
  assert.deepEqual(q.options.find(o => o.option === '2')?.flags, ['unused'], '1 of 25');
  assert.deepEqual(q.options.find(o => o.option === '1')?.flags, []);
  assert.ok(q.flags.includes('unused'));
  const known = analyse(out, { optionCount: () => 4 });
  const three = known.items[0]?.options.find(o => o.option === '3');
  assert.deepEqual(three && { n: three.n, flags: three.flags }, { n: 0, flags: ['unused'] });
});

test('nearly all right and fast: a leak to check; most answered after a hint: taught too late', () => {
  const fast: SharedAnswer[] = [];
  for (let i = 0; i < 12; i++) fast.push(answer(L(i), 'q', true, '0', { ms: 1800 }));
  assert.deepEqual(analyse(fast).items[0]?.flags, ['leak_suspect']);
  const slow = fast.map(a => ({ ...a, ms: 20_000 }));
  assert.deepEqual(analyse(slow).items[0]?.flags, [], 'slow: no leak');
  const helped: SharedAnswer[] = [];
  for (let i = 0; i < 10; i++) helped.push(answer(L(i), 'q', i < 6, null, { hints: i < 7 ? 2 : 0 }));
  const h = analyse(helped).items[0];
  assert.equal(h?.helped, 7000);
  assert.deepEqual(h.flags, ['help_first']);
  assert.deepEqual(h.options, [], 'no options without choices');
});

test('fewer than five learners: hidden; only first answers count', () => {
  const few = [0, 1, 2, 3].map(i => answer(L(i), 'q', true, '0'));
  const a = analyse(few);
  assert.equal(a.items.length, 0);
  assert.equal(a.hidden, 1);
  const twice = [answer('p1', 'q', false, '1'), answer('p1', 'q', true, '0')];
  assert.deepEqual(
    [...firstAnswers(twice).values()].flat().map(f => f.ok),
    [false],
  );
  assert.equal(analyse([...few, answer(L(4), 'q', false, '1'), answer(L(4), 'q', true, '0')]).items[0]?.p, 8000);
});

test('raisedSince names each flag once, by option where an option carries it', () => {
  const a = analyse(classAnswers());
  const first = raisedSince([], a.items);
  assert.ok(first.some(f => f.item === 'qbad' && f.option === '2' && f.flag === 'chosen_by_best'));
  assert.ok(first.some(f => f.item === 'qbad' && f.option === null && f.flag === 'negative_discrimination'));
  assert.ok(!first.some(f => f.item === 'qbad' && f.option === null && f.flag === 'chosen_by_best'), 'not twice');
  assert.deepEqual(raisedSince(a.items, a.items), [], 'nothing new the second time');
});
