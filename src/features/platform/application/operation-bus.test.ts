import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRegistry } from '../../../contracts/operations/index.ts';
import { ok } from '../../../kernel/result.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { createOperationBus, type CallContext, type CallGuard } from './operation-bus.ts';

const OP = 'platform.set_setting';
const INPUT = { key: 'learning.session.default_minutes', level: 'person', value: 25 };
const ctx = (key: string): CallContext => ({ principal: { id: 'me', kind: 'learner', scopes: ['platform:*'] }, idempotencyKey: key });

function bus(o: { now?: () => number; maxReceipts?: number; guard?: CallGuard } = {}) {
  let n = 0;
  return createOperationBus({
    registry: defaultRegistry(),
    clock: { now: o.now ?? (() => 0) },
    newId: () => `id${String(++n)}`,
    ...(o.maxReceipts !== undefined ? { maxReceipts: o.maxReceipts } : {}),
    ...(o.guard ? { guard: o.guard } : {}),
  });
}

test('S1-01: a thrown handler error is answered, and a retry with the same key runs the handler again', async () => {
  const b = bus();
  let calls = 0;
  b.handle(OP, () => {
    calls++;
    if (calls === 1) throw new Error('db down');
    return Promise.resolve(ok({ data: { n: calls }, events: [`e${String(calls)}`] }));
  });
  const first = await b.call(OP, INPUT, ctx('k1'));
  assert.equal(first.ok ? 'ok' : first.error.code, 'internal.unexpected');
  const retry = await b.call<{ n: number }>(OP, INPUT, ctx('k1'));
  assert.ok(retry.ok, 'the retry runs');
  assert.equal(retry.value.data.n, 2);
  assert.equal(retry.value.receipt.replayed, false);
  const again = await b.call(OP, INPUT, ctx('k1'));
  assert.ok(again.ok && again.value.receipt.replayed, 'the success is the key’s answer from now on');
  assert.equal(calls, 2);
});

test('S1-01: a failing after-step does not turn a committed change into an error', async () => {
  const guard: CallGuard = {
    before: () => Promise.resolve(ok(undefined)),
    after: () => Promise.reject(new Error('queue down')),
  };
  const b = bus({ guard });
  b.handle(OP, () => Promise.resolve(ok({ data: {}, events: ['e'] })));
  const r = await b.call(OP, INPUT, ctx('k'));
  assert.ok(r.ok);
  assert.deepEqual(
    r.value.warnings.map(w => w.code),
    ['oversight.not_recorded'],
  );
});

test('S1-02: receipts expire after their time and the oldest go first when the cache is full', async () => {
  let t = 0;
  const b = bus({ now: () => t, maxReceipts: 2 });
  let calls = 0;
  b.handle(OP, () => Promise.resolve(ok({ data: { n: ++calls }, events: ['e'] })));
  await b.call(OP, INPUT, ctx('a'));
  assert.ok((await b.call(OP, INPUT, ctx('a'))).ok);
  assert.equal(calls, 1, 'replayed within the time');
  t = 25 * 3600_000;
  await b.call(OP, INPUT, ctx('a'));
  assert.equal(calls, 2, 'after 24 h the key is forgotten');
  await b.call(OP, INPUT, ctx('b'));
  await b.call(OP, INPUT, ctx('c'));
  assert.equal(calls, 4);
  await b.call(OP, INPUT, ctx('a'));
  assert.equal(calls, 5, 'a, the least recently used, went out when c came in');
  await b.call(OP, INPUT, ctx('c'));
  assert.equal(calls, 5, 'c is still kept');
});

