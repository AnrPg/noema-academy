/**
 * Making and checking verifiable credentials (plan C1-CRED, docs/adr/104, 105): what the operations (credentials.ts) and
 * the public endpoints (endpoints.ts) share. A credential is an Open Badges 3.0 OpenBadgeCredential (W3C VC 2.0) secured
 * twice by the institution's key through the Signer port — an embedded Data Integrity proof (eddsa-jcs-2022) and a
 * VC-JWT (EdDSA) — whose verification methods the issuer's profile publishes. Nothing here reads a store.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import { CRED_PATHS } from '../../../../contracts/credentials.ts';
import type { Signer } from '../../../../ports/signer.ts';
import type { PublicJwk, VcCrypto } from '../../../../ports/vc.ts';
import { hashData, jwtParts, methodId, proofConfig, withProof, type Json } from '../../domain/vc/credential.ts';
import { base64url, ed25519Multikey, fromBase58btc, fromBase64url, utf8 } from '../../domain/vc/encoding.ts';

/** the key that signs for the tenant now: the first of its keys */
export async function signingKid(signer: Signer, tenantId: string): Promise<string | null> {
  return (await signer.keys(tenantId))[0]?.kid ?? null;
}

/** The document secured: its Data Integrity proof and its VC-JWT, signed by the tenant's key `kid`. */
export async function secure(
  signer: Signer,
  tenantId: string,
  issuer: string,
  kid: string,
  doc: Json,
  created: number,
  withJwt = true,
): Promise<{ vc: Json; jwt: string }> {
  const config = proofConfig(doc, { verificationMethod: methodId(issuer, kid), created });
  const sig = await signer.sign(tenantId, hashData(doc, config));
  if (sig.kid !== kid) throw new Error(`the signer signed with ${sig.kid}, not ${kid}`);
  const raw = fromBase64url(sig.value);
  if (!raw) throw new Error('the signer gave no signature');
  const vc = withProof(doc, config, raw);
  if (!withJwt) return { vc, jwt: '' };
  const parts = jwtParts(doc, methodId(issuer, `${kid}-jwk`));
  const js = await signer.sign(tenantId, utf8(parts.signingInput));
  return { vc, jwt: `${parts.signingInput}.${js.value}` };
}

/** The tenant's keys as the issuer's profile lists them: a Multikey and a JsonWebKey each. */
export async function issuerKeys(signer: Signer, tenantId: string): Promise<{ kid: string; multikey: string; jwk: Json }[]> {
  return (await signer.keys(tenantId)).flatMap(k => {
    const x = fromBase64url(k.x);
    return x
      ? [{ kid: k.kid, multikey: ed25519Multikey(x), jwk: { kty: k.kty, crv: k.crv, x: k.x, kid: `${k.kid}-jwk`, alg: k.alg } }]
      : [];
  });
}

/** where a credential of ours points: its tenant (from the issuer's id) and its status list and index */
export interface Located {
  readonly tenantId: string;
  readonly list: number | null;
  readonly index: number | null;
}

/** The tenant of an issuer id or a status list URL of this server, and the status entry of a credential (null: not ours). */
export function locate(apiBase: string, vc: Json): Located | null {
  const base = apiBase.replace(/\/+$/, '');
  const issuer = vc['issuer'];
  const iss = typeof issuer === 'string' ? issuer : typeof issuer === 'object' && issuer ? (issuer as { id?: unknown }).id : undefined;
  if (typeof iss !== 'string' || !iss.startsWith(`${base}${CRED_PATHS.issuers}/`)) return null;
  const tenantId = iss.slice(`${base}${CRED_PATHS.issuers}/`.length);
  if (!/^tn_[A-Za-z0-9_-]{6,64}$/.test(tenantId)) return null;
  const st = vc['credentialStatus'] as { statusListCredential?: unknown; statusListIndex?: unknown } | undefined;
  const url = typeof st?.statusListCredential === 'string' ? st.statusListCredential : '';
  const m = new RegExp(`^${escapeRe(`${base}${CRED_PATHS.status}/${tenantId}/`)}(\\d{1,6})$`).exec(url);
  const index = typeof st?.statusListIndex === 'string' && /^\d{1,7}$/.test(st.statusListIndex) ? Number(st.statusListIndex) : null;
  return { tenantId, list: m ? Number(m[1]) : null, index };
}
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a credential's Data Integrity proof (eddsa-jcs-2022) holds under the tenant's published keys. */
export async function proofHolds(signer: Signer, tenantId: string, issuer: string, vc: Json): Promise<boolean> {
  const proof = vc['proof'] as Record<string, unknown> | undefined;
  if (!proof || proof['type'] !== 'DataIntegrityProof' || proof['cryptosuite'] !== 'eddsa-jcs-2022') return false;
  const value = proof['proofValue'];
  const method = proof['verificationMethod'];
  if (typeof value !== 'string' || !value.startsWith('z') || typeof method !== 'string' || !method.startsWith(`${issuer}#`)) return false;
  const raw = fromBase58btc(value.slice(1));
  if (!raw || raw.length !== 64) return false;
  const doc = Object.fromEntries(Object.entries(vc).filter(([k]) => k !== 'proof'));
  const config = Object.fromEntries(Object.entries(proof).filter(([k]) => k !== 'proofValue'));
  return signer.verify(tenantId, hashData(doc, config), { alg: 'EdDSA', kid: method.slice(issuer.length + 1), value: base64url(raw) });
}

