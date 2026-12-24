/* The JWT verifier (src/adapters/jwt/verifier.ts): Supabase Auth tokens signed with ES256 (JWKS, rotated keys), RS256
   and the HS256 secret; expiry, not-before, issuer, audience and subject; real WebCrypto keys made in the test. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jwtVerifier } from './verifier.ts';

const NOW = Date.UTC(2026, 11, 22, 9);
const enc = (v: unknown): string => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const claims = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  sub: 'u1',
  role: 'authenticated',
  iss: 'https://db.test/auth/v1',
  aud: 'authenticated',
  exp: NOW / 1000 + 3600,
  ...over,
});

async function sign(alg: 'ES256' | 'RS256' | 'HS256', key: CryptoKey, payload: Record<string, unknown>, kid?: string): Promise<string> {
  const head = `${enc({ alg, typ: 'JWT', ...(kid ? { kid } : {}) })}.${enc(payload)}`;
  const params = alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'HMAC' };
  const sig = await crypto.subtle.sign(params, key, new TextEncoder().encode(head));
  return `${head}.${Buffer.from(sig).toString('base64url')}`;
}
const ecKey = async (kid: string) => {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { priv: k.privateKey, jwk: { ...(await crypto.subtle.exportKey('jwk', k.publicKey)), kid, alg: 'ES256', use: 'sig' } };
};

function jwks(list: () => unknown[]) {
  let calls = 0;
  const f = (() => {
    calls++;
    return Promise.resolve(new Response(JSON.stringify({ keys: list() }), { headers: { 'content-type': 'application/json' } }));
  }) as typeof fetch;
  return { f, calls: () => calls };
}

test('ES256 from the JWKS: valid, expired, not yet valid, wrong issuer or audience, tampered, no subject', async () => {
  const a = await ecKey('a');
  const src = jwks(() => [a.jwk]);
  let now = NOW;
  const v = jwtVerifier({
    jwksUrl: 'https://db.test/jwks',
    issuer: 'https://db.test/auth/v1',
    audience: 'authenticated',
    fetch: src.f,
    now: () => now,
    subtle: crypto.subtle,
  });
  const good = await v.verify(await sign('ES256', a.priv, claims({ scope: 'learn:read ops:read' }), 'a'));
  assert.ok(good.ok, JSON.stringify(good));
  assert.deepEqual(good.value, { subject: 'u1', role: 'authenticated', scopes: ['learn:read', 'ops:read'], expiresAt: NOW + 3600_000 });
  const code = async (t: string): Promise<string> => {
    const r = await v.verify(t);
    return r.ok ? 'ok' : r.error.code;
  };
  assert.equal(await code(await sign('ES256', a.priv, claims({ exp: NOW / 1000 - 120 }), 'a')), 'auth.session_expired');
  assert.equal(await code(await sign('ES256', a.priv, claims({ exp: NOW / 1000 - 10 }), 'a')), 'ok', '30 s of clock leeway');
  assert.equal(await code(await sign('ES256', a.priv, claims({ nbf: NOW / 1000 + 600 }), 'a')), 'auth.not_signed_in');
  assert.equal(await code(await sign('ES256', a.priv, claims({ iss: 'https://other' }), 'a')), 'auth.not_signed_in');
  assert.equal(await code(await sign('ES256', a.priv, claims({ aud: ['x', 'authenticated'] }), 'a')), 'ok');
  assert.equal(await code(await sign('ES256', a.priv, claims({ aud: 'anon' }), 'a')), 'auth.not_signed_in');
  assert.equal(await code(await sign('ES256', a.priv, claims({ sub: '' }), 'a')), 'auth.not_signed_in');
  assert.equal(await code(await sign('ES256', a.priv, claims({ exp: undefined }), 'a')), 'auth.not_signed_in');
  const t = await sign('ES256', a.priv, claims(), 'a');
  const [h, , s] = t.split('.');
  assert.equal(
    await code(`${h ?? ''}.${enc(claims({ sub: 'admin' }))}.${s ?? ''}`),
    'auth.not_signed_in',
    'a changed payload breaks the signature',
  );
  assert.equal(await code('not.a.jwt'), 'auth.not_signed_in');
  assert.equal(await code('abc'), 'auth.not_signed_in');
  assert.equal(await code(`${enc({ alg: 'none' })}.${enc(claims())}.`), 'auth.not_signed_in', 'alg none is never accepted');
  assert.equal(src.calls(), 1, 'the JWKS is cached');
  now += 601_000;
  await v.verify(t);
  assert.equal(src.calls(), 2, 'and read again after 10 minutes');
});

test('a rotated key is found by its new kid; a forged kid cannot make every request fetch the JWKS', async () => {
  const a = await ecKey('a');
  const b = await ecKey('b');
  let list: unknown[] = [a.jwk];
  const src = jwks(() => list);
  let now = NOW;
  const v = jwtVerifier({ jwksUrl: 'https://db.test/jwks', fetch: src.f, now: () => now, subtle: crypto.subtle });
  assert.ok((await v.verify(await sign('ES256', a.priv, claims(), 'a'))).ok);
  list = [a.jwk, b.jwk];
  now += 31_000;
  assert.ok((await v.verify(await sign('ES256', b.priv, claims(), 'b'))).ok, 'unknown kid → JWKS read again');
  const before = src.calls();
  for (let i = 0; i < 5; i++) assert.ok(!(await v.verify(await sign('ES256', b.priv, claims(), 'forged'))).ok);
  assert.equal(src.calls(), before, 'no refetch within 30 s');
});

test('RS256 and the HS256 secret; HS256 is refused when no secret is configured', async () => {
  const rsa = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)), kid: 'r' };
  const v = jwtVerifier({ jwksUrl: 'https://db.test/jwks', fetch: jwks(() => [jwk]).f, now: () => NOW, subtle: crypto.subtle });
  assert.ok((await v.verify(await sign('RS256', rsa.privateKey, claims(), 'r'))).ok);

  const secret = 'super-secret-jwt-token-with-at-least-32-characters';
  const hk = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hs = jwtVerifier({ hsSecret: secret, fetch: jwks(() => []).f, now: () => NOW, subtle: crypto.subtle });
  const svc = await hs.verify(await sign('HS256', hk, claims({ role: 'service_role' })));
  assert.ok(svc.ok);
  assert.equal(svc.value.role, 'service_role');
  const wrong = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('another-secret-another-secret-another'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  assert.ok(!(await hs.verify(await sign('HS256', wrong, claims()))).ok);
  assert.ok(!(await v.verify(await sign('HS256', hk, claims()))).ok, 'no secret, no HS256');
});

test('S1-03: Supabase’s service_role key (no sub, iss "supabase", no aud) is a service; its shape with another role is not', async () => {
  const secret = 'super-secret-jwt-token-with-at-least-32-characters';
  const hk = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hs = jwtVerifier({
    hsSecret: secret,
    issuer: 'https://db.test/auth/v1',
    audience: 'authenticated',
    fetch: jwks(() => []).f,
    now: () => NOW,
    subtle: crypto.subtle,
  });
  const key = { iss: 'supabase', ref: 'abcdefghij', role: 'service_role', iat: NOW / 1000 - 10, exp: NOW / 1000 + 3600 };
  const svc = await hs.verify(await sign('HS256', hk, key));
  assert.ok(svc.ok, 'the service key is accepted');
  assert.equal(svc.value.subject, 'service:abcdefghij');
  assert.equal(svc.value.role, 'service_role');
  assert.ok(
    !(await hs.verify(await sign('HS256', hk, { ...key, role: 'authenticated' }))).ok,
    'a person’s token still needs sub, iss, aud',
  );
  assert.ok(!(await hs.verify(await sign('HS256', hk, { ...key, iss: 'elsewhere' }))).ok, 'another issuer is refused');
  const other = await crypto.subtle.importKey('raw', new TextEncoder().encode('x'.repeat(40)), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  assert.ok(!(await hs.verify(await sign('HS256', other, key))).ok, 'another secret is refused');
});

test('concurrent requests on a cold cache share one JWKS fetch; a failing JWKS is retried at most every 30 s', async () => {
  const a = await ecKey('a');
  const src = jwks(() => [a.jwk]);
  const v = jwtVerifier({ jwksUrl: 'https://db.test/jwks', fetch: src.f, now: () => NOW, subtle: crypto.subtle });
  const t = await sign('ES256', a.priv, claims(), 'a');
  const all = await Promise.all(Array.from({ length: 20 }, () => v.verify(t)));
  assert.ok(all.every(r => r.ok));
  assert.equal(src.calls(), 1);

  let calls = 0;
  let now = NOW;
  const down = jwtVerifier({
    jwksUrl: 'https://db.test/jwks',
    fetch: () => {
      calls++;
      return Promise.resolve(new Response('no', { status: 503 }));
    },
    now: () => now,
    subtle: crypto.subtle,
  });
  for (let i = 0; i < 10; i++) assert.ok(!(await down.verify(t)).ok);
  assert.equal(calls, 1, 'a failed fetch is not retried on every request');
  now += 31_000;
  await down.verify(t);
  assert.equal(calls, 2);
});

test('S1-03 (round 2): an opaque sb_secret_ key is the service when its SHA-256 digest is configured; any other is refused', async () => {
  const key = 'sb_secret_' + 'A1b2C3d4'.repeat(4);
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).toString('hex');
  const v = jwtVerifier({ serviceKeyDigests: [digest.toUpperCase()], fetch, now: () => NOW, subtle: crypto.subtle });
  const svc = await v.verify(key);
  assert.ok(svc.ok);
  assert.equal(svc.value.subject, 'service:key');
  assert.equal(svc.value.role, 'service_role');
  assert.equal((await v.verify(key + 'x')).ok, false, 'another key');
  assert.equal((await v.verify('sb_publishable_' + 'x'.repeat(20))).ok, false, 'a publishable key is no service');
  const none = jwtVerifier({ fetch, now: () => NOW, subtle: crypto.subtle });
  assert.equal((await none.verify(key)).ok, false, 'no digest configured: refused');
});
