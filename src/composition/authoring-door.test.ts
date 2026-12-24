/** NoemaCore.authoring: the content contract's texts from the lazy piece build/authoring.js, loaded once on first use. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../kernel/errors.ts';
import { Container } from './container.ts';
import { pieceLoader } from './pieces.ts';
import { AUTHORING_PIECE, AUTHORING_PIECE_KEY, authoringBridge, type AuthoringSpec } from './authoring-door.ts';

const g = globalThis as Record<string, unknown>;
function door(): { spec(): Promise<AuthoringSpec> } {
  const c = new Container();
  c.register(AUTHORING_PIECE, () => pieceLoader<AuthoringSpec>(undefined, 'authoring', AUTHORING_PIECE_KEY));
  return authoringBridge.build(c) as { spec(): Promise<AuthoringSpec> };
}

test('NoemaCore.authoring.spec(): without the piece and without a page it fails with a coded error', async () => {
  Reflect.deleteProperty(g, AUTHORING_PIECE_KEY);
  await assert.rejects(door().spec(), (e: unknown) => e instanceof NoemaError && e.code === 'compute.unavailable');
});

test('NoemaCore.authoring.spec(): the texts the piece left, the same object every time', async () => {
  const spec: AuthoringSpec = { content: '# CONTENT_SPEC', visual: '# VISUAL' };
  g[AUTHORING_PIECE_KEY] = spec;
  try {
    const d = door();
    assert.equal(await d.spec(), spec);
    assert.equal(await d.spec(), spec);
  } finally {
    Reflect.deleteProperty(g, AUTHORING_PIECE_KEY);
  }
});
