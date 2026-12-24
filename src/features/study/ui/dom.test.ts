/* noema-academy — the order a learner first sees: an order or match exercise never starts in its solved order (Q64,
   docs/ANSWER_LEAKS.md; the Default Bot). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsolved } from './dom.ts';

test('unsolved: a shuffle of 0 … n−1 that is never the identity', () => {
  for (const n of [2, 3, 4, 7])
    for (let k = 0; k < 300; k++) {
      const a = unsolved(n);
      assert.deepEqual(
        [...a].sort((x, y) => x - y),
        Array.from({ length: n }, (_, i) => i),
      );
      assert.ok(
        a.some((x, i) => x !== i),
        `n=${String(n)}: ${a.join(',')}`,
      );
    }
  assert.deepEqual(unsolved(1), [0]);
  assert.deepEqual(unsolved(0), []);
});