test('S1-25: the guard hears of a run that failed (an error or a throw), never of one that succeeded', async () => {
  const heard: string[] = [];
  const guard: CallGuard = {
    before: () => Promise.resolve(ok(undefined)),
    after: () => Promise.resolve(),
    failed: (_d, _i, _c, e) => {
      heard.push(e.code);
      return Promise.reject(new Error('the guard’s own trouble does not change the answer'));
    },
  };
  const b = bus({ guard });
  let calls = 0;
  b.handle(OP, () => {
    calls++;
    if (calls === 1) throw new Error('db down');
    if (calls === 2) return Promise.resolve({ ok: false as const, error: new NoemaError('state.stale_revision', 'changed') });
    return Promise.resolve(ok({ data: null, events: ['e'] }));
  });
  const codes = [];
  for (const k of ['a', 'b', 'c']) {
    const r = await b.call(OP, INPUT, ctx(k));
    codes.push(r.ok ? 'ok' : r.error.code);
  }
  assert.deepEqual(codes, ['internal.unexpected', 'state.stale_revision', 'ok']);
  assert.deepEqual(heard, ['internal.unexpected', 'state.stale_revision']);
});

test('R2-S1-11/17: a no-op answers the reason noop; a change without an event fails and the guard hears of it', async () => {
  const heard: string[] = [];
  const guard: CallGuard = {
    before: () => Promise.resolve(ok(undefined)),
    after: () => Promise.resolve(),
    failed: (_d, _i, _c, e) => {
      heard.push(e.code);
      return Promise.resolve();
    },
  };
  const b = bus({ guard });
  let calls = 0;
  b.handle(OP, () => Promise.resolve(ok(++calls === 1 ? { data: null, noop: true } : { data: null })));
  const r1 = await b.call(OP, INPUT, ctx('n1'));
  assert.ok(r1.ok);
  assert.deepEqual(r1.value.receipt.events, []);
  assert.deepEqual(r1.value.reasons, [{ code: 'noop' }]);
  const r2 = await b.call(OP, INPUT, ctx('n2'));
  assert.equal(r2.ok ? 'ok' : r2.error.code, 'invariant.failed');
  assert.deepEqual(heard, ['invariant.failed'], 'the approval spent on a broken run is given back');
});

test('T28: a replay answers the reduced replayData, marked receipt.reduced; the first answer and a concurrent duplicate are whole', async () => {
  const b = bus();
  let calls = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>(r => {
    release = r;
  });
  b.handle(OP, async () => {
    calls++;
    await gate;
    return ok({ data: { n: 1, got: 'read from the account' }, events: ['e'], replayData: { n: 1 } });
  });
  const first = b.call<{ n: number; got?: string }>(OP, INPUT, ctx('k'));
  const dup = b.call<{ n: number; got?: string }>(OP, INPUT, ctx('k'));
  release();
  const [a, c] = await Promise.all([first, dup]);
  assert.ok(a.ok && c.ok);
  assert.deepEqual(a.value.data, { n: 1, got: 'read from the account' }, 'the first answer is unchanged');
  assert.equal(a.value.receipt.replayed, false);
  assert.equal(a.value.receipt.reduced, undefined);
  assert.deepEqual(c.value.data, { n: 1, got: 'read from the account' }, 'the duplicate that waited gets the whole answer once');
  assert.equal(c.value.receipt.replayed, true);
  const later = await b.call<{ n: number; got?: string }>(OP, INPUT, ctx('k'));
  assert.ok(later.ok);
  assert.deepEqual(later.value.data, { n: 1 }, 'the kept receipt never holds got');
  assert.equal(later.value.receipt.replayed, true);
  assert.equal(later.value.receipt.reduced, true);
  assert.equal(calls, 1);
  // without replayData, a replay answers data as before, not marked
  b.handle(OP, () => Promise.resolve(ok({ data: { n: 2 }, events: ['e'] })));
  await b.call(OP, INPUT, ctx('k2'));
  const again = await b.call<{ n: number }>(OP, INPUT, ctx('k2'));
  assert.ok(again.ok);
  assert.deepEqual(again.value.data, { n: 2 });
  assert.equal(again.value.receipt.reduced, undefined);
});
