import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { b64u, encryptPush, fromB64u, newVapidKeys, vapidAuthorization, vapidKey, webPusher } from './webpush.ts';

// the device's side of RFC 8291, written apart from the sender's
function decrypt(body: Buffer, uaPrivate: Buffer, uaPublic: Buffer, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20] ?? 0;
  const asPublic = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(uaPrivate);
  const shared = ecdh.computeSecret(asPublic);
  const h = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();
  const expand = (prk: Buffer, info: string | Buffer, n: number) =>
    h(prk, Buffer.concat([Buffer.from(info), Buffer.from([1])])).subarray(0, n);
  const ikm = expand(h(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const prk = h(salt, ikm);
  const d = createDecipheriv('aes-128-gcm', expand(prk, 'Content-Encoding: aes128gcm\0', 16), expand(prk, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2, 'the last record’s delimiter');
  return plain.subarray(0, plain.length - 1).toString();
}

test('RFC 8291: the device decrypts what was encrypted for it, and only it', () => {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = randomBytes(16);
  const body = encryptPush(Buffer.from('{"title":"Νέα ανάρτηση"}'), b64u(ua.getPublicKey()), b64u(auth));
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(decrypt(body, ua.getPrivateKey(), ua.getPublicKey(), auth), '{"title":"Νέα ανάρτηση"}');
  assert.throws(() => decrypt(body, ua.getPrivateKey(), ua.getPublicKey(), randomBytes(16)), 'another auth secret');
});

test('RFC 8292: the VAPID token is ES256 over the push service’s origin, checked with the public key', () => {
  const k = newVapidKeys();
  const h = vapidAuthorization(
    'https://fcm.googleapis.com/fcm/send/abc',
    k.publicKey,
    vapidKey(k.publicKey, k.privateKey),
    'mailto:ops@example.org',
    1_700_000_000,
  );
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h);
  assert.ok(m);
  const [, hd, cl, sig, pk] = m;
  assert.equal(pk, k.publicKey);
  const claims = JSON.parse(fromB64u(cl ?? '').toString()) as { aud: string; exp: number; sub: string };
  assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: 1_700_000_000 + 43_200, sub: 'mailto:ops@example.org' });
  const pub = fromB64u(k.publicKey);
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${hd ?? ''}.${cl ?? ''}`), { key, dsaEncoding: 'ieee-p1363' }, fromB64u(sig ?? '')));
});

test('the pusher calls browsers’ push services only, with the headers they need', async () => {
  const k = newVapidKeys();
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const seen: Record<string, string>[] = [];
  const pusher = webPusher({
    ...k,
    subject: 'mailto:ops@example.org',
    post: (_e, headers) => {
      seen.push(headers);
      return Promise.resolve(201);
    },
  });
  const target = {
    endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/x',
    p256dh: b64u(ua.getPublicKey()),
    auth: b64u(randomBytes(16)),
  };
  assert.deepEqual(await pusher.send(target, { payload: '{}', ttl: 3600 }), { status: 201 });
  assert.deepEqual(await pusher.send({ ...target, endpoint: 'https://evil.example.org/x' }, { payload: '{}', ttl: 3600 }), {
    error: 'not_push_service',
  });
  assert.equal(seen.length, 1);
  const h = seen[0] ?? {};
  assert.equal(h['content-encoding'], 'aes128gcm');
  assert.equal(h['ttl'], '3600');
  assert.match(h['authorization'] ?? '', /^vapid t=.+, k=/);
});
