/**
 * VcCrypto over Node's zlib and WebCrypto (plan C1-CRED, docs/adr/104, 105). No dependency: GZIP is zlib's, Ed25519 and
 * ECDSA P-256 are WebCrypto's.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import type { PublicJwk, VcCrypto } from '../../ports/vc.ts';

const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

export function nodeVcCrypto(): VcCrypto {
  return {
    gzip: data => new Uint8Array(gzipSync(data)),
    gunzip(data, maxBytes) {
      try {
        return new Uint8Array(gunzipSync(data, { maxOutputLength: maxBytes }));
      } catch {
        return null;
      }
    },
    async verify(alg, jwk: PublicJwk, data, signature) {
      try {
        if (alg === 'EdDSA' && jwk.kty === 'OKP' && jwk.crv === 'Ed25519' && jwk.x) {
          const key = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, { name: 'Ed25519' }, false, [
            'verify',
          ]);
          return await crypto.subtle.verify({ name: 'Ed25519' }, key, buf(signature), buf(data));
        }
        if (alg === 'ES256' && jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.x && jwk.y) {
          const key = await crypto.subtle.importKey(
            'jwk',
            { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y },
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['verify'],
          );
          return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, buf(signature), buf(data));
        }
        return false;
      } catch {
        return false;
      }
    },
  };
}
