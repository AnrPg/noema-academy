/**
 * The public endpoints of verifiable credentials on noema-api (plan C1-CRED, docs/adr/104, 105), outside the operation
 * registry like the LTI endpoints: wallets and verifiers speak them, not the app. Every answer is what a stranger may
 * know, read as nobody through 066's functions; none reads the tenant's switch, so what was issued stays checkable.
 *
 *  · GET /cred/v1/issuers/<tenant> — the issuer: OB 3.0's Profile and the controlled-identifier document of its keys
 *    (Multikey for eddsa-jcs-2022, JsonWebKey for the VC-JWT), for an institution that has issued a credential.
 *  · GET /cred/v1/issuers/<tenant>/jwks — its keys as a JWK Set.
 *  · GET /cred/v1/status/<tenant>/<list> — the BitstringStatusListCredential (W3C Bitstring Status List v1.0), secured
 *    with eddsa-jcs-2022: valid for five minutes, `ttl` one minute, and cached for one minute (Cache-Control), so a
 *    revocation shows everywhere within five minutes.
 *  · OID4VCI 1.0 (pre-authorized code flow): GET /.well-known/openid-credential-issuer/cred/v1/issuers/<tenant> (the
 *    issuer's metadata), GET /.well-known/oauth-authorization-server/cred/v1/issuers/<tenant> (its authorisation
 *    server's), GET …/offers/<code> (an offer by reference), POST …/token, POST …/nonce, POST …/credential.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import {
  CRED_LIMITS as CL,
  CRED_PATHS,
  CRED_PREFIX,
  OB_CONTEXT,
  PRE_AUTHORIZED_GRANT,
  VC_CONTEXT,
  WALLET_CONFIGURATIONS,
  WELL_KNOWN,
  type WalletConfiguration,
} from '../../../../contracts/credentials.ts';
import type { Signer } from '../../../../ports/signer.ts';
import type { TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import type { VcCrypto } from '../../../../ports/vc.ts';
import { issuerDocument, issuerUrl, statusBits, statusListCredential, urnUuid, type Json } from '../../domain/vc/credential.ts';
import { base64url } from '../../domain/vc/encoding.ts';
import { holderProofHolds, issuerKeys, readSelfToken, secure, selfToken, signingKid } from './issue.ts';

const NOBODY = 'anonymous';
const TENANT = '(tn_[A-Za-z0-9_-]{6,64})';
const AT_TYP = 'at+jwt';
const NONCE_TYP = 'noema-c-nonce+jwt';

export interface CredentialEndpointDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly random: (n: number) => Uint8Array;
  readonly signer: Signer | null;
  readonly vc: VcCrypto;
  readonly apiBase: string;
}

const CORS = { 'access-control-allow-origin': '*' } as const;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}, type = 'application/json'): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': type, 'x-content-type-options': 'nosniff', ...CORS, ...headers },
  });
const NO_STORE = { 'cache-control': 'no-store' };
const oauthError = (error: string, description: string, status = 400): Response =>
  json({ error, error_description: description }, status, NO_STORE);
const notFound = (): Response => json({ error: 'not_found' }, 404, { 'cache-control': 'public, max-age=60' });

/** the path prefixes the API server routes here */
export const CRED_ROUTES = [`${CRED_PREFIX}/`, `${WELL_KNOWN.issuer}/`, `${WELL_KNOWN.authorizationServer}/`] as const;

/**
 * The body cap and rate limit of a credential path (phase-5 review S1-01): a wallet's token and credential requests are
 * small; the token, the credential, the nonce and an offer by reference take one from the wallets' per-client limit.
 */
export function credRoute(path: string, method: string): { maxBodyBytes: number; limited: boolean } | null {
  const m = /\/(token|nonce|credential|offers\/[^/]+)$/.exec(path);
  const what = m?.[1]?.startsWith('offers/') ? 'offers' : m?.[1];
  const get = method === 'GET' || method === 'HEAD';
  if (what === 'token') return { maxBodyBytes: CL.maxTokenBodyBytes, limited: true };
  if (what === 'credential') return { maxBodyBytes: CL.maxCredentialBodyBytes, limited: true };
  if (what === 'nonce' || what === 'offers') return { maxBodyBytes: 0, limited: true };
  return get ? null : { maxBodyBytes: 0, limited: false };
}

