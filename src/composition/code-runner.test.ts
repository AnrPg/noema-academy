/// <reference types="node" />
/** The runner's use case over memory sandboxes: the job checked, the spec's files and limits, the result line read and
    stripped, timeouts and memory, cut output, always removed, the slots and the queue, the sweeper. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../kernel/errors.ts';
import { RUN_LANGUAGES, splitResultLine } from '../contracts/code-runner.ts';
import { CODE_LANGS } from '../features/content/domain/activities/code.ts';
import { memorySandboxes, type ScriptedRun } from '../adapters/sandboxes/memory.ts';
import type { SandboxSpec, Sandboxes } from '../ports/sandboxes.ts';
import { checkJob } from '../features/code-runner/application/job.ts';
import { createCodeRunner, SWEEP_AFTER_MS } from '../features/code-runner/application/run.ts';

const line = (o: object): string => `\nNOEMA-RESULT ${JSON.stringify(o)}\n`;
const RUN = (exitCode = 0, runMs = 12, compileMs = 300) => line({ phase: 'run', exitCode, compileMs, runMs });

function setup(
  script: (spec: SandboxSpec) => ScriptedRun | NoemaError,
  o: { maxRuns?: number; queue?: number; sandboxes?: Sandboxes } = {},
) {
  let t = 1_000_000;
  let n = 0;
  const now = (): number => t;
  const sb = memorySandboxes({ script, now });
  const runner = createCodeRunner({
    sandboxes: o.sandboxes ?? sb,
    imageOf: l => `img/${l.image ?? l.id}:1`,
    now,
    newId: () => `r${String(++n)}`,
    ...(o.maxRuns ? { maxRuns: o.maxRuns } : {}),
    ...(o.queue !== undefined ? { queue: o.queue } : {}),
  });
  return { runner, sb, tick: (ms: number) => (t += ms) };
}
const GO = { language: 'go', files: { 'main.go': 'package main' } };

test('the browser languages of the table are exactly code@1’s (one source of truth)', () => {
  assert.deepEqual(
    RUN_LANGUAGES.filter(l => l.where === 'browser')
      .map(l => l.id)
      .sort(),
    Object.keys(CODE_LANGS).sort(),
  );
  for (const l of RUN_LANGUAGES.filter(x => x.where === 'server')) assert.ok(l.image && l.entry && l.exts?.length, l.id);
});

test('a job is checked: server languages only, safe paths, an entry, sizes', () => {
  assert.equal(checkJob({ language: 'python', files: { 'a.py': '' } }).ok, false);
  const c = checkJob({ language: 'cobol', files: { a: '' } });
  assert.ok(!c.ok && c.error.code === 'input.invalid');
  for (const bad of ['../x.go', '/abs.go', '.stdin', 'a/../b.go', 'a//b.go'])
    assert.equal(checkJob({ language: 'go', files: { [bad]: '', 'main.go': '' } }).ok, false, bad);
  const entry = checkJob({ language: 'go', files: { 'x.go': 'package main', 'data.txt': '' } });
  assert.ok(entry.ok && entry.value.entry === 'x.go', 'the only code file is the entry');
  assert.equal(checkJob({ language: 'go', files: { 'a.go': '', 'b.go': '' } }).ok, false, 'which one?');
  const big = checkJob({ language: 'go', files: { 'main.go': 'x'.repeat(901 * 1024) } });
  assert.ok(!big.ok && big.error.code === 'input.constraint' && big.error.params['rule'] === 'runner.size');
  const lim = checkJob({ ...GO, limits: { wallMs: 999_999, memoryMb: 64 } });
  assert.ok(lim.ok && lim.value.limits.wallMs === 10_000 && lim.value.limits.memoryMb === 64, 'lowered, never raised');
  const java = checkJob({ language: 'java', files: { 'Main.java': '' } });
  assert.ok(java.ok && java.value.limits.memoryMb === 512, 'the language’s own limit');
});

test('a run: the spec carries the files at /in with .stdin, .args, .entry and the limits; the result line is stripped', async () => {
  const { runner, sb } = setup(() => ({ exitCode: 0, stdout: 'hi\n', stderr: 'warn\n' + RUN(0, 12, 300) }));
  const r = await runner.run({ ...GO, stdin: 'in', args: ['a', 'b c'] });
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.deepEqual(r.value, {
    phase: 'run',
    exitCode: 0,
    stdout: 'hi\n',
    stderr: 'warn\n',
    truncated: false,
    timedOut: false,
    oom: false,
    wallMs: 5,
    compileMs: 300,
    runMs: 12,
  });
  const spec = sb.started[0];
  assert.ok(spec);
  assert.equal(spec.image, 'img/go:1');
  assert.deepEqual(spec.files, { 'main.go': 'package main', '.stdin': 'in', '.args': '["a","b c"]', '.entry': 'main.go' });
  assert.deepEqual(spec.limits, { cpus: 1, memoryMb: 256, pids: 64, workMb: 64 });
  assert.equal(spec.env?.['NOEMA_RUN_MS'], '10000');
  assert.equal(spec.deadlineAt, 1_000_000 + 30_000 + 10_000 + 5000);
  assert.deepEqual(sb.alive(), [], 'removed');
});

test('a compile error ends in compile; its exit code is the compiler’s', async () => {
  const { runner } = setup(() => ({
    exitCode: 1,
    stderr: './main.go:1: syntax error\n' + line({ phase: 'compile', exitCode: 1, compileMs: 800, runMs: 0 }),
  }));
  const r = await runner.run(GO);
  assert.ok(r.ok);
  assert.equal(r.value.phase, 'compile');
  assert.equal(r.value.exitCode, 1);
  assert.equal(r.value.stderr, './main.go:1: syntax error\n');
});

test('timeouts: killed at the deadline, or by the image’s own run limit', async () => {
  const hang = setup(() => ({ hang: true }));
  const a = await hang.runner.run(GO);
  assert.ok(a.ok);
  assert.equal(a.value.timedOut, true);
  assert.equal(a.value.exitCode, null);
  assert.equal(a.value.signal, 'SIGKILL');
  const own = setup(() => ({ exitCode: 137, stderr: 'Killed\n' + RUN(137, 10_004) }));
  const b = await own.runner.run(GO);
  assert.ok(b.ok);
  assert.equal(b.value.timedOut, true);
  assert.equal(b.value.exitCode, 137);
});

test('out of memory; no result line means killed', async () => {
  const { runner } = setup(() => ({ oom: true }));
  const r = await runner.run(GO);
  assert.ok(r.ok);
  assert.equal(r.value.oom, true);
  assert.equal(r.value.exitCode, null);
  const quiet = setup(() => ({ exitCode: 0, stdout: 'x' }));
  const q = await quiet.runner.run(GO);
  assert.ok(q.ok);
  assert.equal(q.value.exitCode, null);
  assert.equal(q.value.signal, 'SIGKILL');
});

test('output cut at the language’s output limit; the result line still read from the tail', async () => {
  const { runner } = setup(() => ({ exitCode: 0, stdout: 'y\n'.repeat(40_000), stderr: 'e'.repeat(70_000) + '\n' + RUN() }));
  const r = await runner.run({ ...GO, limits: { outputKb: 1 } });
  assert.ok(r.ok);
  assert.equal(r.value.truncated, true);
  assert.equal(r.value.stdout.length, 1024);
  assert.equal(r.value.stderr.length, 1024);
  assert.equal(r.value.exitCode, 0);
  assert.equal(r.value.runMs, 12);
});

test('merged logs (Kubernetes without split streams): the result line is stripped from stdout', async () => {
  const sb = memorySandboxes({ script: () => ({ exitCode: 0 }), now: () => 0 });
  const merged: Sandboxes = {
    ...sb,
    logs: () =>
      Promise.resolve({
        ok: true as const,
        value: { stdout: 'out\nerr\n' + RUN(), stderr: '', stderrTail: 'err\n' + RUN(), truncated: false, merged: true },
      }),
  };
  const { runner } = setup(() => ({}), { sandboxes: merged });
  const r = await runner.run(GO);
  assert.ok(r.ok);
  assert.equal(r.value.stdout, 'out\nerr\n');
  assert.equal(r.value.stderr, '');
});

test('a failed start is answered and its sandbox still removed', async () => {
  let removed = 0;
  const sb = memorySandboxes({ script: () => new NoemaError('sandbox.failed', 'no such image'), now: () => 0 });
  const counting: Sandboxes = {
    ...sb,
    remove: id => {
      removed++;
      return sb.remove(id);
    },
  };
  const { runner } = setup(() => ({}), { sandboxes: counting });
  const r = await runner.run(GO);
  assert.ok(!r.ok && r.error.code === 'sandbox.failed');
  assert.equal(removed, 1);
});

test('slots and a bounded queue: past both, runner.busy', async () => {
  const gates: (() => void)[] = [];
  const sb = memorySandboxes({ script: () => ({ exitCode: 0, stderr: RUN() }), now: () => 0 });
  const slow: Sandboxes = { ...sb, wait: (id, until) => new Promise(r => gates.push(() => void sb.wait(id, until).then(r))) };
  const { runner } = setup(() => ({}), { sandboxes: slow, maxRuns: 1, queue: 1 });
  const a = runner.run(GO);
  const b = runner.run(GO);
  const c = await runner.run(GO);
  assert.ok(!c.ok && c.error.code === 'runner.busy' && c.error.retryable);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(runner.load(), { running: 1, waiting: 1 });
  gates.shift()?.();
  assert.ok((await a).ok);
  await new Promise(r => setImmediate(r));
  gates.shift()?.();
  assert.ok((await b).ok);
  assert.deepEqual(runner.load(), { running: 0, waiting: 0 });
});

test('the sweeper removes sandboxes 60 s past their deadline, and only those', async () => {
  const { runner, sb, tick } = setup(() => ({ exitCode: 0 }));
  await sb.start({ id: 'old', image: 'i', files: {}, limits: { cpus: 1, memoryMb: 1, pids: 1, workMb: 1 }, deadlineAt: 1_000_000 });
  await sb.start({
    id: 'new',
    image: 'i',
    files: {},
    limits: { cpus: 1, memoryMb: 1, pids: 1, workMb: 1 },
    deadlineAt: 1_000_000 + SWEEP_AFTER_MS,
  });
  tick(SWEEP_AFTER_MS + 1);
  const r = await runner.sweep();
  assert.ok(r.ok && r.value === 1);
  assert.deepEqual(sb.alive(), ['new']);
});

test('the result line: only a well-formed last line counts', () => {
  assert.equal(splitResultLine('x\nNOEMA-RESULT {"phase":"run"}\n').result, null);
  assert.deepEqual(
    splitResultLine('no newline at the end' + RUN()).stderr,
    'no newline at the end',
    'the entry’s newline goes with the line',
  );
  assert.equal(splitResultLine('NOEMA-RESULT nope\n').result, null);
  assert.equal(splitResultLine(RUN() + 'after\n').result, null, 'not the last line');
  const r = splitResultLine('a\n' + RUN(3, 1, 2));
  assert.deepEqual(r, { stderr: 'a\n', result: { phase: 'run', exitCode: 3, compileMs: 2, runMs: 1 } });
});
