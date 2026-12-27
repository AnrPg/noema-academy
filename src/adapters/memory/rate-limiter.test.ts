import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryRateLimiter } from './rate-limiter.ts';

test('a fixed window per key: cost counts, refusal says when it starts again, a new window starts afresh', async () => {
  let now = 60_000 * 100 + 15_000;
  const l = memoryRateLimiter({ name: 'p', limit: 5, windowSec: 60 }, () => now);
  assert.deepEqual(await l.take('a', 3), { allowed: true, remaining: 2, resetSec: 45 });
  assert.equal((await l.take('b')).remaining, 4, 'keys are separate');
  assert.deepEqual(await l.take('a', 3), { allowed: false, remaining: 2, resetSec: 45 });
  assert.equal((await l.take('a', 2)).allowed, true);
  now += 45_000;
  assert.deepEqual(await l.take('a'), { allowed: true, remaining: 4, resetSec: 60 });
});

test('it keeps at most maxKeys counters, the least recently used going first (phase-4 review S1-11)', async () => {
  const now = 60_000 * 100;
  const l = memoryRateLimiter({ name: 'p', limit: 2, windowSec: 60, maxKeys: 3 }, () => now);
  await l.take('a');
  await l.take('a');
  assert.equal((await l.take('a')).allowed, false, 'a is spent');
  await l.take('b');
  await l.take('c');
  await l.take('a');
  // a was used last: d pushes b out, not a
  await l.take('d');
  assert.equal((await l.take('a')).allowed, false, 'a is still counted');
  assert.equal((await l.take('b')).remaining, 1, 'b went and starts afresh');
});
