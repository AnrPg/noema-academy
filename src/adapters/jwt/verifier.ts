/**
 * The TokenVerifier of noema-api (src/ports/auth.ts): JSON Web Tokens of the self-hosted Supabase Auth, checked with
 * WebCrypto only (no dependency).
 *
 *   ES256 / RS256 — the project's signing keys, read from its JWKS (/auth/v1/.well-known/jwks.json), kept `cacheMs`
 *                   (default 10 min) and read again at once when a token names a key id it does not know;
 *   HS256         — the project's legacy shared secret, when one is configured;
 *   sb_secret_…   — an opaque secret key of the project (not a JWT), when its SHA-256 digest is configured: the service.
 * Then exp (with `leewaySec`, default 30 s), nbf, iss and aud. Every refusal is auth.not_signed_in, except an expired
 * token: auth.session_expired (the client refreshes it and tries again).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { fromBase64, utf8Bytes, utf8Text } from '../../kernel/bytes.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import type { TokenVerifier, VerifiedToken } from '../../ports/auth.ts';

export interface JwtVerifierOptions {
  readonly jwksUrl?: string;
  readonly hsSecret?: string;
  readonly issuer?: string;
  readonly audience?: string;
  readonly fetch: typeof fetch;
  readonly now: () => number;
  readonly subtle: SubtleCrypto;
  readonly cacheMs?: number;
  readonly leewaySec?: number;
  /**
   * The SHA-256 digests (hex) of the project's opaque secret keys (`sb_secret_…`, Supabase's newer API keys, which are not
   * JWTs; phase-2 review S1-03, round 2): a bearer whose digest is one of them is the platform's service, `service:key`.
   * Only digests are configured, so the API never holds the key itself (NOEMA_SERVICE_KEY_SHA256).
   */
  readonly serviceKeyDigests?: readonly string[];
}

interface Jwk {
  readonly kty?: string;
  readonly kid?: string;
  readonly alg?: string;
  readonly use?: string;
  readonly crv?: string;
  readonly x?: string;
  readonly y?: string;
  readonly n?: string;
  readonly e?: string;
}

