/// <reference types="node" />
/** The nonces of checks on the learner's computer (docs/adr/083): 32 hex, bound to the person and the activity, good 5
    minutes, taken once; nothing stored when issued; a forged, stale or used one refused (rule tool.nonce). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCAL_NONCE_RE } from '../../../contracts/companion.ts';
import { createToolNonces, TOOL_NONCE_MS } from './nonce.ts';

test('a nonce is 32 hex, taken once by its own person and activity, within 5 minutes', () => {
  let t = Date.UTC(2026, 11, 26, 9);
  let n = 0;
  const nonces = createToolNonces({ secret: 's'.repeat(32), now: () => t, random: () => (++n).toString(16).padStart(8, '0') });
  const a = nonces.issue('maria', 'fusion-first-bracket');
  assert.match(a.nonce, LOCAL_NONCE_RE);
  assert.ok(a.expiresAt >= t + TOOL_NONCE_MS && a.expiresAt <= t + TOOL_NONCE_MS + 1000);
  const why = (r: ReturnType<typeof nonces.take>): string => (r.ok ? 'ok' : String(r.error.params['why'] ?? r.error.code));
  assert.equal(why(nonces.take(a.nonce, 'pavel', 'fusion-first-bracket')), 'forged', 'another person');
  assert.equal(why(nonces.take(a.nonce, 'maria', 'other-task')), 'forged', 'another activity');
  assert.equal(why(nonces.take(a.nonce, 'maria', 'fusion-first-bracket')), 'ok');
  assert.equal(why(nonces.take(a.nonce, 'maria', 'fusion-first-bracket')), 'used');
  assert.equal(why(nonces.take('xyz', 'maria', 'fusion-first-bracket')), 'malformed');
  const b = nonces.issue('maria', 'fusion-first-bracket');
  assert.notEqual(b.nonce, a.nonce);
  const flipped = b.nonce.slice(0, 31) + (b.nonce.endsWith('0') ? '1' : '0');
  assert.equal(why(nonces.take(flipped, 'maria', 'fusion-first-bracket')), 'forged');
  t += TOOL_NONCE_MS + 2000;
  assert.equal(why(nonces.take(b.nonce, 'maria', 'fusion-first-bracket')), 'stale');
  const r = nonces.take(b.nonce, 'maria', 'fusion-first-bracket');
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'input.constraint');
  assert.equal(r.error.params['rule'], 'tool.nonce');
  // another API with the same secret reads it (replicas share the key)
  const other = createToolNonces({ secret: 's'.repeat(32), now: () => t, random: () => 'abcdef01' });
  const c = other.issue('maria', 'x');
  assert.ok(nonces.take(c.nonce, 'maria', 'x').ok);
});

test('more nonces taken and live than the API keeps: rate.limited, never one forgotten early', () => {
  const t = Date.UTC(2026, 11, 26, 9);
  let n = 0;
  const nonces = createToolNonces({ secret: 'k', now: () => t, random: () => (++n).toString(16).padStart(8, '0'), maxTaken: 2 });
  for (let i = 0; i < 2; i++) assert.ok(nonces.take(nonces.issue('p', 'a').nonce, 'p', 'a').ok);
  const r = nonces.take(nonces.issue('p', 'a').nonce, 'p', 'a');
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'rate.limited');
});
