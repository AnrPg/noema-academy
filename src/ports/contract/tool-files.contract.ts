/// <reference types="node" />
/**
 * The ToolFiles contract (src/ports/tool-files.ts, docs/adr/072 "Phase 5: starter files"): what every source of published tool
 * files must do. `make(files)` gives a source holding these published files (publisher/subject → the files' bytes).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ToolFiles } from '../tool-files.ts';

const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

export function toolFilesContract(name: string, make: (files: Readonly<Record<string, readonly Uint8Array[]>>) => ToolFiles): void {
  describe(`ToolFiles contract: ${name}`, () => {
    const scene = new Uint8Array(200_000).map((_, i) => (i * 7) % 251);
    const empty = new Uint8Array(0);
    const files = { [`${PUBLISHER}/blender-basics`]: [scene, empty] };

    test('a published file is answered whole, exactly its bytes, and again from the same source', async () => {
      const s = make(files);
      for (let i = 0; i < 2; i++) {
        const r = await s.get({ publisher: PUBLISHER, subject: 'blender-basics', sha256: sha(scene), bytes: scene.length });
        assert.ok(r.ok, r.ok ? '' : r.error.message);
        assert.equal(r.value.length, scene.length);
        assert.equal(sha(r.value), sha(scene));
      }
      const e = await s.get({ publisher: PUBLISHER, subject: 'blender-basics', sha256: sha(empty), bytes: 0 });
      assert.ok(e.ok && e.value.length === 0);
    });

    test('a file of another pack or another hash is not found; another size is refused, never cut', async () => {
      const s = make(files);
      const other = await s.get({ publisher: PUBLISHER, subject: 'other-pack', sha256: sha(scene), bytes: scene.length });
      assert.ok(!other.ok && other.error.code === 'state.not_found', 'another pack');
      const none = await s.get({ publisher: PUBLISHER, subject: 'blender-basics', sha256: 'a'.repeat(64), bytes: 10 });
      assert.ok(!none.ok && none.error.code === 'state.not_found', 'another hash');
      for (const bytes of [scene.length - 1, scene.length + 1]) {
        const r = await s.get({ publisher: PUBLISHER, subject: 'blender-basics', sha256: sha(scene), bytes });
        assert.ok(!r.ok && r.error.code === 'dependency.unavailable' && r.error.params.reason === 'size', `bytes ${String(bytes)}`);
      }
    });

    test('the caller’s time (o.timeoutMs, review P10): with time left the same bytes; with none, the file or a retryable timeout', async () => {
      const s = make(files);
      const ref = { publisher: PUBLISHER, subject: 'blender-basics', sha256: sha(scene), bytes: scene.length };
      const r = await s.get(ref, { timeoutMs: 30_000 });
      assert.ok(r.ok && sha(r.value) === sha(scene), r.ok ? '' : r.error.message);
      const late = await make(files).get(ref, { timeoutMs: 0 });
      assert.ok(
        late.ok ? sha(late.value) === sha(scene) : late.error.code === 'dependency.timeout' && late.error.retryable,
        late.ok ? 'other bytes' : late.error.code,
      );
    });

    test('a bad name never reaches the store', async () => {
      const s = make(files);
      for (const ref of [
        { publisher: '../x', subject: 'blender-basics', sha256: sha(scene), bytes: 1 },
        { publisher: PUBLISHER, subject: '../blender-basics', sha256: sha(scene), bytes: 1 },
        { publisher: PUBLISHER, subject: 'blender-basics', sha256: 'ABC', bytes: 1 },
        { publisher: PUBLISHER, subject: 'blender-basics', sha256: sha(scene), bytes: -1 },
        { publisher: PUBLISHER, subject: 'blender-basics', sha256: sha(scene), bytes: 64 * 1024 * 1024 },
      ]) {
        const r = await s.get(ref);
        assert.ok(!r.ok && r.error.code === 'input.invalid', JSON.stringify(ref));
      }
    });
  });
}
