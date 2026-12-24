/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tdevEnabled } from './tdev.ts';
import { SETTINGS } from './settings/catalog.ts';

test('tdev.enabled: the tenant’s switch, else the platform’s level (phase-3 review S1-12)', () => {
  const platform = SETTINGS.find(s => s.key === 'tdev.enabled');
  assert.ok(platform && platform.levels.includes('platform') && platform.levels.includes('tenant'));
  assert.deepEqual(tdevEnabled(null), { enabled: platform.default === true, level: 'platform' });
  assert.deepEqual(tdevEnabled({ enabled: false }), { enabled: false, level: 'tenant' });
  assert.deepEqual(tdevEnabled({ enabled: true }), { enabled: true, level: 'tenant' });
});
