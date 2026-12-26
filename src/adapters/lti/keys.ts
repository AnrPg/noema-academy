/**
 * The tool's own keys for LTI 1.3 (plan U1-LTI, docs/adr/092), with WebCrypto only: RS256 JWTs (RFC 7515, 7519) and the
 * tool's JWKS (RFC 7517). The ring comes from NOEMA_LTI_KEYS, `kid:base64,kid:base64,…`, each an RSA private key of at
 * least 2048 bits in PKCS #8 DER (base64): the first signs; every key is published in the JWKS, so a key is rotated by
 * putting a new one first and keeping the old one published for a day (platforms cache a tool's keys), as the record
 * keys are rotated (docs/adr/077). Never in the repository; the API and the worker hold the same ring.
 */
import { fromBase64, utf8Bytes, utf8Text } from '../../kernel/bytes.ts';
import type { LtiToolKeys, ToolJwk } from '../../ports/lti.ts';

const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

export const b64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
export const fromB64url = (s: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(t + '='.repeat((4 - (t.length % 4)) % 4));
};
/** a JWT's part as a JSON object (null: not one) */
export const jsonPart = (s: string): Record<string, unknown> | null => {
  const b = fromB64url(s);
  if (!b) return null;
  try {
    const v: unknown = JSON.parse(utf8Text(b));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

export interface RingKey {
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly publicJwk: ToolJwk;
}

/** NOEMA_LTI_KEYS read into a ring; throws on a malformed entry (a server must not start with half a ring). */
export async function parseLtiKeys(text: string): Promise<RingKey[]> {
  const ring: RingKey[] = [];
  for (const part of text
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)) {
    const i = part.indexOf(':');
    const kid = part.slice(0, i);
    const der = i > 0 ? fromBase64(part.slice(i + 1)) : null;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(kid) || !der) throw new Error('NOEMA_LTI_KEYS: each key is kid:base64 of a PKCS #8 RSA key');
    const privateKey = await crypto.subtle.importKey('pkcs8', buf(der), RS256, true, ['sign']);
    ring.push(await ringKey(kid, privateKey));
  }
  if (!ring.length) throw new Error('NOEMA_LTI_KEYS holds no key');
  if (new Set(ring.map(k => k.kid)).size !== ring.length) throw new Error('NOEMA_LTI_KEYS: a kid is named twice');
  return ring;
}

async function ringKey(kid: string, privateKey: CryptoKey): Promise<RingKey> {
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  if (!jwk.n || !jwk.e || (fromB64url(jwk.n)?.length ?? 0) < 256) throw new Error('NOEMA_LTI_KEYS: RSA keys of at least 2048 bits');
  return { kid, privateKey, publicJwk: Object.freeze({ kty: 'RSA', kid, alg: 'RS256', use: 'sig', n: jwk.n, e: jwk.e }) };
}

/** A ring of one new key, for a development server without NOEMA_LTI_KEYS (platforms must fetch the JWKS again after a restart). */
export async function ephemeralLtiKeys(): Promise<RingKey[]> {
  const pair = await crypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    'sign',
    'verify',
  ]);
  return [await ringKey(`dev-${crypto.randomUUID().slice(0, 8)}`, pair.privateKey)];
}

/** The PKCS #8 text of a new key, as NOEMA_LTI_KEYS takes it (`kid:base64`), for tests; operators run tools/lti-key.mjs. */
export async function newLtiKey(kid: string): Promise<string> {
  const pair = await crypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    'sign',
    'verify',
  ]);
  return `${kid}:${Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')}`;
}

/** An RS256 JWT of these claims under a key (its kid in the header). */
export async function signJwt(key: Pick<RingKey, 'kid' | 'privateKey'>, claims: Readonly<Record<string, unknown>>): Promise<string> {
  const head = b64url(utf8Bytes(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.kid })));
  const body = b64url(utf8Bytes(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign(RS256, key.privateKey, buf(utf8Bytes(`${head}.${body}`)));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

/** Does this RS256 JWT carry a valid signature under this public JWK? */
export async function verifyRs256(jwt: string, jwk: JsonWebKey): Promise<boolean> {
  const [h = '', p = '', s = ''] = jwt.split('.');
  const sig = fromB64url(s);
  if (!sig) return false;
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e } as JsonWebKey, RS256, false, ['verify']);
    return await crypto.subtle.verify(RS256, key, buf(sig), buf(utf8Bytes(`${h}.${p}`)));
  } catch {
    return false;
  }
}

/** The tool's keys over a ring. */
export function ltiToolKeys(ring: readonly RingKey[]): LtiToolKeys {
  const first = ring[0];
  if (!first) throw new Error('an LTI key ring needs a key');
  return {
    sign: claims => signJwt(first, claims),
    async verify(jwt) {
      const parts = jwt.split('.');
      if (parts.length !== 3 || jwt.length > 16_384) return null;
      const header = jsonPart(parts[0] ?? '');
      const key = header && header['alg'] === 'RS256' ? ring.find(k => k.kid === header['kid']) : undefined;
      if (!key || !(await verifyRs256(jwt, key.publicJwk))) return null;
      return jsonPart(parts[1] ?? '');
    },
    jwks: () => Promise.resolve(ring.map(k => k.publicJwk)),
  };
}

/**
 * The tool's keys over a ring read at first use (a server starts at once; NOEMA_LTI_KEYS is read with WebCrypto, which is
 * asynchronous, and a development key is made only when LTI is used). A ring that cannot be read makes every use throw:
 * the endpoints answer unavailable.
 */
export function lazyLtiToolKeys(read: () => Promise<readonly RingKey[]>): LtiToolKeys {
  let keys: Promise<LtiToolKeys> | null = null;
  const get = (): Promise<LtiToolKeys> => (keys ??= read().then(ltiToolKeys));
  return {
    sign: async claims => (await get()).sign(claims),
    verify: async jwt => (await get()).verify(jwt),
    jwks: async () => (await get()).jwks(),
  };
}
