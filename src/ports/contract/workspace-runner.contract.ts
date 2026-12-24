/// <reference types="node" />
/**
 * The WorkspaceRunner contract (src/ports/workspaces.ts: what the API needs of the runner; docs/adr/072 "Phase 4b", review
 * R22). `make()` gives a runner. Every adapter passes it: the HTTP adapter against the runner's own service with the memory
 * backends (src/adapters/runner-http/workspaces-http.ts, createRunnerService) and the memory runner
 * (src/adapters/memory/workspace-runner.ts), both in src/composition/workspace-runner-contract.test.ts.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkspaceRunner } from '../workspaces.ts';

export interface WorkspaceRunnerHarness {
  readonly runner: WorkspaceRunner;
  /** stops what the harness started (servers) */
  readonly done?: () => Promise<void>;
}

const OWNER = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);
const open = (r: WorkspaceRunner, owner: string, activity: string) =>
  r.open({ owner, activity, image: 'workspace', files: { 'README.md': '# hi\n' }, cwd: '.' });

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
