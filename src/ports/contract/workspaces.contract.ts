/// <reference types="node" />
/**
 * The Workspaces contract (docs/adr/072 "Phase 4b"). `make()` gives Workspaces and an image of WORKSPACE_IMAGES. Every
 * adapter passes it: memory always, Kubernetes against its fake API (src/adapters/testing/fake-kubernetes.ts), Docker under
 * gVisor when a daemon answers and the workspace image is built (tests/runner_workspace.js sets NOEMA_TEST_WORKSPACE_IMAGE).
 * `real` says the terminal is a real bash (Docker), not a fake that echoes: then the probe is run for real too.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WORKSPACE_BASHRC, parseProbe, probeCommand } from '../../contracts/workspaces.ts';
import type { Workspaces, WorkspaceSpec } from '../workspaces.ts';

export interface WorkspaceHarness {
  readonly workspaces: Workspaces;
  readonly image: string;
  readonly now: () => number;
  readonly real?: boolean;
}

let n = 0;
export const newWorkspaceId = (): string => {
  const s = `${String(Date.now())}${String(++n).padStart(4, '0')}`.replace(/\D/g, '');
  return ('ct' + s).slice(0, 20).padEnd(20, '0');
};
const spec = (h: WorkspaceHarness, files: Record<string, string> = {}): WorkspaceSpec => ({
  id: newWorkspaceId(),
  image: h.image,
  files: { '.noema/bashrc': WORKSPACE_BASHRC, ...files },
  env: { NOEMA_CWD: 'project' },
  limits: { cpus: 1, memoryMb: 256, pids: 128, homeMb: 64 },
  deadlineAt: h.now() + 10 * 60_000,
});

/** what a terminal printed, until `want` shows up or `ms` pass */
async function until(got: { text: string }, want: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (got.text.includes(want)) return true;
    await new Promise(r => setTimeout(r, 25));
  }
  return got.text.includes(want);
}

export function workspacesContract(name: string, make: () => WorkspaceHarness, o: { readonly timeoutMs?: number } = {}): void {
  const timeout = o.timeoutMs ?? 10_000;
  describe(`Workspaces contract: ${name}`, () => {
    test('create, attach: what is typed reaches the shell and its output comes back; resize; list; remove', { timeout }, async () => {
      const h = make();
      const s = spec(h, { 'project/README.md': '# hello\n' });
      const made = await h.workspaces.create(s);
      assert.ok(made.ok, made.ok ? '' : made.error.message);
      const listed = await h.workspaces.list();
      assert.ok(listed.ok && listed.value.some(w => w.id === s.id), 'listed');
      const a = await h.workspaces.attach(s.id, { cols: 80, rows: 24 });
      assert.ok(a.ok, a.ok ? '' : a.error.message);
      const got = { text: '' };
      a.value.onData(b => {
        got.text += Buffer.from(b).toString('utf8');
      });
      a.value.resize(100, 30);
      a.value.write(Buffer.from(h.real ? 'echo "x$((40+2))"\r' : 'echo hi\r'));
      assert.ok(await until(got, h.real ? 'x42' : 'echo hi', 8000), `echoed: ${JSON.stringify(got.text.slice(-300))}`);
      const end = { seen: false };
      a.value.onEnd(() => {
        end.seen = true;
      });
      a.value.write(Buffer.from('exit\r'));
      for (let i = 0; i < 100 && !end.seen; i++) await new Promise(r => setTimeout(r, 30));
      assert.ok(end.seen, 'exit ends the terminal');
      assert.ok((await h.workspaces.remove(s.id)).ok);
      assert.ok((await h.workspaces.remove(s.id)).ok, 'twice is fine');
      const after = await h.workspaces.list();
      assert.ok(after.ok && !after.value.some(w => w.id === s.id), 'gone from the list');
      const late = await h.workspaces.attach(s.id, { cols: 80, rows: 24 });
      assert.ok(!late.ok && late.error.code === 'workspace.closed', 'a removed workspace answers workspace.closed');
    });

    test('exec: the exit code and the output (the probe on a real shell)', { timeout }, async () => {
      const h = make();
      const s = spec(h, { 'project/README.md': '# hello\n' });
      assert.ok((await h.workspaces.create(s)).ok);
      try {
        const nonce = 'abcdef0123456789abcdef0123456789';
        const r = await h.workspaces.exec(s.id, probeCommand(nonce), { timeoutMs: 8000, maxBytes: 512 * 1024 });
        assert.ok(r.ok, r.ok ? '' : r.error.message);
        assert.equal(r.value.exitCode, 0);
        if (h.real) {
          const snap = parseProbe(r.value.stdout, nonce);
          assert.ok(
            snap.files.some(f => f.path === 'project/README.md' && f.type === 'file'),
            JSON.stringify(snap.files),
          );
          const fail = await h.workspaces.exec(s.id, ['/bin/sh', '-c', 'echo out; echo err >&2; exit 3'], {
            timeoutMs: 8000,
            maxBytes: 1024,
          });
          assert.ok(
            fail.ok && fail.value.exitCode === 3 && fail.value.stdout === 'out\n' && fail.value.stderr === 'err\n',
            JSON.stringify(fail),
          );
          const slow = await h.workspaces.exec(s.id, ['/bin/sh', '-c', 'sleep 30'], { timeoutMs: 500, maxBytes: 1024 });
          assert.ok(slow.ok && slow.value.timedOut && slow.value.exitCode === null, 'past timeoutMs: timedOut');
        }
      } finally {
        await h.workspaces.remove(s.id);
      }
    });
  });
}
