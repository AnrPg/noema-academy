/// <reference types="node" />
/**
 * The WorkspaceRunner contract (src/ports/workspaces.ts: what the API needs of the runner; docs/adr/072 "Phase 4b", review
 * R22). `make()` gives a runner. Every adapter passes it: the HTTP adapter against the runner's own service with the memory
 * backends (src/adapters/runner-http/workspaces-http.ts, createRunnerService) and the memory runner
 * (src/adapters/memory/workspace-runner.ts), both in src/composition/workspace-runner-contract.test.ts.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { WorkspaceRunner } from '../workspaces.ts';

/** the harness's backend answers a Blender probe with `blender.main` = its first target (a fake: the real probe reads it) */
export interface WorkspaceRunnerHarness {
  readonly runner: WorkspaceRunner;
  /** stops what the harness started (servers) */
  readonly done?: () => Promise<void>;
}

const OWNER = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);
const open = (r: WorkspaceRunner, owner: string, activity: string) =>
  r.open({ owner, activity, image: 'workspace', files: { 'README.md': '# hi\n' }, cwd: '.' });
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

export function workspaceRunnerContract(name: string, make: () => Promise<WorkspaceRunnerHarness>): void {
  describe(`WorkspaceRunner contract: ${name}`, () => {
    test('open: a workspace of the owner, the same activity gets it back, its state reads back', async () => {
      const h = await make();
      try {
        const a = await open(h.runner, OWNER, 'git-first-commit');
        assert.ok(a.ok, 'opened');
        assert.ok(a.value.id.length > 0);
        assert.equal(a.value.activity, 'git-first-commit');
        assert.ok(['starting', 'on', 'idle'].includes(a.value.status));
        assert.ok(a.value.closesAt >= a.value.idleAt, 'the cap is not before the idle close');
        const b = await open(h.runner, OWNER, 'git-first-commit');
        assert.ok(b.ok);
        assert.equal(b.value.id, a.value.id, 'the same activity: the same workspace');
        const st = await h.runner.state(a.value.id, OWNER);
        assert.ok(st.ok);
        assert.equal(st.value.id, a.value.id);
      } finally {
        await h.done?.();
      }
    });

    test('another owner never reaches it: workspace.closed, the same as a workspace that is gone', async () => {
      const h = await make();
      try {
        const a = await open(h.runner, OWNER, 'git-first-commit');
        assert.ok(a.ok);
        for (const r of [await h.runner.state(a.value.id, OTHER), await h.runner.probe(a.value.id, OTHER)]) {
          assert.ok(!r.ok);
          assert.equal(r.error.code, 'workspace.closed');
        }
        const gone = await h.runner.state('w'.repeat(20), OWNER);
        assert.ok(!gone.ok);
        assert.equal(gone.error.code, 'workspace.closed');
      } finally {
        await h.done?.();
      }
    });

    test('probe: a snapshot of the files, the history and the git repositories', async () => {
      const h = await make();
      try {
        const a = await open(h.runner, OWNER, 'git-first-commit');
        assert.ok(a.ok);
        const p = await h.runner.probe(a.value.id, OWNER);
        assert.ok(p.ok, 'probed');
        assert.ok(Array.isArray(p.value.files) && Array.isArray(p.value.history) && Array.isArray(p.value.git.repos));
      } finally {
        await h.done?.();
      }
    });

    test('probe with targets (phase 5): the image probe gets the published targets; bad targets are input.invalid', async () => {
      const h = await make();
      try {
        const a = await h.runner.open({ owner: OWNER, activity: 'blender-first-mug', image: 'blender', open: 'mug.blend', uploads: 1 });
        assert.ok(a.ok, a.ok ? '' : a.error.message);
        assert.equal(a.value.kind, 'desktop');
        const p = await h.runner.probe(a.value.id, OWNER, { targets: { targets: ['mug.blend'] } });
        assert.ok(p.ok, p.ok ? '' : `${p.error.code}: ${p.error.message}`);
        assert.ok(p.value.blender && typeof p.value.blender === 'object', 'the image probe’s part');
        assert.equal(p.value.blender['main'], 'mug.blend');
        for (const targets of [['../x.blend'], ['mug.txt'], Array.from({ length: 9 }, (_, i) => `m${String(i)}.blend`)]) {
          const bad = await h.runner.probe(a.value.id, OWNER, { targets: { targets } });
          assert.ok(!bad.ok && bad.error.code === 'input.invalid', `${JSON.stringify(targets)} refused`);
        }
      } finally {
        await h.done?.();
      }
    });

    test('upload (phase 5): a file of the right sha256 goes in, a wrong one is input.invalid, another owner’s is workspace.closed', async () => {
      const h = await make();
      try {
        const a = await h.runner.open({ owner: OWNER, activity: 'blender-first-mug', image: 'blender', uploads: 1 });
        assert.ok(a.ok, a.ok ? '' : a.error.message);
        const bytes = new Uint8Array(100_000).map((_, i) => i & 0xff);
        const up = await h.runner.upload(a.value.id, OWNER, { path: 'mug.blend', sha256: sha(bytes), bytes });
        assert.ok(up.ok, up.ok ? '' : `${up.error.code}: ${up.error.message}`);
        const p = await h.runner.probe(a.value.id, OWNER);
        assert.ok(p.ok, p.ok ? '' : p.error.message);
        const bad = await h.runner.upload(a.value.id, OWNER, { path: 'other.blend', sha256: 'a'.repeat(64), bytes });
        assert.ok(!bad.ok && bad.error.code === 'input.invalid', bad.ok ? 'accepted' : bad.error.code);
        const notMine = await h.runner.upload(a.value.id, OTHER, { path: 'x.blend', sha256: sha(bytes), bytes });
        assert.ok(!notMine.ok && notMine.error.code === 'workspace.closed');
      } finally {
        await h.done?.();
      }
    });

    test('close: the workspace is gone', async () => {
      const h = await make();
      try {
        const a = await open(h.runner, OWNER, 'git-first-commit');
        assert.ok(a.ok);
        assert.ok((await h.runner.close(a.value.id, OWNER)).ok);
        const st = await h.runner.state(a.value.id, OWNER);
        assert.ok(!st.ok);
        assert.equal(st.error.code, 'workspace.closed');
      } finally {
        await h.done?.();
      }
    });
  });
}
