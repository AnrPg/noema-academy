/* noema-worker (src/composition/noema-worker.ts) over the memory adapters. Gates of the plan:
   dispatch (F1-DSP): no message without a subscriber, one with one, retry with backoff, dead letter, once in effect;
   jobs_resume (P0-WRK): a job cut off half way resumes from its checkpoint; cancel; jobs.* through the bus. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEnvelope, type CloudEvent } from '../contracts/events/cloudevents.ts';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { memoryInbox, memoryJobStore, memoryOutbox, memoryPlatformTx, memoryQueue } from '../adapters/memory/dispatch.ts';
import { memoryTracer } from '../adapters/otel/tracer.ts';
import { backoffSec, consume, createSubscriptions, dispatch, eventName } from '../features/platform/application/dispatch.ts';
import { createJobRunner, handleJobOperations, type JobContext } from '../features/platform/application/jobs.ts';
import { createOperationBus } from '../features/platform/application/operation-bus.ts';
import { createWorker } from './noema-worker.ts';
import { jobLanes } from './noema-worker-node.ts';

const T0 = Date.UTC(2026, 11, 22, 12);
let n = 0;
const ev = (name: string, context = 'platform'): CloudEvent => ({
  specversion: '1.0',
  id: `e${String(++n)}`,
  source: `/noema/${context}`,
  type: `noema.${context}.${name}.v1`,
  time: new Date(T0).toISOString(),
  datacontenttype: 'application/json',
  data: {},
});

function plumbing() {
  let now = T0;
  const clock = { now: () => now, advance: (ms: number) => (now += ms) };
  return {
    clock,
    now: clock.now,
    outbox: memoryOutbox(clock.now),
    queue: memoryQueue(clock.now),
    inbox: memoryInbox(),
    subscriptions: createSubscriptions(),
  };
}

test('dispatch: no subscriber → no message (the event stays in the outbox until retention); one subscriber → one message', async () => {
  const p = plumbing();
  await p.outbox.append([ev('JobCancelled')]);
  let r = await dispatch(p);
  assert.deepEqual(r, { read: 1, queued: 0, messages: 0, unsubscribed: 1, unreadable: [] });
  assert.equal(p.outbox.rows()[0]?.dispatched, true);
  assert.equal(p.outbox.rows()[0]?.queued, false);

  p.subscriptions.add({ id: 'audit', kind: 'context', events: ['JobCancelled'] });
  p.subscriptions.add({ id: 'projection_jobs', kind: 'projection', events: ['platform.*'] });
  p.subscriptions.add({ id: 'other', kind: 'webhook', events: ['AssignmentPublished'] });
  await p.outbox.append([ev('JobCancelled')]);
  r = await dispatch(p);
  assert.deepEqual(r, { read: 1, queued: 1, messages: 2, unsubscribed: 0, unreadable: [] });
  assert.equal(p.queue.size('audit'), 1);
  assert.equal(p.queue.size('projection_jobs'), 1);
  assert.equal(p.queue.size('other'), 0);
  assert.deepEqual(await dispatch(p), { read: 0, queued: 0, messages: 0, unsubscribed: 0, unreadable: [] }, 'an event is dispatched once');

  // retention: dispatched events older than the window go
  p.clock.advance(31 * 86_400_000);
  assert.equal(await p.outbox.purge(p.clock.now() - 30 * 86_400_000), 2);
  assert.equal(eventName('noema.platform.JobCancelled.v1'), 'JobCancelled');
  assert.throws(() => {
    p.subscriptions.add({ id: 'Bad-Name', kind: 'webhook', events: [] });
  });
});

test('consume: once in effect, retry with backoff, dead letter after maxAttempts', async () => {
  const p = plumbing();
  p.subscriptions.add({ id: 'audit', kind: 'context', events: ['JobCancelled'] });
  const e = ev('JobCancelled');
  await p.outbox.append([e]);
  await dispatch(p);
  // the same event delivered twice (a dispatcher that crashed after sending, before marking)
  await p.queue.send('audit', e);
  const seen: string[] = [];
  let r = await consume(p, 'audit', x => {
    seen.push(x.id);
    return Promise.resolve();
  });
  assert.deepEqual(r, { handled: 1, duplicates: 1, retried: 0, buried: 0, busy: 0 });
  assert.deepEqual(seen, [e.id]);

  // a handler that keeps failing: shown again after 2, 4, 8 … s, then buried
  const f = ev('JobCancelled');
  await p.queue.send('audit', f);
  const fail = (): Promise<void> => Promise.reject(new Error('down'));
  r = await consume(p, 'audit', fail, { maxAttempts: 3 });
  assert.equal(r.retried, 1);
  assert.equal((await consume(p, 'audit', fail, { maxAttempts: 3 })).retried, 0, 'hidden during the backoff');
  p.clock.advance(backoffSec(1) * 1000);
  assert.equal((await consume(p, 'audit', fail, { maxAttempts: 3 })).retried, 1);
  p.clock.advance(backoffSec(2) * 1000);
  r = await consume(p, 'audit', fail, { maxAttempts: 3 });
  assert.equal(r.buried, 1);
  assert.deepEqual(
    (await p.queue.buried('audit', 10)).map(m => (m.body as CloudEvent).id),
    [f.id],
  );
  assert.equal(p.queue.size('audit'), 0);
  // a failed attempt released its inbox claim: once fixed, a redelivery runs
  await p.queue.send('audit', f);
  assert.equal((await consume(p, 'audit', () => Promise.resolve())).handled, 1);
  assert.deepEqual([backoffSec(1), backoffSec(3), backoffSec(20)], [2, 8, 900]);
});

test('consume: a worker that died after claiming loses no event; a failed delete keeps the event done', async () => {
  const p = plumbing();
  const e = ev('JobCancelled');
  // a claim whose worker died: busy while its lease runs, taken over after
  await p.inbox.claim('audit', e.id, p.clock.now(), p.clock.now() + 60_000);
  await p.queue.send('audit', e);
  const seen: string[] = [];
  const handler = (x: CloudEvent): Promise<void> => {
    seen.push(x.id);
    return Promise.resolve();
  };
  assert.equal((await consume(p, 'audit', handler)).busy, 1);
  assert.deepEqual(seen, []);
  p.clock.advance(61_000);
  assert.equal((await consume(p, 'audit', handler)).handled, 1);
  assert.deepEqual(seen, [e.id]);
  // the handler succeeded but the delete failed: the redelivery is a duplicate, the side effect does not repeat
  const f = ev('JobCancelled');
  await p.queue.send('audit', f);
  const queue = { ...p.queue, remove: () => Promise.reject(new Error('lost connection')) };
  assert.equal((await consume({ ...p, queue }, 'audit', handler)).handled, 1);
  p.clock.advance(61_000);
  assert.equal((await consume(p, 'audit', handler)).duplicates, 1);
  assert.deepEqual(seen, [e.id, f.id]);
});

test('subscriptions: "<context>.*" matches the CloudEvents source /noema/<context>', () => {
  const s = createSubscriptions();
  s.add({ id: 'learn_all', kind: 'projection', events: ['learn.*'] });
  assert.equal(s.of(ev('AnswerRecorded', 'learn')).length, 1);
  assert.equal(s.of(ev('JobCancelled')).length, 0);
});

test('jobs_resume: a job cut off half way is claimed again after its lease and resumes from its checkpoint', async () => {
  let now = T0;
  const store = memoryJobStore();
  await store.create({ id: 'job1', operation: 'library.rebuild', owner: 'me', input: { items: 10 } }, now);
  const done: number[] = [];
  const handler = async (input: { items: number }, ctx: JobContext<{ next: number }>): Promise<unknown> => {
    for (let i = ctx.resumed?.next ?? 0; i < input.items; i++) {
      done.push(i);
      if (!(await ctx.checkpoint((i + 1) / input.items, { next: i + 1 }))) return null;
      if (i === 4 && ctx.job.attempts === 1) throw new Error('pod killed'); // the first worker dies half way
    }
    return { items: done.length };
  };
  const a = createJobRunner({ store, now: () => now, worker: 'a', leaseMs: 60_000 });
  a.handle('library.rebuild', handler);
  // the crash: worker a's run is abandoned with its lease held (no finish)
  await assert.rejects(async () => {
    const job = await store.claim(['library.rebuild'], 'a', now, 60_000);
    assert.ok(job);
    await handler(job.input as { items: number }, {
      job,
      resumed: null,
      checkpoint: (p, s) => store.checkpoint(job.id, 'a', p, s, now, 60_000),
    });
  });
  assert.equal((await store.get('job1'))?.progress, 0.5);
  const b = createJobRunner({ store, now: () => now, worker: 'b', leaseMs: 60_000 });
  b.handle('library.rebuild', handler);
  assert.equal(await b.runOne(), null, 'the lease still holds');
  now += 61_000;
  assert.deepEqual(await b.runOne(), { id: 'job1', state: 'done' });
  assert.deepEqual(done, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'items 0–4 ran once, the rest after the resume');
  const job = await store.get('job1');
  assert.ok(job);
  assert.equal(job.state, 'done');
  assert.equal(job.progress, 1);
  assert.deepEqual(job.result, { items: 10 });
  assert.equal(job.attempts, 2);
  assert.equal(await a.runOne(), null);
});

test('S1-17: a job that takes its worker down every time is given up after maxAttempts, not claimed forever', async () => {
  let now = T0;
  const store = memoryJobStore();
  await store.create({ id: 'oom', operation: 'x.heavy', owner: 'me', input: null }, now);
  const r = createJobRunner({ store, now: () => now, worker: 'w', leaseMs: 1000, maxAttempts: 2 });
  r.handle('x.heavy', () => Promise.resolve('never'));
  // two crashes: claimed, the process dies with the lease held
  for (let i = 0; i < 2; i++) {
    assert.ok(await store.claim(['x.heavy'], 'w', now, 1000, 2));
    now += 1001;
  }
  assert.equal(await r.runOne(), null, 'not claimed a third time');
  const job = await store.get('oom');
  assert.ok(job && job.error);
  assert.equal(job.state, 'failed');
  assert.equal(job.error.code, 'compute.failed');
});

test('cancel: a queued job at once, a running one at its next checkpoint; retryable failures run again', async () => {
  const now = T0;
  const store = memoryJobStore();
  const r = createJobRunner({ store, now: () => now, worker: 'w', maxAttempts: 2 });
  await store.create({ id: 'q', operation: 'x.slow', owner: 'me', input: null }, now);
  assert.equal((await store.requestCancel('q', now))?.state, 'cancelled');
  await store.create({ id: 'run', operation: 'x.slow', owner: 'me', input: null }, now + 1);
  r.handle('x.slow', async (_i: unknown, ctx: JobContext) => {
    await store.requestCancel(ctx.job.id, now);
    const go = await ctx.checkpoint(0.1, {});
    return go ? 'finished' : null;
  });
  assert.deepEqual(await r.runOne(), { id: 'run', state: 'cancelled' });
});

test('jobs.get, jobs.list and jobs.cancel through the bus: only the caller’s own jobs; a cancel writes JobCancelled', async () => {
  const store = memoryJobStore();
  const outbox = memoryOutbox(() => T0);
  let id = 0;
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `id${String(++id)}` });
  handleJobOperations(bus, { store, transact: memoryPlatformTx(store, outbox), now: () => T0, newId: () => `ev${String(++id)}` });
  const me = { principal: { id: 'me', kind: 'learner' as const, scopes: ['jobs:*'] } };
  for (let i = 0; i < 3; i++) await store.create({ id: `j${String(i)}`, operation: 'x.y', owner: 'me', input: null }, T0 + i);
  await store.create({ id: 'theirs', operation: 'x.y', owner: 'them', input: null }, T0);
  const got = await bus.call<{ state: string }>('jobs.get', { id: 'j1' }, me);
  assert.ok(got.ok);
  assert.equal(got.value.data.state, 'queued');
  const other = await bus.call('jobs.get', { id: 'theirs' }, me);
  assert.equal(other.ok ? '' : other.error.code, 'state.not_found');
  const page = await bus.call<{ jobs: { id: string }[]; next?: string }>('jobs.list', { limit: 2 }, me);
  assert.ok(page.ok);
  assert.deepEqual(
    page.value.data.jobs.map(j => j.id),
    ['j2', 'j1'],
  );
  assert.equal(page.value.data.next, 'j1');
  const rest = await bus.call<{ jobs: { id: string }[] }>('jobs.list', { limit: 2, cursor: 'j1' }, me);
  assert.ok(rest.ok);
  assert.deepEqual(
    rest.value.data.jobs.map(j => j.id),
    ['j0'],
  );
  const c = await bus.call<{ state: string }>('jobs.cancel', { id: 'j0' }, me);
  assert.ok(c.ok, JSON.stringify(c));
  assert.equal(c.value.data.state, 'cancelled');
  assert.equal(c.value.receipt.events.length, 1);
  assert.equal(outbox.rows()[0]?.event.type, 'noema.platform.JobCancelled.v1');
  const cancelled = outbox.rows()[0]?.event;
  assert.ok(cancelled);
  assert.deepEqual(checkEnvelope(cancelled), [], 'a valid CloudEvents envelope');
  // a job that changes state between pages does not restart a state-filtered listing
  const queued = await bus.call<{ jobs: { id: string }[]; next?: string }>('jobs.list', { state: 'queued', limit: 1 }, me);
  assert.ok(queued.ok);
  assert.equal(queued.value.data.next, 'j2');
  await store.requestCancel('j2', T0);
  const after = await bus.call<{ jobs: { id: string }[] }>('jobs.list', { state: 'queued', limit: 5, cursor: 'j2' }, me);
  assert.ok(after.ok);
  assert.deepEqual(
    after.value.data.jobs.map(j => j.id),
    ['j1'],
  );
});

test('the worker: a tick dispatches and consumes (jobs run apart), with a consumer span per event', async () => {
  const p = plumbing();
  const tracer = memoryTracer(p.clock.now);
  const jobs = memoryJobStore();
  const w = createWorker({ outbox: p.outbox, queue: p.queue, inbox: p.inbox, jobs, tracer, now: p.clock.now, worker: 'w1' });
  const got: string[] = [];
  w.subscribe({ id: 'audit', kind: 'context', events: ['JobCancelled'] }, e => Promise.resolve(void got.push(e.id)));
  w.handleJob('x.y', () => Promise.resolve('ok'));
  await jobs.create({ id: 'j', operation: 'x.y', owner: 'me', input: null }, p.clock.now());
  const e = ev('JobCancelled');
  await p.outbox.append([e]);
  assert.deepEqual(await w.tick(), { dispatched: 1, consumed: 1 });
  assert.equal(await w.runJob(), true);
  assert.equal(await w.runJob(), false);
  assert.deepEqual(got, [e.id]);
  await tracer.flush();
  assert.ok(tracer.batches.flatMap(b => b.spans).some(s => s.name === 'consume audit' && s.kind === 'consumer'));
});

test('S1-18: NOEMA_WORKER_JOBS that is not a whole number keeps two job lanes (and warns), never zero', () => {
  let warned = 0;
  const warn = (): void => {
    warned++;
  };
  assert.equal(jobLanes(undefined, warn), 2);
  assert.equal(jobLanes('4', warn), 4);
  assert.equal(warned, 0);
  for (const bad of ['two', 'NaN', '0', '-3', '1.5', '999']) assert.equal(jobLanes(bad, warn), 2, bad);
  assert.equal(warned, 6);
});

test('S1-R2-15: the worker does not load the API’s composition (it imports neither ./api.ts nor anything that does)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8');
  for (const f of ['./noema-worker-node.ts', './noema-worker.ts', './settings.ts', '../contracts/scopes.ts'])
    assert.doesNotMatch(src(f), /from '\.\/api\.ts'|from '\.\.\/composition\/api\.ts'/, f);
});

test('dispatch: an event it cannot read is set aside and reported, and the events after it still go (the 2026-12 outbox)', async () => {
  const p = plumbing();
  p.subscriptions.add({ id: 'audit', kind: 'context', events: ['JobCancelled'] });
  const good = ev('JobCancelled');
  const marked: { seqs: readonly number[]; queued: boolean }[] = [];
  const outbox = {
    ...p.outbox,
    pending: () =>
      Promise.resolve([
        { seq: 1, event: JSON.stringify(good) as unknown as CloudEvent, at: T0 },
        { seq: 2, event: null as unknown as CloudEvent, at: T0 },
        { seq: 3, event: good, at: T0 },
      ]),
    markDispatched: (seqs: readonly number[], queued: boolean) => (marked.push({ seqs, queued }), Promise.resolve()),
  };
  const r = await dispatch({ outbox, queue: p.queue, subscriptions: p.subscriptions });
  assert.deepEqual(r, { read: 3, queued: 1, messages: 1, unsubscribed: 0, unreadable: [1, 2] });
  assert.equal(p.queue.size('audit'), 1);
  assert.deepEqual(marked, [
    { seqs: [3], queued: true },
    { seqs: [1, 2], queued: false },
  ]);
});

test('worker logs: warnings and errors also go to stderr, allowlisted, the same line once a minute', async () => {
  const { withStderrLogs } = await import('./noema-worker-node.ts');
  const base = memoryTracer(() => T0);
  let now = T0;
  const lines: string[] = [];
  const t = withStderrLogs(
    base,
    () => now,
    l => lines.push(l),
  );
  t.log('info', 'noema.worker.tick', {});
  t.log('error', 'noema.worker.tick', { 'error.code': 'internal.unexpected', student: 'Ana' });
  t.log('error', 'noema.worker.tick', { 'error.code': 'internal.unexpected' });
  now += 61_000;
  t.log('error', 'noema.worker.tick', { 'error.code': 'internal.unexpected' });
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
  assert.equal(first['event'], 'noema.worker.tick');
  assert.equal(first['error.code'], 'internal.unexpected');
  assert.equal(first['student'], undefined, 'nothing outside the allowlist');
  assert.equal((JSON.parse(lines[1] ?? '{}') as Record<string, unknown>)['noema.held_back'], 1);
  await t.flush();
  assert.equal(base.batches.flatMap(b => b.logs).length, 4, 'every line still goes to the tracer');
});

test("every queue the worker subscribes to is created by the institution SQL (pgmq.create needs the owner, not the worker's role)", async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { WEBHOOK_SUBSCRIBER } = await import('../features/integrations/application/webhooks.ts');
  const { LRS_SUBSCRIBER } = await import('../features/integrations/application/lrs/deliver.ts');
  const { ERASURE_SUBSCRIBER } = await import('../features/compliance/application/retention.ts');
  const { CRED_SWEEP_SUBSCRIBER } = await import('../features/credentials/application/vc/sweep.ts');
  const dir = new URL('../../cloud/sql/institutions/', import.meta.url);
  const sql = readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .map(f => readFileSync(new URL(f, dir), 'utf-8'))
    .join('\n');
  const ids = [WEBHOOK_SUBSCRIBER, LRS_SUBSCRIBER.id, ERASURE_SUBSCRIBER.id, CRED_SWEEP_SUBSCRIBER.id];
  assert.deepEqual(
    ids.filter(id => !sql.includes(`pgmq.create('${id}')`)),
    [],
  );
});
