import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aesGcmCipher, ephemeralCipher, parseKeyRing } from './aes-gcm-cipher.ts';

const key = (n: number): string => Buffer.alloc(32, n).toString('base64');

test('a sealed value opens with its context only, and shows nothing of the plain text', async () => {
  const c = await ephemeralCipher();
  const s = await c.seal('extra time 25%', 'tn_a|p1|accommodations');
  assert.ok(s.startsWith('fe1.eph.') && !s.includes('extra'));
  assert.equal(await c.open(s, 'tn_a|p1|accommodations'), 'extra time 25%');
  await assert.rejects(c.open(s, 'tn_a|p2|accommodations'), 'moved to another row, it does not open');
  assert.notEqual(await c.seal('x', 'c'), await c.seal('x', 'c'), 'a fresh iv every time');
});

test('a key ring: the first seals, an older one still opens what it sealed; a foreign key does not', async () => {
  const old = await aesGcmCipher(parseKeyRing(`k1:${key(1)}`));
  const sealed = await old.seal('plan', 'ctx');
  const rotated = await aesGcmCipher(parseKeyRing(`k2:${key(2)},k1:${key(1)}`));
  assert.equal(rotated.keyId, 'k2');
  assert.equal(await rotated.open(sealed, 'ctx'), 'plan');
  assert.ok((await rotated.seal('plan', 'ctx')).startsWith('fe1.k2.'));
  const other = await aesGcmCipher(parseKeyRing(`k1:${key(3)}`));
  await assert.rejects(other.open(sealed, 'ctx'));
  assert.throws(() => parseKeyRing('k1:short'));
  assert.throws(() => parseKeyRing(`k1:${key(1)},k1:${key(2)}`));
});
