/// <reference types="node" />
/**
 * The Workspaces contract (docs/adr/072 "Phase 4b"). `make()` gives Workspaces and an image of WORKSPACE_IMAGES. Every
 * adapter passes it: memory always, Kubernetes against its fake API (src/adapters/testing/fake-kubernetes.ts), Docker under
 * gVisor when a daemon answers and the workspace image is built (tests/runner_workspace.js sets NOEMA_TEST_WORKSPACE_IMAGE).
 * `real` says the terminal is a real bash (Docker), not a fake that echoes: then the probe is run for real too.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { WORKSPACE_BASHRC, parseProbe, probeCommand } from '../../contracts/workspaces.ts';
import type { Workspaces, WorkspaceSpec } from '../workspaces.ts';

export interface WorkspaceHarness {
  readonly workspaces: Workspaces;
  readonly image: string;
  readonly now: () => number;
  readonly real?: boolean;
  /** what a tunnel is tested with: these bytes to this port bring back an answer that holds `want` (default: an echo,
      the fakes'; a real sandbox needs a server on its loopback: tests/runner_desktop.js) */
  readonly tunnel?: { readonly port: number; readonly send: string; readonly want: string } | null;
  /** more of the spec (a desktop image: its main process and ready file) */
  readonly spec?: Partial<Pick<WorkspaceSpec, 'command' | 'readyPath' | 'network' | 'shmMb' | 'limits'>>;
  /** the files under the workspace's home now (path → sha256 in hex, without the runner's .noema): what upload wrote, and
      that a refused upload left nothing behind */
  readonly files: (id: string) => Promise<Readonly<Record<string, string>>>;
  /** the largest upload tested (default 32 MB, WORKSPACE_LIM.blobBytes) */
  readonly uploadBytes?: number;
}

