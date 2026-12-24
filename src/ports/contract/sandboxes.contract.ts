/// <reference types="node" />
/**
 * The Sandboxes contract (docs/adr/072). `make()` gives Sandboxes and an image whose entry runs the job's `main.sh` with sh
 * (the test image of tests/runner_docker.js on Docker; the scripted fakes elsewhere, which answer SANDBOX_PROGRAMS through
 * `scripted`). Every adapter passes it: memory always, Kubernetes against its fake API, Docker when a daemon answers and
 * the test image is built (tests/runner_docker.js).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SandboxSpec, Sandboxes } from '../sandboxes.ts';

export interface SandboxHarness {
  readonly sandboxes: Sandboxes;
  readonly image: string;
  /** an image no one has */
  readonly missingImage: string;
  readonly now: () => number;
}

/** the programs the contract runs (main.sh), and what a scripted fake answers for each */
export const SANDBOX_PROGRAMS = {
  hello: { sh: 'echo hello; echo oops >&2', run: { exitCode: 0, stdout: 'hello\n', stderr: 'oops\n' } },
  stdin: { sh: 'read line; echo "got:$line"', run: { exitCode: 0, stdout: 'got:abc\n', stderr: '' } },
  exit3: { sh: 'echo bye; exit 3', run: { exitCode: 3, stdout: 'bye\n', stderr: '' } },
  forever: { sh: 'while :; do :; done', run: { hang: true } },
  noisy: {
    sh: 'i=0; while [ $i -lt 4000 ]; do echo 0123456789012345678901234567890123456789; i=$((i+1)); done',
    run: { exitCode: 0, stdout: '0123456789012345678901234567890123456789\n'.repeat(4000), stderr: '' },
  },
} as const;

/** what a scripted fake does for a spec: the contract's program by its main.sh, or a failure */
export function scripted(spec: SandboxSpec): {
  readonly exitCode?: number;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly hang?: boolean;
} {
  const sh = spec.files['main.sh'];
  for (const p of Object.values(SANDBOX_PROGRAMS)) if (p.sh === sh) return p.run;
  return { exitCode: 127, stderr: 'not a program of the contract\n' };
}

let n = 0;
const id = (what: string): string => `ct-${what}-${String(Date.now() % 100000)}-${String(++n)}`;
const spec = (h: SandboxHarness, what: string, sh: string, extra: Partial<SandboxSpec> = {}): SandboxSpec => ({
  id: id(what),
  image: h.image,
  files: { 'main.sh': sh, '.stdin': '', '.args': '[]', '.entry': 'main.sh' },
  // the image's own time limit stays out of the way: the adapter's deadline is under test
  env: { NOEMA_RUN_TIMEOUT_S: '30', NOEMA_RUN_MS: '30000' },
  limits: { cpus: 1, memoryMb: 128, pids: 64, workMb: 16 },
  deadlineAt: h.now() + 60_000,
  ...extra,
});

