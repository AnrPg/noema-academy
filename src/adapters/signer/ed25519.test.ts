import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ephemeralSigningKeys, lazySigner, newSigningKey, parseSigningKeys, ringSigner } from './ed25519.ts';

const bytes = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);

test('NOEMA_SIGNING_KEYS: a tenant signs with its own key, others with the deployment’s; the same bytes, the same signature', async () => {
  const text = [
    await newSigningKey('tn_westbay', 'wb-2027'),
    await newSigningKey('*', 'noema-1'),
    await newSigningKey('tn_westbay', 'wb-2026'),
  ].join(',');
  const s = ringSigner(await parseSigningKeys(text));
  const a = await s.sign('tn_westbay', bytes('x'));
  assert.equal(a.kid, 'wb-2027');
  assert.deepEqual(await s.sign('tn_westbay', bytes('x')), a);
  assert.equal(await s.verify('tn_westbay', bytes('x'), a), true);
  assert.equal(await s.verify('tn_westbay', bytes('y'), a), false);
  assert.equal(await s.verify('tn_other01', bytes('x'), a), false);
  const b = await s.sign('tn_other01', bytes('x'));
  assert.equal(b.kid, 'noema-1');
  assert.deepEqual(
    (await s.keys('tn_westbay')).map(k => k.kid),
    ['wb-2027', 'wb-2026', 'noema-1'],
  );
  const jwk = (await s.keys('tn_other01'))[0];
  assert.ok(jwk);
  assert.deepEqual([jwk.kty, jwk.crv, jwk.x.length], ['OKP', 'Ed25519', 43]);
  // a verifier holding only the JWK checks it
  const pub = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, { name: 'Ed25519' }, false, ['verify']);
  assert.equal(
    await crypto.subtle.verify({ name: 'Ed25519' }, pub, new Uint8Array(Buffer.from(b.value, 'base64url')), new Uint8Array(bytes('x'))),
    true,
  );
});

test('a malformed ring is refused whole; a development ring signs with a key of the process', async () => {
  await assert.rejects(parseSigningKeys('tn_x:k:AAAA'), /scope:kid:base64/);
  await assert.rejects(parseSigningKeys(''), /no key/);
  const k = await newSigningKey('*', 'a');
  await assert.rejects(parseSigningKeys(`${k},${k}`), /twice/);
  const dev = lazySigner(ephemeralSigningKeys);
  const sig = await dev.sign('tn_any123', bytes('t'));
  assert.match(sig.kid, /^dev-/);
  assert.equal(await dev.verify('tn_any123', bytes('t'), sig), true);
});