/** the files of a real workspace's home: path → sha256 (an exec of find and sha256sum) */
export async function homeFiles(w: Workspaces, id: string): Promise<Readonly<Record<string, string>>> {
  const r = await w.exec(id, ['/bin/sh', '-c', 'cd "$HOME" && find . -path ./.noema -prune -o -type f -print0 | xargs -0 -r sha256sum'], {
    timeoutMs: 20_000,
    maxBytes: 256 * 1024,
  });
  if (!r.ok) throw new Error(r.error.message);
  const out: Record<string, string> = {};
  for (const line of r.value.stdout.split('\n')) {
    const m = /^([0-9a-f]{64})  \.\/(.+)$/.exec(line);
    if (m?.[1] && m[2]) out[m[2]] = m[1];
  }
  return out;
}

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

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
  ...(h.spec ?? {}),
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

    test('flow control: a paused terminal gives nothing until it is resumed, then what it held (review R1)', { timeout }, async () => {
      const h = make();
      const s = spec(h);
      assert.ok((await h.workspaces.create(s)).ok);
      try {
        const a = await h.workspaces.attach(s.id, { cols: 80, rows: 24 });
        assert.ok(a.ok, a.ok ? '' : a.error.message);
        const got = { text: '' };
        a.value.onData(b => {
          got.text += Buffer.from(b).toString('utf8');
        });
        a.value.onDrain(() => undefined);
        // a first command answered, so the shell is there
        a.value.write(Buffer.from(h.real ? 'echo "r$((1+1))s"\r' : 'echo ready\r'));
        assert.ok(await until(got, h.real ? 'r2s' : 'echo ready', 8000), `ready: ${JSON.stringify(got.text.slice(-200))}`);
        a.value.pause();
        await new Promise(r => setTimeout(r, 200));
        const before = got.text.length;
        assert.equal(typeof a.value.write(Buffer.from(h.real ? 'echo "p$((40+3))q"\r' : 'echo paused\r')), 'boolean');
        await new Promise(r => setTimeout(r, 700));
        assert.equal(got.text.length, before, `nothing while paused: ${JSON.stringify(got.text.slice(before, before + 200))}`);
        a.value.resume();
        assert.ok(await until(got, h.real ? 'p43q' : 'echo paused', 8000), `after resume: ${JSON.stringify(got.text.slice(-300))}`);
        a.value.close();
      } finally {
        await h.workspaces.remove(s.id);
      }
    });

    test(
      'tunnel: bytes to a port of the sandbox’s loopback and back; a removed workspace answers workspace.closed',
      { timeout },
      async () => {
        const h = make();
        const t = h.tunnel === undefined ? { port: 6901, send: 'ping\n', want: 'ping' } : h.tunnel;
        if (!t) return;
        const s = spec(h);
        assert.ok((await h.workspaces.create(s)).ok);
        try {
          const tun = await h.workspaces.tunnel(s.id, t.port);
          assert.ok(tun.ok, tun.ok ? '' : tun.error.message);
          const got = { text: '' };
          tun.value.onData(b => {
            got.text += Buffer.from(b).toString('latin1');
          });
          tun.value.write(Buffer.from(t.send, 'latin1'));
          assert.ok(await until(got, t.want, 8000), `answered: ${JSON.stringify(got.text.slice(0, 300))}`);
          const end = { seen: false };
          tun.value.onEnd(() => {
            end.seen = true;
          });
          tun.value.close();
          for (let i = 0; i < 100 && !end.seen; i++) await new Promise(r => setTimeout(r, 20));
          assert.ok(end.seen, 'close ends it');
        } finally {
          await h.workspaces.remove(s.id);
        }
        const late = await h.workspaces.tunnel(s.id, t.port);
        assert.ok(!late.ok && late.error.code === 'workspace.closed', 'a removed workspace answers workspace.closed');
      },
    );

    test('upload: the bytes arrive intact; an existing file is refused unless replaced (phase 5)', { timeout }, async () => {
      const h = make();
      const s = spec(h);
      assert.ok((await h.workspaces.create(s)).ok);
      try {
        const bytes = new Uint8Array(200_003);
        for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 0xff;
        const sha256 = sha(bytes);
        const up = await h.workspaces.upload(s.id, 'scenes/mug.blend', bytes, { sha256 });
        assert.ok(up.ok, up.ok ? '' : `${up.error.code}: ${up.error.message}`);
        assert.equal((await h.files(s.id))['scenes/mug.blend'], sha256, 'the same bytes');
        const again = await h.workspaces.upload(s.id, 'scenes/mug.blend', bytes, { sha256 });
        assert.ok(!again.ok && again.error.code === 'input.constraint', 'an existing file is refused');
        const other = new Uint8Array([1, 2, 3]);
        const re = await h.workspaces.upload(s.id, 'scenes/mug.blend', other, { sha256: sha(other), replace: true });
        assert.ok(re.ok, re.ok ? '' : re.error.message);
        assert.equal((await h.files(s.id))['scenes/mug.blend'], sha(other), 'replaced');
        const empty = await h.workspaces.upload(s.id, 'empty.txt', new Uint8Array(0), { sha256: sha(new Uint8Array(0)) });
        assert.ok(empty.ok, empty.ok ? '' : empty.error.message);
      } finally {
        await h.workspaces.remove(s.id);
      }
    });

    test(
      'upload: a wrong sha256 is input.invalid and leaves nothing behind; a removed workspace is workspace.closed',
      { timeout },
      async () => {
        const h = make();
        const s = spec(h);
        assert.ok((await h.workspaces.create(s)).ok);
        try {
          const before = await h.files(s.id);
          const bytes = new Uint8Array(70_000).fill(9);
          const bad = await h.workspaces.upload(s.id, 'captures/x.pcapng', bytes, { sha256: 'f'.repeat(64) });
          assert.ok(!bad.ok && bad.error.code === 'input.invalid', bad.ok ? 'accepted' : bad.error.code);
          assert.deepEqual(await h.files(s.id), before, 'nothing left behind');
          const path = await h.workspaces.upload(s.id, '../x', bytes, { sha256: sha(bytes) });
          assert.ok(!path.ok && path.error.code === 'input.invalid', 'a path outside the home is refused');
        } finally {
          await h.workspaces.remove(s.id);
        }
        const late = await h.workspaces.upload(s.id, 'a.txt', new Uint8Array([1]), { sha256: sha(new Uint8Array([1])) });
        assert.ok(!late.ok && late.error.code === 'workspace.closed', late.ok ? 'accepted' : late.error.code);
      },
    );

    test('upload: a large file goes through with flow control', { timeout: Math.max(timeout, 120_000) }, async () => {
      const h = make();
      const s = spec(h, {});
      assert.ok((await h.workspaces.create({ ...s, limits: { ...s.limits, homeMb: 128 } })).ok);
      try {
        const bytes = new Uint8Array(h.uploadBytes ?? 32 * 1024 * 1024);
        for (let i = 0; i < bytes.length; i += 4096) bytes[i] = (i >> 12) & 0xff;
        const sha256 = sha(bytes);
        const up = await h.workspaces.upload(s.id, 'big/model.blend', bytes, { sha256, timeoutMs: 110_000 });
        assert.ok(up.ok, up.ok ? '' : `${up.error.code}: ${up.error.message}`);
        assert.equal((await h.files(s.id))['big/model.blend'], sha256);
      } finally {
        await h.workspaces.remove(s.id);
      }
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
