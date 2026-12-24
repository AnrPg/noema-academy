/// <reference types="node" />
/** code.run_server on the API's bus: the runner through the CodeRunner port, runner.unavailable without one, the job
    checked before any call, one event without the code or its output, a rate and two runs at a time per person; and the
    runner over HTTP with its signature (runner-node.ts): a good signature runs, a wrong or stale one is 401, a replay is
    refused. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ok } from '../kernel/result.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memorySandboxes } from '../adapters/sandboxes/memory.ts';
import { runnerHttp, RUN_PATH } from '../adapters/runner-http/runner-http.ts';
import { replayCache, signRequest, SIGNATURE_HEADER, verifyRequest } from '../adapters/runner-http/signature.ts';
import type { CodeRunner, RunJob, RunResult } from '../ports/code-runner.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleCodeRunOperations } from '../features/code-runner/application/ops.ts';
import { createRunnerService, imageOverrides, imageResolver } from './runner-node.ts';
import { RUN_LANGUAGES } from '../contracts/code-runner.ts';

const T0 = Date.UTC(2026, 11, 24, 9);
const RESULT: RunResult = {
  phase: 'run',
  exitCode: 0,
  stdout: 'hello\n',
  stderr: '',
  truncated: false,
  timedOut: false,
  oom: false,
  wallMs: 900,
  compileMs: 700,
  runMs: 3,
};
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };
const GO = { language: 'go', files: [{ path: 'main.go', text: 'package main\nfunc main() {}\n' }] };

function setup(runner: CodeRunner | null, limit = 30) {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const store = memoryTenancy(outbox);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  handleCodeRunOperations(bus, {
    runner,
    transact: store.transact,
    now: () => T0,
    newId: () => `ev${String(++n)}`,
    limiter: memoryRateLimiter({ name: 'code_runs', limit, windowSec: 600 }, () => T0),
  });
  return { bus, outbox };
}

test('a run: the runner gets the job as path → text; one event with the language and how it ended, never the code', async () => {
  const jobs: RunJob[] = [];
  const { bus, outbox } = setup({ run: job => (jobs.push(job), Promise.resolve(ok(RESULT))) });
  const r = await bus.call<RunResult>('code.run_server', { ...GO, stdin: 'x', activityId: 'go-hello' }, me);
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.deepEqual(r.value.data, RESULT);
  assert.deepEqual(jobs, [{ language: 'go', files: { 'main.go': 'package main\nfunc main() {}\n' }, stdin: 'x' }]);
  const rows = outbox.rows();
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row);
  assert.equal(row.event.type, 'noema.code.CodeRanOnServer.v1');
  assert.deepEqual(row.event.data, {
    language: 'go',
    activityId: 'go-hello',
    phase: 'run',
    exitCode: 0,
    timedOut: false,
    oom: false,
    wallMs: 900,
    bytes: 29,
  });
  assert.doesNotMatch(JSON.stringify(row.event), /package main|stdout/);
});

test('no runner in this deployment: runner.unavailable, in the catalog’s words', async () => {
  const { bus } = setup(null);
  const r = await bus.call('code.run_server', GO, me);
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'runner.unavailable');
  assert.equal(r.error.message, 'Programs in go run on our code server, which cannot be reached right now. Try again in a moment.');
});

test('the job is checked before the runner is called; a browser language is not a server one', async () => {
  let called = 0;
  const { bus } = setup({ run: () => (called++, Promise.resolve(ok(RESULT))) });
  const python = await bus.call('code.run_server', { language: 'python', files: [{ path: 'a.py', text: '' }] }, me);
  assert.ok(!python.ok && python.error.code === 'input.invalid');
  const dup = await bus.call('code.run_server', { language: 'go', files: [GO.files[0], GO.files[0]] }, me);
  assert.ok(!dup.ok && dup.error.code === 'input.invalid');
  const escape = await bus.call('code.run_server', { language: 'go', files: [{ path: '../etc/passwd', text: '' }] }, me);
  assert.ok(!escape.ok && escape.error.code === 'input.invalid');
  assert.equal(called, 0);
});

test('a rate per person, and two runs at a time', async () => {
  const { bus } = setup({ run: () => Promise.resolve(ok(RESULT)) }, 2);
  assert.ok((await bus.call('code.run_server', GO, me)).ok);
  assert.ok((await bus.call('code.run_server', GO, me)).ok);
  const third = await bus.call('code.run_server', GO, me);
  assert.ok(!third.ok && third.error.code === 'rate.limited');
  const gates: (() => void)[] = [];
  const slow = setup({
    run: () =>
      new Promise(r => {
        gates.push(() => {
          r(ok(RESULT));
        });
      }),
  });
  const a = slow.bus.call('code.run_server', GO, me);
  const b = slow.bus.call('code.run_server', GO, me);
  await new Promise(r => setImmediate(r));
  const c = await slow.bus.call('code.run_server', GO, me);
  assert.ok(!c.ok && c.error.code === 'rate.limited');
  for (const g of gates) g();
  assert.ok((await a).ok && (await b).ok);
});

test('images: the table’s name with the prefix and tag, or an override per language', () => {
  const go = RUN_LANGUAGES.find(l => l.id === 'go');
  const cpp = RUN_LANGUAGES.find(l => l.id === 'cpp');
  assert.ok(go && cpp);
  const of = imageResolver({ NOEMA_RUNNER_IMAGES: 'go=noema-run-test:local, bad, rust=$(x)' });
  assert.equal(of(go), 'noema-run-test:local');
  assert.equal(of(cpp), 'ghcr.io/anrpg/noema-run-c-cpp:1');
  assert.deepEqual([...imageOverrides('go=a:1,rust=$(x),=b')], [['go', 'a:1']]);
});

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');

test('the signature: constant-time compare, a 60 s window, each signature once', () => {
  const cache = replayCache();
  const body = '{"a":1}';
  const h = signRequest(SECRET, 'POST', RUN_PATH, body, T0);
  assert.ok(verifyRequest(SECRET, h, { method: 'POST', path: RUN_PATH, body }, T0 + 30_000, cache).ok);
  const again = verifyRequest(SECRET, h, { method: 'POST', path: RUN_PATH, body }, T0 + 31_000, cache);
  assert.ok(!again.ok && again.error.params['why'] === 'replayed');
  const stale = verifyRequest(
    SECRET,
    signRequest(SECRET, 'POST', RUN_PATH, body, T0),
    { method: 'POST', path: RUN_PATH, body },
    T0 + 61_000,
    replayCache(),
  );
  assert.ok(!stale.ok && stale.error.params['why'] === 'stale');
  const other = verifyRequest(SECRET, h, { method: 'POST', path: RUN_PATH, body: '{"a":2}' }, T0, replayCache());
  assert.ok(!other.ok && other.error.params['why'] === 'bad signature', 'another body');
  const wrong = verifyRequest(
    SECRET,
    signRequest(SECRET.replace('k', 'j'), 'POST', RUN_PATH, body, T0),
    { method: 'POST', path: RUN_PATH, body },
    T0,
    replayCache(),
  );
  assert.ok(!wrong.ok && wrong.error.code === 'runner.signature');
});

test('runner-node over HTTP: a signed job runs; a wrong key is 401; a replay is refused; health', async () => {
  const sandboxes = memorySandboxes({
    script: () => ({ exitCode: 0, stdout: 'hi\n', stderr: '\nNOEMA-RESULT {"phase":"run","exitCode":0,"compileMs":5,"runMs":1}\n' }),
    now: Date.now,
  });
  const service = createRunnerService({ NOEMA_RUNNER_SECRET: SECRET }, { sandboxes, log: () => undefined });
  const server = createServer((req, res) => {
    service.handle(req, res);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  const url = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`;
  try {
    const good = await runnerHttp({ url, secret: SECRET, now: Date.now }).run({ language: 'go', files: { 'main.go': 'package main' } });
    assert.ok(good.ok, good.ok ? '' : good.error.message);
    assert.equal(good.value.stdout, 'hi\n');
    assert.equal(good.value.stderr, '');
    assert.deepEqual(sandboxes.alive(), []);
    const bad = await runnerHttp({ url, secret: SECRET.replace('k', 'x'), now: Date.now }).run({
      language: 'go',
      files: { 'main.go': '' },
    });
    assert.ok(!bad.ok && bad.error.code === 'runner.signature' && bad.error.status === 401);
    const body = JSON.stringify({ language: 'go', files: { 'main.go': '' } });
    const headers = { 'content-type': 'application/json', [SIGNATURE_HEADER]: signRequest(SECRET, 'POST', RUN_PATH, body, Date.now()) };
    const first = await fetch(url + RUN_PATH, { method: 'POST', headers, body });
    assert.equal(first.status, 200);
    const replay = await fetch(url + RUN_PATH, { method: 'POST', headers, body });
    assert.equal(replay.status, 401);
    assert.equal(((await replay.json()) as { params: { why: string } }).params.why, 'replayed');
    const health = await fetch(url + '/healthz');
    assert.deepEqual(await health.json(), { ok: true, running: 0, waiting: 0, workspaces: 0 });
    assert.equal((await fetch(url + '/v1/other', { method: 'POST' })).status, 404);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('the runner refuses to start without a long enough secret', () => {
  assert.throws(
    () => createRunnerService({ NOEMA_RUNNER_SECRET: 'short' }, { sandboxes: memorySandboxes({ script: () => ({}), now: Date.now }) }),
    /32 characters/,
  );
});
