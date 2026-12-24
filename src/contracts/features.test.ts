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