const b64url = (s: string): Uint8Array | null => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(t + '='.repeat((4 - (t.length % 4)) % 4));
};
const json = (s: string): Record<string, unknown> | null => {
  const bytes = b64url(s);
  if (!bytes) return null;
  try {
    const v: unknown = JSON.parse(utf8Text(bytes));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const refuse = (why: string): NoemaError => new NoemaError('auth.not_signed_in', `token refused: ${why}`, { status: 401 });

const ALGS = {
  ES256: { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' },
  RS256: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
} as const;

export function jwtVerifier(o: JwtVerifierOptions): TokenVerifier {
  const cacheMs = o.cacheMs ?? 600_000;
  const leeway = (o.leewaySec ?? 30) * 1000;
  let keys: { readonly at: number; readonly list: readonly Jwk[] } | null = null;
  const imported = new Map<string, Promise<CryptoKey | null>>();
  let hmac: Promise<CryptoKey> | null = null;
  const digests = new Set((o.serviceKeyDigests ?? []).map(x => x.trim().toLowerCase()).filter(x => /^[0-9a-f]{64}$/.test(x)));

  // one fetch at a time (concurrent callers share it), and a new attempt — successful or not — at most every 30 s:
  // a cold start under load, a forged kid or a failing auth service cannot make every request fetch the JWKS
  let inflight: Promise<readonly Jwk[]> | null = null;
  let lastAttempt = -Infinity;
  const fetchJwks = async (url: string): Promise<readonly Jwk[]> => {
    try {
      const r = await o.fetch(url, { headers: { accept: 'application/json' } });
      if (!r.ok) return keys?.list ?? [];
      const body = (await r.json()) as { keys?: unknown };
      const list = Array.isArray(body.keys) ? (body.keys as Jwk[]) : [];
      keys = { at: o.now(), list };
      imported.clear();
      return list;
    } catch {
      return keys?.list ?? [];
    }
  };
  const loadJwks = (force: boolean): Promise<readonly Jwk[]> => {
    if (!o.jwksUrl) return Promise.resolve([]);
    const now = o.now();
    const fresh = keys !== null && now - keys.at < (force ? 30_000 : cacheMs);
    if (fresh || now - lastAttempt < 30_000) return inflight ?? Promise.resolve(keys?.list ?? []);
    if (inflight) return inflight;
    lastAttempt = now;
    inflight = fetchJwks(o.jwksUrl).finally(() => {
      inflight = null;
    });
    return inflight;
  };
  const importJwk = (jwk: Jwk, alg: keyof typeof ALGS): Promise<CryptoKey | null> => {
    const id = `${alg}|${jwk.kid ?? ''}|${jwk.x ?? jwk.n ?? ''}`;
    let p = imported.get(id);
    if (!p) {
      const params = alg === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
      p = o.subtle.importKey('jwk', jwk as JsonWebKey, params, false, ['verify']).catch(() => null);
      imported.set(id, p);
    }
    return p;
  };
  const keyFor = async (alg: keyof typeof ALGS, kid: string | undefined): Promise<CryptoKey | null> => {
    const fits = (k: Jwk): boolean =>
      (alg === 'ES256' ? k.kty === 'EC' && k.crv === 'P-256' : k.kty === 'RSA') &&
      (!k.alg || k.alg === alg) &&
      (!k.use || k.use === 'sig') &&
      (kid === undefined || k.kid === kid);
    let jwk = (await loadJwks(false)).find(fits);
    // a key id we do not know yet: the project rotated its keys
    if (!jwk && kid !== undefined) jwk = (await loadJwks(true)).find(fits);
    return jwk ? importJwk(jwk, alg) : null;
  };

  /** a copy on its own ArrayBuffer (WebCrypto takes no SharedArrayBuffer view) */
  const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

  return {
    async verify(token): AsyncResult<VerifiedToken> {
      const parts = token.split('.');
      if (parts.length !== 3) {
        if (digests.size > 0 && /^sb_secret_[\x21-\x7e]{8,200}$/.test(token)) {
          const d = await o.subtle.digest('SHA-256', buf(utf8Bytes(token)));
          const hex = [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
          // a digest is compared, never the key: a timing difference tells nothing about the key itself
          if (digests.has(hex)) return ok({ subject: 'service:key', role: 'service_role', scopes: [], expiresAt: o.now() + 60_000 });
        }
        return err(refuse('not a JWT'));
      }
      const [h = '', p = '', s = ''] = parts;
      const header = json(h);
      const claims = json(p);
      const raw = b64url(s);
      const sig = raw ? buf(raw) : null;
      if (!header || !claims || !sig) return err(refuse('unreadable'));
      const alg = header['alg'];
      const kid = typeof header['kid'] === 'string' ? header['kid'] : undefined;
      const data = buf(utf8Bytes(`${h}.${p}`));
      let valid = false;
      if (alg === 'ES256' || alg === 'RS256') {
        const key = await keyFor(alg, kid);
        if (!key) return err(refuse('unknown key'));
        valid = await o.subtle.verify(ALGS[alg], key, sig, data).catch(() => false);
      } else if (alg === 'HS256' && o.hsSecret) {
        hmac ??= o.subtle.importKey('raw', buf(utf8Bytes(o.hsSecret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
        valid = await o.subtle.verify('HMAC', await hmac, sig, data).catch(() => false);
      } else return err(refuse('algorithm'));
      if (!valid) return err(refuse('signature'));

      const now = o.now();
      const exp = claims['exp'];
      if (typeof exp !== 'number') return err(refuse('no expiry'));
      if (exp * 1000 + leeway < now) return err(new NoemaError('auth.session_expired', 'token expired', { status: 401 }));
      const nbf = claims['nbf'];
      if (typeof nbf === 'number' && nbf * 1000 - leeway > now) return err(refuse('not yet valid'));
      const role = claims['role'];
      // Supabase's service_role key (phase-2 review S1-03): {"iss":"supabase","ref":…,"role":"service_role"}, signed with
      // the project's JWT secret (HS256), with no sub and no aud. Only that secret makes one, so its shape is accepted as
      // it is; its subject is "service:<ref>" (or "service:<iss>").
      const serviceKey = alg === 'HS256' && role === 'service_role' && claims['iss'] === 'supabase' && claims['sub'] === undefined;
      if (o.issuer !== undefined && claims['iss'] !== o.issuer && !serviceKey) return err(refuse('issuer'));
      if (o.audience !== undefined && !(serviceKey && claims['aud'] === undefined)) {
        const aud = claims['aud'];
        const list = Array.isArray(aud) ? aud : [aud];
        if (!list.includes(o.audience)) return err(refuse('audience'));
      }
      const ref = claims['ref'];
      const sub = serviceKey ? `service:${typeof ref === 'string' && /^[a-z0-9]{1,40}$/.test(ref) ? ref : 'supabase'}` : claims['sub'];
      if (typeof sub !== 'string' || !sub) return err(refuse('no subject'));
      const scope = claims['scope'];
      const client = typeof claims['client_id'] === 'string' ? claims['client_id'] : typeof claims['azp'] === 'string' ? claims['azp'] : '';
      return ok({
        ...(client && /^[\x21-\x7e]{1,200}$/.test(client) ? { client } : {}),
        subject: sub,
        role: typeof role === 'string' ? role : null,
        scopes: typeof scope === 'string' ? scope.split(/\s+/).filter(Boolean) : [],
        expiresAt: exp * 1000,
      });
    },
  };
}
