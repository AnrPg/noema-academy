/** The runner of server languages (server.ts) over a fake code.run_server: which languages go there, the job it sends, the
    phases' times, a compile error with its line, the limits, cut output, no connection, not signed in, too many runs, the runner
    not reachable, the output tests (one run per distinct input, exit codes), Stop; and the status line's words (server-line.ts
    serverVerdict) for each. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RUN_LANGUAGES, SERVER_LANGUAGES_READY } from '../../contracts/code-runner.ts';
import { blockedBy, createServerRunner, isServerLanguage, runResultOf, serverLimits } from './server.ts';
import { serverVerdict } from './server-line.ts';
import type { CodeJob, ServerCall, ServerRun } from './types.ts';

const job = (o: Partial<CodeJob> = {}): CodeJob => ({
  mode: 'run',
  language: 'go',
  files: { 'main.go': 'package main', 'data.txt': 'x' },
  entry: 'main.go',
  stdin: '',
  setup: '',
  sqlSetup: '',
  tests: [],
  timeMs: 5000,
  ...o,
});
const RES = (o: object = {}) => ({
  phase: 'run',
  exitCode: 0,
  stdout: 'Hello 1\n',
  stderr: '',
  truncated: false,
  timedOut: false,
  oom: false,
  wallMs: 900,
  compileMs: 800,
  runMs: 40,
  ...o,
});
/** a clock the fake call moves: each call takes `took` ms */
function fake(answer: (input: Readonly<Record<string, unknown>>, n: number) => unknown, took = 1140) {
  let t = 0;
  const calls: Readonly<Record<string, unknown>>[] = [];
  const call: ServerCall = input => {
    calls.push(input);
    t += took;
    const a = answer(input, calls.length);
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  return { call, calls, now: () => t };
}
/** the run's server part, there */
function srv(s: ServerRun | undefined): ServerRun {
  assert.ok(s, 'a server run');
  return s;
}
const noema = (code: string, params: object = {}) => Object.assign(new Error(code), { code, params });
const words = (k: string, v?: Record<string, string | number>): string => (k.split('.').pop() ?? '') + (v ? ' ' + JSON.stringify(v) : '');
const num = (n: number): string => String(n);

test('the server languages are the table’s with an image: no browser language, none without an image', () => {
  for (const id of SERVER_LANGUAGES_READY) assert.ok(isServerLanguage(id), id);
  for (const id of ['python', 'javascript', 'typescript', 'sql', 'csharp', 'kotlin', 'python-ml', 'cobol'])
    assert.equal(isServerLanguage(id), false, id);
  for (const id of SERVER_LANGUAGES_READY) assert.equal(RUN_LANGUAGES.find(l => l.id === id)?.where, 'server', id);
  // the list and the images (cloud/runner/images/<image>/Dockerfile) agree: a server language is offered exactly when its image is built
  for (const l of RUN_LANGUAGES.filter(x => x.where === 'server'))
    assert.equal(
      existsSync(new URL(`../../../cloud/runner/images/${l.image ?? ''}/Dockerfile`, import.meta.url)),
      SERVER_LANGUAGES_READY.includes(l.id),
      l.id,
    );
  assert.deepEqual(serverLimits('java'), { wallMs: 10_000, compileMs: 30_000, memoryMb: 512, outputKb: 64 });
});

test('a Run: code.run_server with files as [{path, text}], the entry and the input; the phases’ times from the answer', async () => {
  const f = fake(() => RES());
  const r = await createServerRunner({ call: f.call, now: f.now, activityId: 'loops' }).run(job({ stdin: '3\n' }));
  assert.deepEqual(f.calls[0], {
    language: 'go',
    files: [
      { path: 'main.go', text: 'package main' },
      { path: 'data.txt', text: 'x' },
    ],
    entry: 'main.go',
    stdin: '3\n',
    activityId: 'loops',
  });
  assert.equal(r.stdout, 'Hello 1\n');
  assert.equal(r.error, undefined);
  const s = srv(r.server);
  assert.equal(s.queuedMs, 300, 'queued = the whole wait less compile and run');
  assert.equal(s.compileMs, 800);
  assert.equal(s.runMs, 40);
  const v = serverVerdict(s, words, num);
  assert.equal(v.tone, 'ok');
  assert.equal(v.text, 'done');
  assert.match(v.detail, /"s":"0.04"/);
  assert.match(v.tip, /^doneTip .*"q":"0.3".*"c":"0.8".*"r":"0.04"/);
});

test('a browser language is not sent', async () => {
  const f = fake(() => RES());
  const r = await createServerRunner({ call: f.call, now: f.now }).run(job({ language: 'python', entry: 'main.py' }));
  assert.equal(r.fail, 'unavailable');
  assert.equal(f.calls.length, 0);
});

test('a compile error: the line from the compiler’s message, as the port’s error (it marks the editor)', async () => {
  const f = fake(() =>
    RES({
      phase: 'compile',
      exitCode: 1,
      stdout: '',
      stderr: '# command-line-arguments\n./main.go:7:13: undefined: fmt.Prinln\n',
      runMs: 0,
    }),
  );
  const r = await createServerRunner({ call: f.call, now: f.now }).run(job());
  assert.deepEqual(r.error, { type: 'CompileError', message: 'undefined: fmt.Prinln', line: 7, file: 'main.go' });
  assert.equal(r.server?.compile?.line, 7);
  const v = serverVerdict(srv(r.server), words, num);
  assert.equal(v.tone, 'bad');
  assert.equal(v.line, 7);
  assert.equal(v.text, 'compile {"line":"7"}');
  const other = await createServerRunner({
    call: fake(() => RES({ phase: 'compile', exitCode: 2, stderr: 'something odd' })).call,
    now: f.now,
  }).run(job());
  assert.equal(other.error?.line, undefined, 'a message in another format: no line');
  assert.equal(serverVerdict(srv(other.server), words, num).text, 'compileNoLine');
});

test('the limits: time (run and compile), memory, output cut; a non-zero exit; killed', async () => {
  const run = async (o: object) => {
    const r = await createServerRunner({ call: fake(() => RES(o)).call, now: () => 0 }).run(job({ language: 'java', entry: 'Main.java' }));
    return serverVerdict(srv(r.server), words, num);
  };
  assert.equal((await run({ timedOut: true, exitCode: null })).text, 'time {"s":"10"}');
  assert.equal((await run({ phase: 'compile', timedOut: true, exitCode: null })).text, 'compileTime {"s":"30"}');
  assert.equal((await run({ oom: true, exitCode: null })).text, 'memory {"mb":"512"}', 'Java’s own limit');
  const cut = await run({ truncated: true });
  assert.equal(cut.text, 'cut {"kb":"64"}');
  assert.equal(cut.tone, 'warn');
  assert.equal((await run({ exitCode: 3 })).text, 'exited {"code":3}');
  assert.equal((await run({ exitCode: null, signal: 'SIGKILL' })).text, 'killed {"signal":"SIGKILL"}');
});

test('no run: offline (the device says so, no API here, no answer), not signed in, too many runs, the runner not reachable', async () => {
  const off = fake(() => RES());
  const r1 = await createServerRunner({ call: off.call, now: off.now, online: () => false }).run(job());
  assert.equal(r1.server?.blocked, 'offline');
  assert.equal(r1.fail, 'server-offline');
  assert.equal(off.calls.length, 0, 'offline: nothing sent');
  assert.equal((await createServerRunner({ call: null, now: () => 0 }).run(job())).server?.blocked, 'offline');
  const answer = async (e: Error) => (await createServerRunner({ call: fake(() => e).call, now: () => 0 }).run(job())).server;
  assert.equal((await answer(noema('dependency.unavailable')))?.blocked, 'offline');
  assert.equal((await answer(noema('runner.unavailable', { language: 'go' })))?.blocked, 'unavailable');
  assert.equal((await answer(noema('auth.not_signed_in')))?.blocked, 'signin');
  const rate = await answer(noema('rate.limited', { retryAfterMs: 95_000 }));
  assert.equal(rate?.blocked, 'rate');
  assert.equal(serverVerdict(srv(rate), words, num).text, 'rate {"n":"2"}');
  assert.equal(serverVerdict({ ...srv(rate), retryAfterMs: 3000 }, words, num).text, 'rateBusy');
  assert.equal(serverVerdict(srv(await answer(noema('dependency.unavailable'))), words, num).text, 'offline {"language":"Go"}');
  assert.equal(blockedBy(noema('input.invalid')), null);
  const odd = await createServerRunner({ call: fake(() => noema('input.invalid')).call, now: () => 0 }).run(job());
  assert.equal(odd.fail, 'server', 'another refusal: the run cannot be done (no server line)');
  assert.equal(runResultOf({ phase: 'x' }), null);
});

test('the tests: output tests, one run per distinct input, the exit code when a test asks for it', async () => {
  const f = fake(input => (input.stdin === '2\n' ? RES({ stdout: '4\n' }) : RES({ stdout: '0\n', exitCode: 1 })));
  const r = await createServerRunner({ call: f.call, now: f.now }).run(
    job({
      mode: 'test',
      tests: [
        { stdin: '2\n', output: '4' },
        { stdin: '2\n', output: '4', exitCode: 0 },
        { output: '0' },
        { output: '0', exitCode: 0 },
        { exitCode: 1 },
      ],
    }),
  );
  assert.equal(f.calls.length, 2, 'two distinct inputs: two runs');
  assert.deepEqual(
    r.tests?.map(t => t.ok),
    [true, true, true, false, true],
  );
  assert.equal(r.server?.exitCode, 1, 'the line tells the first run that did not end well');
});

test('the tests: a compile error ends them at the first run; a limit fails the test', async () => {
  const f = fake(() => RES({ phase: 'compile', exitCode: 1, stdout: '', stderr: 'Main.java:3: error: oops' }));
  const r = await createServerRunner({ call: f.call, now: f.now }).run(
    job({
      mode: 'test',
      language: 'java',
      entry: 'Main.java',
      tests: [
        { stdin: 'a', output: 'x' },
        { stdin: 'b', output: 'y' },
      ],
    }),
  );
  assert.equal(f.calls.length, 1);
  assert.ok(r.tests?.every(t => !t.ok && t.error?.type === 'CompileError' && t.error.line === 3));
  assert.match(r.stderr, /oops/);
  const slow = await createServerRunner({ call: fake(() => RES({ timedOut: true, exitCode: null })).call, now: () => 0 }).run(
    job({ mode: 'test', tests: [{ output: 'x' }] }),
  );
  assert.deepEqual(slow.tests?.[0]?.error, { type: 'RunLimit', message: 'time' });
});

test('Stop: the run answers stopped at once, and its late answer is dropped', async () => {
  let release: (v: unknown) => void = () => undefined;
  const call: ServerCall = () =>
    new Promise(r => {
      release = r;
    });
  const runner = createServerRunner({ call, now: () => 0 });
  const p = runner.run(job());
  runner.stop?.();
  assert.equal((await p).fail, 'stopped');
  release(RES());
  const again = createServerRunner({ call: fake(() => RES()).call, now: () => 0 });
  assert.equal((await again.run(job())).fail, undefined);
});
