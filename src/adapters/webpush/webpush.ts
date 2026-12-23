/**
 * Web Push from the worker (plan TH1-NOT, docs/adr/033): the payload encrypted for the device (RFC 8291, aes128gcm,
 * RFC 8188), the request signed with the server's VAPID key (RFC 8292, ES256), posted to the browser's push service
 * (RFC 8030). Only the push services of PUSH_SERVICES are called; one deadline covers the request, and the answer is
 * closed once its status is in.
 *
 * The VAPID key pair: the public key as the uncompressed P-256 point (65 bytes) and the private key as its 32-byte
 * scalar, both base64url (`noema vapid-keys` prints a new pair; the private one goes in the worker's secret settings).
 */
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign, type KeyObject } from 'node:crypto';
import { request } from 'node:https';
import { pushEndpointProblem } from '../../contracts/notify.ts';
import type { PushTarget } from '../../ports/notify.ts';
import type { Push, Pusher } from '../../ports/pusher.ts';

export const b64u = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
export const fromB64u = (s: string): Buffer => Buffer.from(s.replace(/=+$/, ''), 'base64url');

const hmac = (key: Uint8Array, data: Uint8Array): Buffer => createHmac('sha256', key).update(data).digest();
/** HKDF with one block of output (all RFC 8291 needs: at most 32 bytes) */
const hkdf = (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Buffer =>
  hmac(hmac(salt, ikm), Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

/** A new VAPID key pair (base64url). */
export function newVapidKeys(): { readonly publicKey: string; readonly privateKey: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

/** RFC 8291: the body of a push for the device whose keys are `p256dh` (its public key) and `auth`. One record. */
export function encryptPush(
  payload: Uint8Array,
  p256dh: string,
  auth: string,
  o: { readonly salt?: Uint8Array; readonly senderPrivate?: Uint8Array } = {},
): Buffer {
  const uaPublic = fromB64u(p256dh);
  const authSecret = fromB64u(auth);
  const ecdh = createECDH('prime256v1');
  if (o.senderPrivate) ecdh.setPrivateKey(o.senderPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(uaPublic);
  const ikm = hkdf(authSecret, secret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const salt = o.salt ?? randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  // the last (and only) record ends with the delimiter 0x02
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, sealed]);
}

/** The VAPID private key as a key object (from the 32-byte scalar and its public point). */
export function vapidKey(publicKey: string, privateKey: string): KeyObject {
  const pub = fromB64u(publicKey);
  return createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: b64u(fromB64u(privateKey)), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
}

/** RFC 8292: the Authorization header for a push service (`aud` its origin; valid 12 hours). */
export function vapidAuthorization(endpoint: string, publicKey: string, key: KeyObject, subject: string, nowSec: number): string {
  const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: subject })));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${publicKey}`;
}

export interface WebPushSettings {
  readonly publicKey: string;
  readonly privateKey: string;
  /** "mailto:…" or "https://…": whom a push service may write to */
  readonly subject: string;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  /** tests: the POST itself */
  readonly post?: (endpoint: string, headers: Record<string, string>, body: Buffer, timeoutMs: number) => Promise<number>;
}

function httpsPost(endpoint: string, headers: Record<string, string>, body: Buffer, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const u = new URL(endpoint);
    const req = request(
      {
        host: u.hostname,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: { ...headers, 'content-length': String(body.length) },
      },
      res => {
        clearTimeout(timer);
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    const timer = setTimeout(() => req.destroy(new Error('timeout')), Math.max(1, timeoutMs));
    req.on('error', e => {
      clearTimeout(timer);
      reject(e);
    });
    req.end(body);
  });
}

export function webPusher(s: WebPushSettings): Pusher {
  const key = vapidKey(s.publicKey, s.privateKey);
  const now = s.now ?? Date.now;
  const post = s.post ?? httpsPost;
  return {
    async send(t: PushTarget, p: Push) {
      if (pushEndpointProblem(t.endpoint)) return { error: 'not_push_service' };
      const headers = {
        authorization: vapidAuthorization(t.endpoint, s.publicKey, key, s.subject, Math.floor(now() / 1000)),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(p.ttl),
        urgency: p.urgency ?? 'normal',
      };
      try {
        return { status: await post(t.endpoint, headers, encryptPush(Buffer.from(p.payload), t.p256dh, t.auth), s.timeoutMs ?? 10_000) };
      } catch (e) {
        return { error: e instanceof Error && e.message === 'timeout' ? 'timeout' : 'unreachable' };
      }
    },
  };
}
