import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../../../../kernel/errors.ts';
import { fromProblem, toProblem } from '../../../../kernel/failure.ts';
import { backoff, Poller, POLL_BACKOFF, retryAfterOf } from './poller.ts';

/** timers by hand: `fire()` runs every pending one */
function clock(): { set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void; pending: () => number; fire: () => void } {
  const due = new Map<number, () => void>();
  let id = 0;
  return {
    set: fn => {
      due.set(++id, fn);
      return id;
    },
    clear: h => {
      due.delete(h as number);
    },
    pending: () => due.size,
    fire: () => {
      const all = [...due.values()];
      due.clear();
      for (const f of all) f();
    },
  };
}
const tick = (): Promise<void> => new Promise(r => setImmediate(r));

test('S3-07: one loop after many actions, even while a read is on its way', async () => {
  const c = clock();
  let reads = 0,
    flying = 0,
    most = 0;
  let release: (() => void) | null = null;
  const p = new Poller(async () => {
    reads++;
    flying++;
    most = Math.max(most, flying);
    await new Promise<void>(r => (release = r));
    flying--;
    return 1000;
  }, c);
  p.start();
  for (let i = 0; i < 10; i++) p.now(); // ten actions while the first read waits
  assert.equal(reads, 1);
  (release as unknown as () => void)();
  await tick();
  assert.equal(reads, 2, 'one more read for all the actions');
  (release as unknown as () => void)();
  await tick();
  assert.equal(c.pending(), 1, 'one timer: one loop');
  assert.equal(most, 1);
  for (let i = 0; i < 5; i++) p.now();
  assert.equal(c.pending(), 0);
  assert.equal(reads, 3);
  p.stop();
});

test('S3-07: hidden pauses, shown reads at once', async () => {
  const c = clock();
  let reads = 0;
  const p = new Poller(() => Promise.resolve((reads++, 1000)), c);
  p.start();
  await tick();
  assert.equal(c.pending(), 1);
  p.visible(false);
  assert.equal(c.pending(), 0);
  c.fire();
  assert.equal(reads, 1);
  p.visible(true);
  await tick();
  assert.equal(reads, 2);
  assert.equal(c.pending(), 1);
  p.stop();
  assert.equal(c.pending(), 0);
});

test('S3-07: failures back off, retry-after wins', () => {
  assert.equal(backoff(1), POLL_BACKOFF.first);
  assert.equal(backoff(2), POLL_BACKOFF.first * 2);
  assert.equal(backoff(20), POLL_BACKOFF.max);
  assert.equal(backoff(1, 12), 12000);
  assert.equal(retryAfterOf({ code: 'rate.limited', params: { retryAfter: 7 } }), 7);
  assert.equal(retryAfterOf(new Error('x')), undefined);
});

test('S3-R2-05: the rate limit’s retryAfterMs, as noema-api sends it, sets the wait', () => {
  // as src/interfaces/invoke.ts refuses, then through the problem the HTTP transport reads back
  const refused = new NoemaError('rate.limited', 'too many calls: try again in 40 s', { params: { retryAfterMs: 40000 }, retryable: true });
  const read = fromProblem(toProblem(refused));
  assert.equal(retryAfterOf(refused), 40);
  assert.equal(retryAfterOf(read), 40);
  assert.equal(backoff(1, retryAfterOf(read)), 40000);
  assert.equal(backoff(1, retryAfterOf(new NoemaError('rate.limited', 'x', { params: { retryAfterMs: 600000 } }))), POLL_BACKOFF.max);
  assert.equal(retryAfterOf(new NoemaError('rate.limited', 'x', { params: { retryAfterMs: 0 } })), undefined);
});