export function sandboxesContract(
  name: string,
  make: () => SandboxHarness | Promise<SandboxHarness>,
  o: { readonly timeoutMs?: number } = {},
): void {
  const timeout = o.timeoutMs ?? 30_000;
  describe(`Sandboxes contract: ${name}`, () => {
    test('a run: its exit, stdout and stderr apart (or merged, said so), stderr’s tail; then removed', { timeout }, async () => {
      const h = await make();
      const s = spec(h, 'hello', SANDBOX_PROGRAMS.hello.sh);
      try {
        const started = await h.sandboxes.start(s);
        assert.ok(started.ok, started.ok ? '' : started.error.message);
        assert.equal(started.value.id, s.id);
        const exit = await h.sandboxes.wait(s.id, h.now() + 20_000);
        assert.ok(exit.ok, exit.ok ? '' : exit.error.message);
        assert.equal(exit.value.exitCode, 0);
        assert.equal(exit.value.timedOut, false);
        assert.equal(exit.value.oom, false);
        const logs = await h.sandboxes.logs(s.id, { maxBytes: 4096 });
        assert.ok(logs.ok);
        assert.equal(logs.value.truncated, false);
        if (logs.value.merged) {
          assert.match(logs.value.stdout, /hello/);
          assert.match(logs.value.stdout, /oops/);
          assert.equal(logs.value.stderr, '');
        } else {
          assert.match(logs.value.stdout, /^hello\n/);
          assert.match(logs.value.stderr, /^oops\n/);
          assert.doesNotMatch(logs.value.stdout, /oops/);
        }
        assert.match(logs.value.stderrTail, /oops/);
      } finally {
        assert.ok((await h.sandboxes.remove(s.id)).ok);
      }
      const left = await h.sandboxes.list();
      assert.ok(left.ok);
      assert.ok(!left.value.some(b => b.id === s.id), 'removed');
    });

    test('stdin from /in/.stdin, and the exit code of the program', { timeout }, async () => {
      const h = await make();
      const a = spec(h, 'stdin', SANDBOX_PROGRAMS.stdin.sh);
      const b = spec(h, 'exit', SANDBOX_PROGRAMS.exit3.sh);
      try {
        assert.ok((await h.sandboxes.start({ ...a, files: { ...a.files, '.stdin': 'abc\n' } })).ok);
        assert.ok((await h.sandboxes.start(b)).ok);
        const ea = await h.sandboxes.wait(a.id, h.now() + 20_000);
        const eb = await h.sandboxes.wait(b.id, h.now() + 20_000);
        assert.ok(ea.ok && eb.ok);
        assert.equal(ea.value.exitCode, 0);
        assert.equal(eb.value.exitCode, 3);
        const la = await h.sandboxes.logs(a.id, { maxBytes: 4096 });
        assert.ok(la.ok);
        assert.match(la.value.stdout, /got:abc/);
      } finally {
        await h.sandboxes.remove(a.id);
        await h.sandboxes.remove(b.id);
      }
    });

    test('a program that never ends is killed at `until` and answers timedOut', { timeout }, async () => {
      const h = await make();
      const s = spec(h, 'forever', SANDBOX_PROGRAMS.forever.sh);
      try {
        assert.ok((await h.sandboxes.start(s)).ok);
        const t0 = h.now();
        const exit = await h.sandboxes.wait(s.id, t0 + 1500);
        assert.ok(exit.ok, exit.ok ? '' : exit.error.message);
        assert.equal(exit.value.timedOut, true);
        assert.ok(exit.value.endedAt - t0 < 15_000, 'killed soon after its time');
      } finally {
        assert.ok((await h.sandboxes.remove(s.id)).ok);
      }
    });

    test('output is cut at maxBytes and says so', { timeout }, async () => {
      const h = await make();
      const s = spec(h, 'noisy', SANDBOX_PROGRAMS.noisy.sh);
      try {
        assert.ok((await h.sandboxes.start(s)).ok);
        assert.ok((await h.sandboxes.wait(s.id, h.now() + 20_000)).ok);
        const logs = await h.sandboxes.logs(s.id, { maxBytes: 1000 });
        assert.ok(logs.ok);
        assert.equal(logs.value.truncated, true);
        assert.ok(new TextEncoder().encode(logs.value.stdout).length <= 1000);
        assert.ok(logs.value.stdout.startsWith('0123456789'));
      } finally {
        await h.sandboxes.remove(s.id);
      }
    });

    test('list shows the runner’s sandboxes with their deadline; remove is idempotent', { timeout }, async () => {
      const h = await make();
      const s = spec(h, 'list', SANDBOX_PROGRAMS.hello.sh, { deadlineAt: 1_700_000_000_000 });
      assert.ok((await h.sandboxes.start(s)).ok);
      const all = await h.sandboxes.list();
      assert.ok(all.ok);
      assert.deepEqual(
        all.value.find(b => b.id === s.id),
        { id: s.id, deadlineAt: 1_700_000_000_000 },
      );
      assert.ok((await h.sandboxes.remove(s.id)).ok);
      assert.ok((await h.sandboxes.remove(s.id)).ok, 'removing one that is gone is fine');
      const after = await h.sandboxes.list();
      assert.ok(after.ok && !after.value.some(b => b.id === s.id));
    });

    test('an image no one has: start or wait fails with sandbox.failed, and remove still cleans up', { timeout }, async () => {
      const h = await make();
      const s = spec(h, 'noimage', SANDBOX_PROGRAMS.hello.sh, { image: h.missingImage });
      const started = await h.sandboxes.start(s);
      const failed = started.ok ? await h.sandboxes.wait(s.id, h.now() + 10_000) : started;
      assert.ok(!failed.ok, 'a run of a missing image fails');
      assert.equal(failed.error.code, 'sandbox.failed');
      assert.ok((await h.sandboxes.remove(s.id)).ok);
    });
  });
}
