import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRun, checkManifest, createPluginContext, PLUGIN_KINDS, type PluginManifest } from './index.ts';

const m = (extra: Partial<PluginManifest> = {}): PluginManifest => ({
  id: 'pace@1',
  kind: 'signal-detector',
  version: '1.0.0',
  needs: [],
  provides: ['signal:pace@1'],
  locales: [],
  ...extra,
});
const host = {
  readers: { learn: () => ({ answers: 3 }), library: () => ({ packs: ['x'] }), platform: () => ({ secret: 'k' }) },
  sinks: { agents: () => undefined },
  sandboxes: ['worker' as const],
};

test('the new plugin kinds are known; permissions and sandboxes are checked in the manifest', () => {
  for (const k of ['scale', 'signal-detector', 'agent', 'variant', 'export', 'provider'] as const) assert.ok(PLUGIN_KINDS.includes(k), k);
  assert.deepEqual(checkManifest(m({ permissions: ['read:learn', 'propose:agents'] })), []);
  assert.deepEqual(
    checkManifest(m({ permissions: ['read:everything', 'write:learn'] })).map(p => p.code),
    ['permission', 'permission'],
  );
  assert.deepEqual(
    checkManifest(m({ origin: 'third-party' })).map(p => p.code),
    ['sandbox'],
  );
  // refused until the isolated runner exists, whatever sandbox it declares (the registry would load it in the app's realm)
  assert.deepEqual(
    checkManifest(m({ origin: 'third-party', sandbox: 'worker' })).map(p => p.code),
    ['sandbox'],
  );
});

test('a plugin without a permission does not reach another context’s data', () => {
  const ctx = createPluginContext(m({ permissions: ['read:learn'] }), host);
  const mine = ctx.read<{ answers: number }>('learn');
  assert.ok(mine.ok);
  assert.equal(mine.value.answers, 3);
  for (const other of ['library', 'platform', 'nowhere']) {
    const r = ctx.read(other);
    assert.equal(r.ok ? '' : r.error.code, 'plugin.permission', other);
  }
  const p = ctx.propose('agents', {});
  assert.equal(p.ok ? '' : p.error.code, 'plugin.permission');
  assert.equal(Object.isFrozen(ctx), true);
  assert.equal('readers' in ctx, false, 'the readers never leak into the context');
  const agent = createPluginContext(m({ kind: 'agent', permissions: ['read:learn', 'propose:agents'] }), host);
  assert.ok(agent.propose('agents', { action: 'x' }).ok);
});

test('third-party code runs only in a sandbox the host gives', () => {
  assert.equal(canRun(m(), host).ok, true);
  const bare = canRun(m({ origin: 'third-party' }), host);
  assert.equal(bare.ok ? '' : bare.error.code, 'plugin.sandbox');
  assert.equal(canRun(m({ origin: 'third-party', sandbox: 'worker' }), host).ok, true);
  const frame = canRun(m({ origin: 'third-party', sandbox: 'iframe' }), host);
  assert.equal(frame.ok ? '' : frame.error.code, 'plugin.sandbox');
});
