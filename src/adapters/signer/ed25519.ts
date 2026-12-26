/**
 * The Signer over Ed25519 keys with WebCrypto only (plan U1-GRAD, docs/adr/102). The ring comes from the secret
 * NOEMA_SIGNING_KEYS, `scope:kid:base64,scope:kid:base64,…`: `scope` is a tenant's id (`tn_…`, that institution's own
 * key) or `*` (the deployment's, for every institution without one); base64 is the PKCS #8 DER of an Ed25519 private key.
 * The first key of a scope signs; every key stays published, so a key is rotated by putting a new one first and keeping
 * the old one listed for as long as what it signed must verify. A development server without the secret signs with a
 * key of the process (ephemeralSigner); production refuses to sign (composition: dependency.unavailable).
 */
import { fromBase64 } from '../../kernel/bytes.ts';
import type { Signature, Signer, SignerJwk } from '../../ports/signer.ts';

const ED = { name: 'Ed25519' } as const;
const b64url = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
const fromB64url = (s: string): Uint8Array | null => (/^[A-Za-z0-9_-]+$/.test(s) ? new Uint8Array(Buffer.from(s, 'base64url')) : null);
const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

export interface SignerKey {
  /** a tenant's id, or `*` */
  readonly scope: string;
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly publicKey: CryptoKey;
  readonly jwk: SignerJwk;
}

async function keyOf(scope: string, kid: string, privateKey: CryptoKey): Promise<SignerKey> {
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.x) throw new Error('NOEMA_SIGNING_KEYS: Ed25519 keys only');
  const publicKey = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, ED, true, ['verify']);
  return { scope, kid, privateKey, publicKey, jwk: Object.freeze({ kty: 'OKP', crv: 'Ed25519', x: jwk.x, kid, alg: 'EdDSA', use: 'sig' }) };
}

/** NOEMA_SIGNING_KEYS read into a ring; throws on a malformed entry (a server must not start with half a ring). */
export async function parseSigningKeys(text: string): Promise<SignerKey[]> {
  const ring: SignerKey[] = [];
  for (const part of text
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)) {
    const [scope = '', kid = '', b64 = ''] = part.split(':');
    const der = b64 ? fromBase64(b64) : null;
    if (!/^(\*|tn_[A-Za-z0-9_-]{6,64})$/.test(scope) || !/^[A-Za-z0-9_-]{1,64}$/.test(kid) || !der)
      throw new Error('NOEMA_SIGNING_KEYS: each key is scope:kid:base64 of a PKCS #8 Ed25519 key (scope: * or a tenant id)');
    const privateKey = await crypto.subtle.importKey('pkcs8', buf(der), ED, true, ['sign']);
    ring.push(await keyOf(scope, kid, privateKey));
  }
  if (!ring.length) throw new Error('NOEMA_SIGNING_KEYS holds no key');
  if (new Set(ring.map(k => k.kid)).size !== ring.length) throw new Error('NOEMA_SIGNING_KEYS: a kid is named twice');
  return ring;
}

/** A new key as NOEMA_SIGNING_KEYS takes it (`scope:kid:base64`), for tests and operators. */
export async function newSigningKey(scope: string, kid: string): Promise<string> {
  const pair = await crypto.subtle.generateKey(ED, true, ['sign', 'verify']);
  return `${scope}:${kid}:${Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')}`;
}

/** The Signer over a ring. */
export function ringSigner(ring: readonly SignerKey[]): Signer {
  const of = (tenantId: string): SignerKey[] => [...ring.filter(k => k.scope === tenantId), ...ring.filter(k => k.scope === '*')];
  return {
    async sign(tenantId, data): Promise<Signature> {
      const key = of(tenantId)[0];
      if (!key) throw new Error(`no signing key for ${tenantId}`);
      const sig = new Uint8Array(await crypto.subtle.sign(ED, key.privateKey, buf(data)));
      return { alg: 'EdDSA', kid: key.kid, value: b64url(sig) };
    },
    async verify(tenantId, data, sig) {
      const key = of(tenantId).find(k => k.kid === sig.kid);
      const raw = fromB64url(sig.value);
      if (!key || !raw || (sig.alg as string) !== 'EdDSA') return false;
      return crypto.subtle.verify(ED, key.publicKey, buf(raw), buf(data));
    },
    keys: tenantId => Promise.resolve(of(tenantId).map(k => k.jwk)),
  };
}

/** The Signer over a ring read at first use (WebCrypto is asynchronous; a server starts at once). */
export function lazySigner(read: () => Promise<readonly SignerKey[]>): Signer {
  let s: Promise<Signer> | null = null;
  const get = (): Promise<Signer> => (s ??= read().then(ringSigner));
  return {
    sign: async (t, d) => (await get()).sign(t, d),
    verify: async (t, d, sig) => (await get()).verify(t, d, sig),
    keys: async t => (await get()).keys(t),
  };
}

/** A ring of one new deployment key, for a development server without NOEMA_SIGNING_KEYS (what it signs stops verifying at restart). */
export async function ephemeralSigningKeys(): Promise<SignerKey[]> {
  const pair = await crypto.subtle.generateKey(ED, true, ['sign', 'verify']);
  return [await keyOf('*', `dev-${crypto.randomUUID().slice(0, 8)}`, pair.privateKey)];
}
