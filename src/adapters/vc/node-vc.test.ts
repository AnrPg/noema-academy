/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeVcCrypto } from './node-vc.ts';

const b64url = (b: Uint8Array): string => Buffer.from(b).toString('base64url');

test('VcCrypto: GZIP there and back, a bound on the output, not GZIP refused', () => {
  const c = nodeVcCrypto();
  const bits = new Uint8Array(16_384);
  bits[0] = 0x80;
  const z = c.gzip(bits);
  assert.ok(z.length < 200 && z[0] === 0x1f && z[1] === 0x8b);
  assert.deepEqual(c.gunzip(z, 16_384), bits);
  assert.equal(c.gunzip(z, 100), null);
  assert.equal(c.gunzip(new Uint8Array([1, 2, 3]), 100), null);
});

test('VcCrypto: EdDSA and ES256 signatures checked; a changed byte, another key or algorithm refused', async () => {
  const c = nodeVcCrypto();
  const data = new TextEncoder().encode('header.payload');
  const ed = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const edJwk = await crypto.subtle.exportKey('jwk', ed.publicKey);
  const edSig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, ed.privateKey, data));
  const okp = { kty: 'OKP', crv: 'Ed25519', x: edJwk.x ?? '' };
  assert.equal(await c.verify('EdDSA', okp, data, edSig), true);
  const bad = edSig.slice();
  bad[0] = (bad[0] ?? 0) ^ 1;
  assert.equal(await c.verify('EdDSA', okp, data, bad), false);
  assert.equal(await c.verify('ES256', okp, data, edSig), false);
  const ec = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const ecJwk = await crypto.subtle.exportKey('jwk', ec.publicKey);
  const ecSig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, ec.privateKey, data));
  const p256 = { kty: 'EC', crv: 'P-256', x: ecJwk.x ?? '', y: ecJwk.y ?? '' };
  assert.equal(await c.verify('ES256', p256, data, ecSig), true);
  assert.equal(await c.verify('ES256', { ...p256, x: b64url(new Uint8Array(32)) }, data, ecSig), false);
  assert.equal(await c.verify('RS256', p256, data, ecSig), false);
});