/** A compact JWS read: its header, payload, signing input and signature (null: not a compact JWS of JSON). */
export function readJws(compact: string): { header: Json; payload: Json; signingInput: string; signature: Uint8Array } | null {
  const parts = compact.trim().split('.');
  if (parts.length !== 3) return null;
  const [h = '', p = '', s = ''] = parts;
  const json = (x: string): Json | null => {
    const b = fromBase64url(x);
    if (!b) return null;
    try {
      const v: unknown = JSON.parse(new TextDecoder().decode(b));
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null;
    } catch {
      return null;
    }
  };
  const header = json(h);
  const payload = json(p);
  const signature = fromBase64url(s);
  return header && payload && signature ? { header, payload, signingInput: `${h}.${p}`, signature } : null;
}

/** Whether a VC-JWT of ours holds under the tenant's keys (its kid `<issuer>#<kid>-jwk`). */
export async function jwtHolds(signer: Signer, tenantId: string, issuer: string, compact: string): Promise<Json | null> {
  const j = readJws(compact);
  if (!j || j.header['alg'] !== 'EdDSA' || typeof j.header['kid'] !== 'string') return null;
  const kid = j.header['kid'];
  if (!kid.startsWith(`${issuer}#`) || !kid.endsWith('-jwk')) return null;
  const ok = await signer.verify(tenantId, utf8(j.signingInput), {
    alg: 'EdDSA',
    kid: kid.slice(issuer.length + 1, -'-jwk'.length),
    value: base64url(j.signature),
  });
  return ok ? j.payload : null;
}

/* ── tokens the server signs for itself (stateless c_nonce and access tokens, OID4VCI 1.0) ─────────────────────── */

/** A short JWS of the tenant's key over claims (an access token, a c_nonce). */
export async function selfToken(signer: Signer, tenantId: string, typ: string, claims: Json): Promise<string> {
  const input = `${base64url(utf8(JSON.stringify({ alg: 'EdDSA', typ })))}.${base64url(utf8(JSON.stringify(claims)))}`;
  // the header names no key: the token comes back only to this server, which tries the tenant's keys
  return `${input}.${(await signer.sign(tenantId, utf8(input))).value}`;
}

/** The claims of a token this server signed for the tenant, of this type, not expired (null: not so). */
export async function readSelfToken(signer: Signer, tenantId: string, typ: string, token: string, now: number): Promise<Json | null> {
  const j = readJws(token);
  if (!j || j.header['alg'] !== 'EdDSA' || j.header['typ'] !== typ) return null;
  const exp = j.payload['exp'];
  if (typeof exp !== 'number' || exp * 1000 <= now) return null;
  for (const k of await signer.keys(tenantId))
    if (await signer.verify(tenantId, utf8(j.signingInput), { alg: 'EdDSA', kid: k.kid, value: base64url(j.signature) })) return j.payload;
  return null;
}

/* ── a wallet's key (OID4VCI 1.0 Appendix F.1: the jwt proof) ──────────────────────────────────────────────────── */

/** The public key of a did:jwk, a did:key (Ed25519) or a JWK, and the DID the copy is bound to (null: none of these). */
export function holderKey(header: Json): { did: string; jwk: PublicJwk } | null {
  const jwk = header['jwk'];
  const kid = header['kid'];
  if (jwk && typeof jwk === 'object' && !Array.isArray(jwk)) {
    const k = jwk as Record<string, unknown>;
    if ('d' in k) return null;
    const pub = publicOf(k);
    return pub ? { did: `did:jwk:${base64url(utf8(JSON.stringify(pub)))}`, jwk: pub } : null;
  }
  if (typeof kid !== 'string') return null;
  const did = kid.split('#')[0] ?? '';
  if (did.startsWith('did:jwk:')) {
    const b = fromBase64url(did.slice('did:jwk:'.length));
    if (!b) return null;
    try {
      const pub = publicOf(JSON.parse(new TextDecoder().decode(b)) as Record<string, unknown>);
      return pub ? { did, jwk: pub } : null;
    } catch {
      return null;
    }
  }
  if (did.startsWith('did:key:z6Mk')) {
    const raw = fromBase58btc(did.slice('did:key:z'.length));
    if (!raw || raw.length !== 34 || raw[0] !== 0xed || raw[1] !== 0x01) return null;
    return { did, jwk: { kty: 'OKP', crv: 'Ed25519', x: base64url(raw.slice(2)) } };
  }
  return null;
}
function publicOf(k: Record<string, unknown>): PublicJwk | null {
  if (k['kty'] === 'OKP' && k['crv'] === 'Ed25519' && typeof k['x'] === 'string') return { kty: 'OKP', crv: 'Ed25519', x: k['x'] };
  if (k['kty'] === 'EC' && k['crv'] === 'P-256' && typeof k['x'] === 'string' && typeof k['y'] === 'string')
    return { kty: 'EC', crv: 'P-256', x: k['x'], y: k['y'] };
  return null;
}

/** Whether a holder's proof JWT is signed by the key it names. */
export async function holderProofHolds(vc: VcCrypto, compact: string): Promise<{ header: Json; payload: Json; did: string } | null> {
  const j = readJws(compact);
  if (!j) return null;
  const alg = j.header['alg'];
  const key = holderKey(j.header);
  if (typeof alg !== 'string' || !key) return null;
  return (await vc.verify(alg, key.jwk, utf8(j.signingInput), j.signature)) ? { header: j.header, payload: j.payload, did: key.did } : null;
}

export const digestOf = (bytes: Uint8Array): string => sha256Hex(bytes);
