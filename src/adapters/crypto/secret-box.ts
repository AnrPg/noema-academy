/**
 * SecretBox with AES-256-GCM (WebCrypto; plan S1-SSO, docs/adr/079): a secret a tenant gives (an OIDC client secret, a
 * roster source's key) is sealed with the server's key (NOEMA_SECRETS_KEY: 32 bytes, base64) before it reaches the
 * database: "v1." + base64(iv) + "." + base64(ciphertext with its tag). A sealed value opens only with the same key.
 */
import { fromBase64, toBase64, utf8Bytes, utf8Text } from '../../kernel/bytes.ts';
import type { SecretBox } from '../../ports/sso.ts';

export function aesSecretBox(key: Uint8Array): SecretBox {
  if (key.length !== 32) throw new Error('NOEMA_SECRETS_KEY must be 32 bytes (base64)');
  const k = crypto.subtle.importKey('raw', new Uint8Array(key), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return {
    async seal(secret) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await k, new Uint8Array(utf8Bytes(secret))));
      return `v1.${toBase64(iv)}.${toBase64(ct)}`;
    },
    async open(sealed) {
      const m = /^v1\.([A-Za-z0-9+/=]+)\.([A-Za-z0-9+/=]+)$/.exec(sealed);
      const iv = m?.[1] ? fromBase64(m[1]) : null;
      const ct = m?.[2] ? fromBase64(m[2]) : null;
      if (!iv || !ct) return null;
      try {
        return utf8Text(
          new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(iv) }, await k, new Uint8Array(ct))),
        );
      } catch {
        return null;
      }
    },
  };
}

/** The box of NOEMA_SECRETS_KEY, or null when it is unset or not 32 bytes (secrets are then refused, never kept). */
export function secretBoxFrom(value: string | undefined): SecretBox | null {
  const key = value ? fromBase64(value.trim()) : null;
  return key && key.length === 32 ? aesSecretBox(key) : null;
}
