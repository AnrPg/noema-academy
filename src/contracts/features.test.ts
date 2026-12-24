/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, featureEnabled, featureSetting } from './features.ts';
import { SETTINGS } from './settings/catalog.ts';

test('<feature>.enabled: the tenant’s switch, else the platform’s level (phase-3 review S1-12, S2-10)', () => {
  for (const f of FEATURES) {
    const platform = SETTINGS.find(s => s.key === featureSetting(f));
    assert.ok(platform && platform.levels.includes('platform') && platform.levels.includes('tenant'), `${f}.enabled is a setting`);
    assert.deepEqual(featureEnabled(f, null), { enabled: platform.default === true, level: 'platform' });
    assert.deepEqual(featureEnabled(f, { enabled: false }), { enabled: false, level: 'tenant' });
    assert.deepEqual(featureEnabled(f, { enabled: true }), { enabled: true, level: 'tenant' });
  }
});

test('the platform’s off wins over a tenant’s on; its on leaves the tenant free to switch off (S1R2-05)', () => {
  for (const f of FEATURES) {
    const d = SETTINGS.find(s => s.key === featureSetting(f));
    assert.equal(d?.direction, 'off_only', `${f}.enabled moves only to off below the platform`);
    assert.deepEqual(featureEnabled(f, { enabled: true }, false), { enabled: false, level: 'platform' }, 'the operator’s off wins');
    assert.deepEqual(featureEnabled(f, null, false), { enabled: false, level: 'platform' });
    assert.deepEqual(featureEnabled(f, { enabled: false }, true), { enabled: false, level: 'tenant' }, 'a tenant switches off');
    assert.deepEqual(featureEnabled(f, null, true), { enabled: true, level: 'platform' });
  }
});

test('each switch names the operations it governs, every one in the registry, none twice (S2-R2-13)', async () => {
  const { FEATURE_OPERATIONS } = await import('./features.ts');
  const { defaultRegistry } = await import('./operations/index.ts');
  const reg = defaultRegistry();
  const all = FEATURES.flatMap(f => FEATURE_OPERATIONS[f]);
  assert.equal(new Set(all).size, all.length, 'no operation under two switches');
  for (const op of all) assert.ok(reg.has(op), `${op} is an operation`);
  const tdev = reg
    .list()
    .filter(d => d.name.startsWith('tdev.'))
    .map(d => d.name);
  assert.deepEqual([...FEATURE_OPERATIONS.tdev].sort(), tdev.sort(), 'every tdev operation is under tdev');
});