export function credentialEndpoints(d: CredentialEndpointDeps): (req: Request) => Promise<Response> {
  const base = d.apiBase.replace(/\/+$/, '');
  /** a signed status list per tenant, list and minute: the same bytes for every verifier in that minute */
  const lists = new Map<string, { minute: number; body: string }>();

  const known = (tenantId: string) => d.transact(NOBODY, tx => tx.credentials.issuer(tenantId));

  const issuer = async (tenantId: string): Promise<Response> => {
    const who = await known(tenantId);
    if (!who || !d.signer) return notFound();
    const doc = issuerDocument({ id: issuerUrl(base, tenantId), name: who.name }, await issuerKeys(d.signer, tenantId));
    return json(doc, 200, { 'cache-control': 'public, max-age=300' }, 'application/ld+json');
  };
  const jwks = async (tenantId: string): Promise<Response> => {
    if (!(await known(tenantId)) || !d.signer) return notFound();
    return json({ keys: (await issuerKeys(d.signer, tenantId)).map(k => k.jwk) }, 200, { 'cache-control': 'public, max-age=300' });
  };
  const status = async (tenantId: string, list: number): Promise<Response> => {
    const signer = d.signer;
    if (!signer) return notFound();
    const minute = Math.floor(d.now() / 60_000) * 60_000;
    const key = `${tenantId}/${String(list)}`;
    const hit = lists.get(key);
    if (hit?.minute === minute) return listResponse(hit.body, minute);
    const [who, revoked] = await d.transact(
      NOBODY,
      async tx => [await tx.credentials.issuer(tenantId), await tx.credentials.revokedIndexes(tenantId, list)] as const,
    );
    const kid = await signingKid(signer, tenantId);
    if (!who || revoked === null || !kid) return notFound();
    const url = `${base}${CRED_PATHS.status}/${tenantId}/${String(list)}`;
    const iss = { id: issuerUrl(base, tenantId), name: who.name };
    const doc = statusListCredential({ url, issuer: iss, encodedList: `u${base64url(d.vc.gzip(statusBits(revoked)))}`, validFrom: minute });
    const { vc } = await secure(signer, tenantId, iss.id, kid, doc, minute, false);
    const body = JSON.stringify(vc);
    if (lists.size > 1000) lists.clear();
    lists.set(key, { minute, body });
    return listResponse(body, minute);
  };
  const listResponse = (body: string, minute: number): Response =>
    new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/vc+ld+json',
        'cache-control': `public, max-age=${String(CL.statusTtlMs / 1000)}`,
        expires: new Date(minute + CL.statusTtlMs).toUTCString(),
        'x-content-type-options': 'nosniff',
        ...CORS,
      },
    });

  /* ── OID4VCI 1.0 ──────────────────────────────────────────────────────────────────────────────────────────────── */

  const configurationsSupported = (): Record<WalletConfiguration, Json> => ({
    OpenBadgeCredential_ldp_vc: {
      format: 'ldp_vc',
      scope: 'OpenBadgeCredential',
      cryptographic_binding_methods_supported: ['did:jwk', 'did:key'],
      credential_signing_alg_values_supported: ['eddsa-jcs-2022'],
      proof_types_supported: { jwt: { proof_signing_alg_values_supported: ['EdDSA', 'ES256'] } },
      credential_definition: { '@context': [VC_CONTEXT, OB_CONTEXT], type: ['VerifiableCredential', 'OpenBadgeCredential'] },
      credential_metadata: { display: [{ name: 'Open Badge', locale: 'en' }] },
    },
    OpenBadgeCredential_jwt_vc_json: {
      format: 'jwt_vc_json',
      scope: 'OpenBadgeCredential',
      cryptographic_binding_methods_supported: ['did:jwk', 'did:key'],
      credential_signing_alg_values_supported: ['EdDSA'],
      proof_types_supported: { jwt: { proof_signing_alg_values_supported: ['EdDSA', 'ES256'] } },
      credential_definition: { type: ['VerifiableCredential', 'OpenBadgeCredential'] },
      credential_metadata: { display: [{ name: 'Open Badge', locale: 'en' }] },
    },
  });
  const issuerMetadata = async (tenantId: string): Promise<Response> => {
    const who = await known(tenantId);
    if (!who) return notFound();
    const id = issuerUrl(base, tenantId);
    return json(
      {
        credential_issuer: id,
        credential_endpoint: `${id}/credential`,
        nonce_endpoint: `${id}/nonce`,
        display: [{ name: who.name }],
        credential_configurations_supported: configurationsSupported(),
      },
      200,
      { 'cache-control': 'public, max-age=300' },
    );
  };
  const asMetadata = async (tenantId: string): Promise<Response> => {
    if (!(await known(tenantId))) return notFound();
    const id = issuerUrl(base, tenantId);
    return json(
      {
        issuer: id,
        token_endpoint: `${id}/token`,
        grant_types_supported: [PRE_AUTHORIZED_GRANT],
        'pre-authorized_grant_anonymous_access_supported': true,
        response_types_supported: [],
      },
      200,
      { 'cache-control': 'public, max-age=300' },
    );
  };
  const offerByReference = async (tenantId: string, code: string): Promise<Response> => {
    const now = d.now();
    const o = await d.transact(NOBODY, tx => tx.credentials.peekOffer(sha256Hex(code), now));
    if (!o || o.tenantId !== tenantId) return json({ error: 'not_found' }, 404, NO_STORE);
    return json(
      {
        credential_issuer: issuerUrl(base, tenantId),
        credential_configuration_ids: o.configurations,
        grants: {
          [PRE_AUTHORIZED_GRANT]: {
            'pre-authorized_code': code,
            ...(o.txCode ? { tx_code: { length: CL.txCodeLength, input_mode: 'numeric' } } : {}),
          },
        },
      },
      200,
      NO_STORE,
    );
  };
  const token = async (tenantId: string, req: Request): Promise<Response> => {
    const signer = d.signer;
    if (!signer) return oauthError('server_error', 'no signing key', 503);
    const form = new URLSearchParams(await req.text());
    if (form.get('grant_type') !== PRE_AUTHORIZED_GRANT) return oauthError('unsupported_grant_type', 'only the pre-authorized code');
    const code = form.get('pre-authorized_code');
    if (!code) return oauthError('invalid_request', 'pre-authorized_code is missing');
    const tx = form.get('tx_code');
    const now = d.now();
    const taken = await d.transact(NOBODY, t =>
      t.credentials.takeOffer(tenantId, sha256Hex(code), tx === null ? null : sha256Hex(tx), now, CL.maxTxAttempts),
    );
    if (!taken.ok) {
      if (taken.reason === 'tx_needed' || taken.reason === 'tx_unexpected') return oauthError('invalid_request', taken.reason);
      return oauthError('invalid_grant', taken.reason === 'tx_code' ? 'the transaction code is wrong' : 'the code is not valid');
    }
    if (taken.tenantId !== tenantId) return oauthError('invalid_grant', 'the code is not valid');
    const exp = Math.floor((now + CL.tokenTtlMs) / 1000);
    const issuer = issuerUrl(base, tenantId);
    const access = await selfToken(signer, tenantId, AT_TYP, {
      iss: issuer,
      aud: issuer,
      sub: taken.offerId,
      exp,
      iat: Math.floor(now / 1000),
    });
    return json({ access_token: access, token_type: 'Bearer', expires_in: CL.tokenTtlMs / 1000 }, 200, NO_STORE);
  };
  const nonce = async (tenantId: string): Promise<Response> => {
    const signer = d.signer;
    if (!signer || !(await known(tenantId))) return notFound();
    // the nonce names its issuer: one tenant's is no good at another's, even under a shared key (phase-5 review S1-25)
    const c = await selfToken(signer, tenantId, NONCE_TYP, {
      aud: issuerUrl(base, tenantId),
      n: base64url(d.random(16)),
      exp: Math.floor((d.now() + CL.nonceTtlMs) / 1000),
    });
    return json({ c_nonce: c }, 200, NO_STORE);
  };
  const credential = async (tenantId: string, req: Request): Promise<Response> => {
    const signer = d.signer;
    if (!signer) return oauthError('server_error', 'no signing key', 503);
    const now = d.now();
    const issuer = issuerUrl(base, tenantId);
    const auth = req.headers.get('authorization') ?? '';
    const at = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    const claims = at ? await readSelfToken(signer, tenantId, AT_TYP, at, now) : null;
    if (!claims || claims['aud'] !== issuer || typeof claims['sub'] !== 'string')
      return json({ error: 'invalid_token' }, 401, { ...NO_STORE, 'www-authenticate': 'Bearer error="invalid_token"' });
    let body: Json;
    try {
      const v: unknown = JSON.parse(await req.text());
      if (!v || typeof v !== 'object' || Array.isArray(v)) return oauthError('invalid_credential_request', 'a JSON object');
      body = v as Json;
    } catch {
      return oauthError('invalid_credential_request', 'a JSON object');
    }
    const config = body['credential_configuration_id'];
    if (typeof config !== 'string' || !(WALLET_CONFIGURATIONS as readonly string[]).includes(config))
      return oauthError('unknown_credential_configuration', 'not a configuration of this issuer');
    const proofs = (body['proofs'] as { jwt?: unknown } | undefined)?.jwt;
    const proof = Array.isArray(proofs) && proofs.length === 1 && typeof proofs[0] === 'string' ? proofs[0] : null;
    if (!proof) return oauthError('invalid_proof', 'one jwt proof');
    const held = await holderProofHolds(d.vc, proof);
    if (!held || held.header['typ'] !== 'openid4vci-proof+jwt')
      return oauthError('invalid_proof', 'the proof is not signed by the key it names');
    const p = held.payload;
    const iat = p['iat'];
    if (p['aud'] !== issuer || typeof iat !== 'number' || Math.abs(iat * 1000 - now) > CL.proofSkewMs)
      return oauthError('invalid_proof', 'aud or iat is wrong');
    const n = p['nonce'];
    const nc = typeof n === 'string' ? await readSelfToken(signer, tenantId, NONCE_TYP, n, now) : null;
    if (!nc || nc['aud'] !== issuer) return oauthError('invalid_nonce', 'a fresh c_nonce is needed');
    const got = await d.transact(NOBODY, t => t.credentials.redeemOffer(String(claims['sub']), held.did, now, CL.tokenTtlMs));
    if (!got || got.tenantId !== tenantId) return json({ error: 'invalid_token' }, 401, NO_STORE);
    if (!got.configurations.includes(config as WalletConfiguration)) return oauthError('unknown_credential_configuration', 'not offered');
    // the holder's copy: the same credential bound to their key, with its own id and the same status entry, signed again
    const kid = await signingKid(signer, tenantId);
    if (!kid) return oauthError('server_error', 'no signing key', 503);
    const base0 = Object.fromEntries(Object.entries(got.vc).filter(([k]) => k !== 'proof'));
    const subject = { ...(base0['credentialSubject'] as Json), id: held.did };
    const copy: Json = { ...base0, id: urnUuid(`${got.credentialId}:${held.did}`), credentialSubject: subject };
    const { vc, jwt } = await secure(signer, tenantId, issuer, kid, copy, now);
    return json({ credentials: [{ credential: config === 'OpenBadgeCredential_jwt_vc_json' ? jwt : vc }] }, 200, NO_STORE);
  };

  return async (req: Request): Promise<Response> => {
    const res = await answer(req);
    // HEAD: the headers of the GET, no body (phase-5 review S1-26)
    return req.method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
  };

  async function answer(req: Request): Promise<Response> {
    const url = new URL(req.url);
    let path = url.pathname;
    if (req.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: { ...CORS, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'authorization, content-type' },
      });
    let wellKnown: 'issuer' | 'as' | null = null;
    if (path.startsWith(`${WELL_KNOWN.issuer}/`)) [wellKnown, path] = ['issuer', path.slice(WELL_KNOWN.issuer.length)];
    else if (path.startsWith(`${WELL_KNOWN.authorizationServer}/`))
      [wellKnown, path] = ['as', path.slice(WELL_KNOWN.authorizationServer.length)];
    const get = req.method === 'GET' || req.method === 'HEAD';
    try {
      const st = new RegExp(`^${CRED_PATHS.status}/${TENANT}/(\\d{1,6})$`).exec(path);
      if (st && get && !wellKnown) return await status(st[1] ?? '', Number(st[2]));
      const m = new RegExp(`^${CRED_PATHS.issuers}/${TENANT}(?:/(jwks|token|nonce|credential|offers/([A-Za-z0-9_-]{16,128})))?$`).exec(
        path,
      );
      if (!m) return notFound();
      const t = m[1] ?? '';
      const what = m[2];
      if (wellKnown) return what || !get ? notFound() : wellKnown === 'issuer' ? await issuerMetadata(t) : await asMetadata(t);
      if (!what) return get ? await issuer(t) : notFound();
      if (what === 'jwks') return get ? await jwks(t) : notFound();
      if (what.startsWith('offers/')) return get ? await offerByReference(t, m[3] ?? '') : notFound();
      if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST', ...CORS } });
      if (what === 'token') return await token(t, req);
      if (what === 'nonce') return await nonce(t);
      return await credential(t, req);
    } catch {
      return json({ error: 'server_error' }, 500, NO_STORE);
    }
  }
}
