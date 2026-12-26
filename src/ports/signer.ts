/**
 * Signer (plan U1-GRAD, docs/adr/102; C1-CRED signs its credentials with it): signs bytes as an institution with
 * Ed25519 (RFC 8032; deterministic, so the same bytes always get the same signature), with the tenant's own key when
 * the deployment holds one, else the deployment's; and publishes the public keys (JWK, RFC 8037) a verifier checks with.
 * The keys come from the secret NOEMA_SIGNING_KEYS, never from the repository.
 */
export interface SignerJwk {
  readonly kty: 'OKP';
  readonly crv: 'Ed25519';
  readonly x: string;
  readonly kid: string;
  readonly alg: 'EdDSA';
  readonly use: 'sig';
}

export interface Signature {
  readonly alg: 'EdDSA';
  readonly kid: string;
  /** base64url */
  readonly value: string;
}

export interface Signer {
  /** Sign as the tenant (its own key first, else the deployment's). */
  sign(tenantId: string, data: Uint8Array): Promise<Signature>;
  /** Whether the signature is valid under one of the tenant's keys (the old ones still published too). */
  verify(tenantId: string, data: Uint8Array, sig: Signature): Promise<boolean>;
  /** The public keys a verifier of the tenant's signatures uses: its own, then the deployment's. */
  keys(tenantId: string): Promise<readonly SignerJwk[]>;
}
