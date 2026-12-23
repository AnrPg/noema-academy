/**
 * Standard Webhooks (https://www.standardwebhooks.com, spec v1): the signing secret ("whsec_" and 24 random bytes in
 * base64), the signature ("v1," and the base64 HMAC-SHA256 of "<webhook-id>.<webhook-timestamp>.<body>" keyed with the
 * secret's bytes) and its check, which a receiver does too (tests/webhooks.js checks it independently).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const newWebhookSecret = (random: (n: number) => Uint8Array = n => randomBytes(n)): string =>
  `whsec_${Buffer.from(random(24)).toString('base64')}`;

const keyOf = (secret: string): Buffer => Buffer.from(secret.replace(/^whsec_/, ''), 'base64');

/** The signature of one message: "v1,<base64>". `timestamp` in seconds. */
export function webhookSignature(secret: string, id: string, timestamp: number, body: string): string {
  return `v1,${createHmac('sha256', keyOf(secret))
    .update(`${id}.${String(timestamp)}.${body}`)
    .digest('base64')}`;
}

/** The three headers of a signed message. */
export function webhookHeaders(secret: string, id: string, timestamp: number, body: string): Record<string, string> {
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': webhookSignature(secret, id, timestamp, body),
  };
}

/** Whether a message is signed with the secret and recent (within `toleranceSec` of `nowSec`). */
export function verifyWebhook(
  secret: string,
  headers: Readonly<Record<string, string>>,
  body: string,
  nowSec: number,
  toleranceSec = 300,
): boolean {
  const id = headers['webhook-id'];
  const ts = Number(headers['webhook-timestamp']);
  const sigs = headers['webhook-signature'];
  if (!id || !Number.isSafeInteger(ts) || !sigs || Math.abs(nowSec - ts) > toleranceSec) return false;
  const want = Buffer.from(webhookSignature(secret, id, ts, body));
  return sigs.split(' ').some(s => {
    const got = Buffer.from(s);
    return got.length === want.length && timingSafeEqual(got, want);
  });
}
