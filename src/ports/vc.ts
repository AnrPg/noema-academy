/**
 * VcCrypto (plan C1-CRED, docs/adr/104, 105): what the verifiable credentials need beyond the Signer — GZIP for a
 * Bitstring Status List's bits (W3C Bitstring Status List v1.0 §3.1: the list is GZIP-compressed), and checking a JOSE
 * signature by a key someone else holds (a wallet's proof of possession, OID4VCI 1.0 §F.1; a credential presented to
 * the public check). The application imports no runtime module; the composition wires an adapter.
 */
export interface PublicJwk {
  readonly kty: string;
  readonly crv?: string;
  readonly x?: string;
  readonly y?: string;
}

export interface VcCrypto {
  /** GZIP (RFC 1952) of the bytes */
  gzip(data: Uint8Array): Uint8Array;
  /** the bytes of a GZIP stream, at most `maxBytes` of them (null: not GZIP, or longer) */
  gunzip(data: Uint8Array, maxBytes: number): Uint8Array | null;
  /**
   * Whether `signature` signs `data` under the public key: `EdDSA` (an OKP Ed25519 key, RFC 8037) or `ES256` (an EC
   * P-256 key, the JWS form r‖s of RFC 7518 §3.4). Any other algorithm or key: false.
   */
  verify(alg: string, jwk: PublicJwk, data: Uint8Array, signature: Uint8Array): Promise<boolean>;
}
