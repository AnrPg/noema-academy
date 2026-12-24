/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeValue } from './kv-merge.ts';
import { inboxKey, kvSkip, legacyKey, progressKey, remoteOnly, tabled } from './kv-keys.ts';

const mv = (k: string, a: unknown, b: unknown, localNewer = false): Record<string, unknown> =>
  JSON.parse(mergeValue(k, JSON.stringify(a), JSON.stringify(b), localNewer).value) as Record<string, unknown>;
interface Track {
  readonly last: number;
}
interface Node {
  readonly items: Record<string, { readonly seen?: number; readonly r?: Track; readonly p?: Track }>;
  readonly check: { readonly best: number; readonly tries: number; readonly day: number };
}

const COURSE = 's:lang:polyglot:lang:ar';
const t = (last: number, reps: number) => ({ reps, ivl: reps, ease: 2.5, lapses: 0, streak: reps, due: last + reps, last });

test('a language lesson: the words of both copies; per word and track the later review; the best check and most tries', () => {
  const n = mv(
    `${COURSE}:node:n1`,
    { items: { x: { seen: 5, r: t(9, 3) }, y: { seen: 4, r: t(4, 1) } }, check: { day: 3, score: 0.9, best: 0.9, tries: 2 } },
    { items: { x: { seen: 3, r: t(7, 2), p: t(8, 1) }, z: { seen: 6 } }, check: { day: 5, score: 0.5, best: 0.6, tries: 3 } },
  ) as unknown as Node;
  assert.deepEqual(Object.keys(n.items).sort(), ['x', 'y', 'z']);
  assert.equal(n.items['x']?.r?.last, 9);
  assert.equal(n.items['x'].p?.last, 8);
  assert.equal(n.items['x'].seen, 3, 'first seen = the earlier day');
  assert.deepEqual([n.check.best, n.check.tries, n.check.day], [0.9, 3, 5]);
});

test('the same day: the track with more answers wins; the ladder keeps the earliest day of each step', () => {
  const n = mv(
    `${COURSE}:node:n1`,
    { items: { x: { r: { last: 4, reps: 1, lapses: 0 } } }, steps: { a: 9, b: 3 } },
    { items: { x: { r: { last: 4, reps: 2, lapses: 1 } } }, steps: { a: 5 } },
  ) as unknown as { items: { x: { r: { reps: number } } }; steps: Record<string, number> };
  assert.equal(n.items.x.r.reps, 2);
  assert.deepEqual(n.steps, { a: 5, b: 3 });
});

test('a grammar function: every day of both logs, the fuller entry of a day; the script stage: letters like words', () => {
  const f = mv(
    `${COURSE}:fn:fn.definite`,
    {
      log: [
        { day: 1, c: 4, n: 5 },
        { day: 3, c: 2, n: 2 },
      ],
    },
    {
      log: [
        { day: 2, c: 1, n: 3 },
        { day: 3, c: 5, n: 6 },
      ],
    },
  ) as {
    log: Array<{ day: number; n: number }>;
  };
  assert.deepEqual(
    f.log.map(e => e.day),
    [1, 2, 3],
  );
  assert.equal(f.log[2]?.n, 6);
  const s = mv(
    `${COURSE}:script`,
    { items: { b: { seen: 5, r: { last: 9, reps: 2 } } } },
    { items: { b: { seen: 3, r: { last: 7, reps: 1 } }, t: { seen: 4 } } },
    true,
  ) as { items: Record<string, { seen: number; r?: { last: number } }> };
  assert.ok(s.items['t']);
  assert.equal(s.items['b']?.seen, 3);
  assert.equal(s.items['b'].r?.last, 9);
});

test('a record: every field of both copies, the newer one wins where both set one; lost when this copy loses a field', () => {
  const r = mergeValue(
    'a:langcourse:x',
    JSON.stringify({ languages: ['ar', 'he'], batch: 8 }),
    JSON.stringify({ languages: ['ar'], knows: [1] }),
    false,
  );
  assert.deepEqual(JSON.parse(r.value), { languages: ['ar'], batch: 8, knows: [1] });
  assert.equal(r.lost, true);
  const s = mergeValue('a:langcourse:x', JSON.stringify({ a: 1 }), JSON.stringify({ b: 2 }), true);
  assert.deepEqual(JSON.parse(s.value), { a: 1, b: 2 });
  assert.equal(s.lost, false);
  assert.deepEqual(mv(`${COURSE}:settings`, { languages: ['ar', 'he'], batch: 8 }, { languages: ['ar'], knows: [{ code: 'el' }] }), {
    languages: ['ar'],
    batch: 8,
    knows: [{ code: 'el' }],
  });
});

test('bookmarks and media: per entry the later change wins, a stamped removal too; never lost', () => {
  const r = mergeValue(
    'a:bookmarks',
    JSON.stringify({ a: { note: 'here', upd: '2026-01-02' }, b: { note: 'old', upd: '2026-01-01' } }),
    JSON.stringify({ a: { note: 'there', upd: '2026-01-01' }, b: { del: true, upd: '2026-01-03' }, c: { note: 'new', upd: '2026-01-01' } }),
    false,
  );
  assert.deepEqual(JSON.parse(r.value), {
    a: { note: 'here', upd: '2026-01-02' },
    b: { del: true, upd: '2026-01-03' },
    c: { note: 'new', upd: '2026-01-01' },
  });
  assert.equal(r.lost, false);
});

test('a Roadmap: the newer copy with the chapter plans of both (the Roadmaps merge); text: the newer copy', () => {
  const seen: string[] = [];
  const cur = (k: string, base: string, other: string): string => {
    seen.push(`${k}|${base}|${other}`);
    return base + '+' + other;
  };
  assert.deepEqual(mergeValue('a:curriculum:c1', 'L', 'R', true, cur), { value: 'L+R', lost: false });
  assert.deepEqual(mergeValue('a:curriculum:c1', 'L', 'R', false, cur), { value: 'R+L', lost: true });
  assert.deepEqual(mergeValue('a:curriculum:c1', 'L', 'R', false), { value: 'R', lost: true });
  assert.deepEqual(seen, ['a:curriculum:c1|L|R', 'a:curriculum:c1|R|L']);
  assert.deepEqual(mergeValue('a:x', 'one', 'two', true), { value: 'one', lost: false });
  assert.deepEqual(mergeValue('a:x', 'one', 'two', false), { value: 'two', lost: true });
  assert.deepEqual(mergeValue('a:x', 'same', 'same', false), { value: 'same', lost: false });
});

test('which keys the key/value rows leave alone', () => {
  assert.ok(inboxKey('a:curin:1') && inboxKey('a:langclaim:x') && !inboxKey('a:curriculum:1'));
  assert.ok(progressKey('a:stats') && progressKey('s:bio:state') && !progressKey('s:lang:c:state'));
  assert.ok(legacyKey('a:settings'));
  assert.ok(remoteOnly('a:inuse') && remoteOnly('a:tutor:s1'));
  assert.ok(tabled('a:srcfiles:bio') && tabled('a:bridges') && tabled('a:bookmarks') && tabled('a:usermedia:bio'));
  assert.ok(kvSkip('a:settings') && !kvSkip('a:curriculum:c1') && !kvSkip('s:lang:c:lang:ar:node:n'));
});
