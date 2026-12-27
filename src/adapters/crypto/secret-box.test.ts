/// <reference types="node" />
/** The SecretBox and its key ring (phase-4 review S1-R2-09). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toBase64 } from '../../kernel/bytes.ts';
import { aesSecretBox, parseSecretRing, sealedKeyId, secretBoxFrom } from './secret-box.ts';

const k = (n: number): Uint8Array => new Uint8Array(32).fill(n);

test('one key seals v1 values as before; a ring seals with its first key and opens with any', async () => {
  const one = aesSecretBox(k(1));
  const old = await one.seal('s3cret');
  assert.match(old, /^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/);
  assert.equal(sealedKeyId(old), 'v1');
  const ring = aesSecretBox([
    { id: 'k2', key: k(2) },
    { id: 'v1', key: k(1) },
  ]);
  assert.equal(ring.keyId, 'k2');
  assert.equal(await ring.open(old), 's3cret', 'the old key opens what it sealed');
  const next = await ring.seal('s3cret');
  assert.match(next, /^v2\.k2\./);
  assert.equal(sealedKeyId(next), 'k2');
  assert.equal(await one.open(next), null, 'the old key alone does not open the new');
  assert.equal(await aesSecretBox([{ id: 'k2', key: k(2) }]).open(next), 's3cret');
  assert.equal(await aesSecretBox([{ id: 'k2', key: k(3) }]).open(next), null, 'another key under the same id opens nothing');
  assert.equal(await ring.open('v2.zz.AAAA.AAAA'), null, 'a key the ring lacks');
  assert.equal(sealedKeyId('nonsense'), null);
});

test('NOEMA_SECRETS_KEY: one key or a ring; anything malformed is no box', () => {
  assert.deepEqual(
    parseSecretRing(toBase64(k(1)))?.map(x => x.id),
    ['v1'],
  );
  assert.deepEqual(
    parseSecretRing(`k2:${toBase64(k(2))}, v1:${toBase64(k(1))}`)?.map(x => x.id),
    ['k2', 'v1'],
  );
  for (const bad of [
    undefined,
    '',
    toBase64(new Uint8Array(16)),
    `k2:${toBase64(k(2))},k2:${toBase64(k(1))}`,
    `k-2:${toBase64(k(2))}`,
    `:${toBase64(k(2))}`,
  ])
    assert.equal(secretBoxFrom(bad), null, String(bad));
});
