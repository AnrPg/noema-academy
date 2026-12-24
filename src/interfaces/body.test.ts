/* src/interfaces/body.ts (docs/adr/029, "Body limits"; phase-3 review S1R3-03): a body is counted as it arrives, kept as
   the chunks that came (nothing allocated from Content-Length), refused past its limit (413) or past the process's
   budget (503), and its stream is cancelled at once when refused. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyBudget, bodyBudgetOf, DEFAULT_BODY_BUDGET, readBody } from './body.ts';

const MiB = 1 << 20;

const seen = { pulled: 0, cancelled: false };
const chunked = (n: number, size: number): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    pull(c) {
      if (seen.pulled++ >= n) c.close();
      else c.enqueue(new Uint8Array(size).fill(0x20));
    },
    cancel() {
      seen.cancelled = true;
    },
  });
const req = (stream: ReadableStream<Uint8Array> | null, headers: Record<string, string> = {}): Request =>
  new Request('https://api.test/x', { method: 'POST', headers, body: stream, duplex: 'half' } as RequestInit);
/** the stream's state, read fresh (the checker narrows a field it has seen asserted) */
const peek = (): { readonly pulled: number; readonly cancelled: boolean } => ({ ...seen });
const reset = (): void => {
  Object.assign(seen, { pulled: 0, cancelled: false });
};

test('a body is read whole as it arrives, joined once', async () => {
  reset();
  const r = await readBody(req(chunked(4, 100)), 1000);
  assert.ok(r.ok);
  assert.equal(r.bytes.byteLength, 400);
  reset();
  const one = await readBody(req(chunked(1, 100)), 1000);
  assert.ok(one.ok && one.bytes.byteLength === 100);
  const none = await readBody(req(null), 1000);
  assert.ok(none.ok && none.bytes.byteLength === 0);
});

test('past its limit: 413, the stream cancelled at once; a declared length over it is refused before a byte', async () => {
  reset();
  const r = await readBody(req(chunked(100, 100)), 1000);
  assert.deepEqual(r, { ok: false, status: 413 });
  assert.ok(peek().cancelled && peek().pulled < 20, 'a body past its limit stops being read');
  reset();
  assert.deepEqual(await readBody(req(chunked(100, 100), { 'content-length': '10000' }), 1000), { ok: false, status: 413 });
  assert.ok(peek().cancelled && peek().pulled <= 1, 'a declared length over the limit: refused before it is read');
});

test('nothing is allocated from Content-Length: 20 bodies that declare 250 MiB and send a byte hold a few bytes', async () => {
  const before = process.memoryUsage().arrayBuffers;
  const pending: Promise<unknown>[] = [];
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  for (let i = 0; i < 20; i++) {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([0x7b]));
        streams.push(c);
      },
    });
    pending.push(readBody(req(body, { 'content-length': String(250 * MiB) }), 250 * MiB));
  }
  await new Promise(r => setTimeout(r, 50));
  const grown = process.memoryUsage().arrayBuffers - before;
  assert.ok(grown < 32 * MiB, `held ${String(Math.round(grown / MiB))} MiB`);
  for (const c of streams) c.close();
  await Promise.all(pending);
});

test('the budget: bytes are taken as they arrive, given back when refused or released; past it, 503', async () => {
  const budget = bodyBudget(1000);
  reset();
  const held = await readBody(req(chunked(6, 100)), 1000, budget);
  assert.ok(held.ok);
  assert.equal(budget.inFlight(), 600, 'a body read keeps its bytes until it is released');
  reset();
  assert.deepEqual(await readBody(req(chunked(6, 100)), 1000, budget), { ok: false, status: 503 });
  assert.ok(peek().cancelled, 'a body past the budget stops being read');
  assert.equal(budget.inFlight(), 600, 'a refused body gives its bytes back');
  held.release();
  held.release();
  assert.equal(budget.inFlight(), 0, 'released once, whatever the calls');
  reset();
  const fits = await readBody(req(chunked(6, 100)), 1000, budget);
  assert.ok(fits.ok);
  fits.release();
  reset();
  assert.deepEqual(await readBody(req(chunked(100, 100)), 1000, budget), { ok: false, status: 413 });
  assert.equal(budget.inFlight(), 0, 'a body past its own limit gives its bytes back');
  // a stream that fails gives its bytes back and the error goes on
  const failing = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new Uint8Array(100));
      setTimeout(() => {
        c.error(new Error('reset'));
      }, 5);
    },
  });
  await assert.rejects(readBody(req(failing), 1000, budget));
  assert.equal(budget.inFlight(), 0);
});

test('NOEMA_BODY_BUDGET_BYTES: 1 GiB unless a whole number of bytes', () => {
  assert.equal(DEFAULT_BODY_BUDGET, 1024 * MiB);
  assert.equal(bodyBudgetOf({}).max, DEFAULT_BODY_BUDGET);
  assert.equal(bodyBudgetOf({ NOEMA_BODY_BUDGET_BYTES: ' 2147483648 ' }).max, 2 * 1024 * MiB);
  assert.equal(bodyBudgetOf({ NOEMA_BODY_BUDGET_BYTES: '0' }).max, DEFAULT_BODY_BUDGET);
  assert.equal(bodyBudgetOf({ NOEMA_BODY_BUDGET_BYTES: '1e9' }).max, DEFAULT_BODY_BUDGET);
});
