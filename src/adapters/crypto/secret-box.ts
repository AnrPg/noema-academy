/**
 * SecretBox with AES-256-GCM (WebCrypto; plan S1-SSO, docs/adr/079): a secret a tenant gives (an OIDC client secret, a
 * roster source's key, an LRS's credentials and the key of its pseudonyms) is sealed with the server's key before it
 * reaches the database. A sealed value opens only with the key that sealed it.
 *
 * A key ring (phase-4 review S1-R2-09), as NOEMA_RECORD_KEYS: NOEMA_SECRETS_KEY is either one key (32 bytes, base64),
 * whose id is `v1`, or a ring `id:base64,id:base64,…` (ids of letters and digits). The ring's first key seals; every key
 * of the ring opens what it sealed, so a key is rotated by putting a new one first, sealing again what the old one sealed
 * (tools/reseal_records.mjs), then taking the old one out.
 *  · the key `v1` seals "v1." + base64(iv) + "." + base64(ciphertext with its tag), as before the ring;
 *  · any other key seals "v2." + its id + "." + base64(iv) + "." + base64(ciphertext with its tag).
 */
import { fromBase64, toBase64, utf8Bytes, utf8Text } from '../../kernel/bytes.ts';
import type { SecretBox } from '../../ports/sso.ts';

/** a key of the ring: its id, and its 32 bytes */
export interface SecretKey {
  readonly id: string;
  readonly key: Uint8Array;
}

/** the id of the key one key alone has, and of the values sealed before the ring */
export const FIRST_SECRET_KEY_ID = 'v1';
const KEY_ID = /^[A-Za-z0-9]{1,32}$/;
const B64 = '[A-Za-z0-9+/=]+';
const SEALED_V1 = new RegExp(`^v1\\.(${B64})\\.(${B64})$`);
const SEALED_V2 = new RegExp(`^v2\\.([A-Za-z0-9]{1,32})\\.(${B64})\\.(${B64})$`);

/** The id of the key that sealed a value (null: not a sealed value). */
export function sealedKeyId(sealed: string): string | null {
  if (SEALED_V1.test(sealed)) return FIRST_SECRET_KEY_ID;
  return SEALED_V2.exec(sealed)?.[1] ?? null;
}

export type RingedSecretBox = SecretBox & {
  /** the id of the key that seals */
  readonly keyId: string;
};

export function aesSecretBox(keys: Uint8Array | readonly SecretKey[]): RingedSecretBox {
  const ring: readonly SecretKey[] = keys instanceof Uint8Array ? [{ id: FIRST_SECRET_KEY_ID, key: keys }] : keys;
  const first = ring[0];
  if (!first) throw new Error('NOEMA_SECRETS_KEY: no key');
  for (const k of ring) {
    if (k.key.length !== 32) throw new Error('NOEMA_SECRETS_KEY must be 32 bytes (base64)');
    if (!KEY_ID.test(k.id)) throw new Error('NOEMA_SECRETS_KEY: a key id is letters and digits');
  }
  if (new Set(ring.map(k => k.id)).size !== ring.length) throw new Error('NOEMA_SECRETS_KEY: a key id twice');
  const imported = new Map<string, Promise<CryptoKey>>();
  const keyOf = (id: string): Promise<CryptoKey> | null => {
    const k = ring.find(x => x.id === id);
    if (!k) return null;
    let p = imported.get(id);
    if (!p) {
      p = crypto.subtle.importKey('raw', new Uint8Array(k.key), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      imported.set(id, p);
    }
    return p;
  };
  return {
    keyId: first.id,
    async seal(secret) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const k = (await keyOf(first.id)) as CryptoKey;
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new Uint8Array(utf8Bytes(secret))));
      return first.id === FIRST_SECRET_KEY_ID ? `v1.${toBase64(iv)}.${toBase64(ct)}` : `v2.${first.id}.${toBase64(iv)}.${toBase64(ct)}`;
    },
    async open(sealed) {
      const v1 = SEALED_V1.exec(sealed);
      const v2 = v1 ? null : SEALED_V2.exec(sealed);
      const id = v1 ? FIRST_SECRET_KEY_ID : v2?.[1];
      const iv = v1?.[1] ?? v2?.[2];
      const ct = v1?.[2] ?? v2?.[3];
      const key = id ? keyOf(id) : null;
      const ivBytes = iv ? fromBase64(iv) : null;
      const ctBytes = ct ? fromBase64(ct) : null;
      if (!key || !ivBytes || !ctBytes) return null;
      try {
        return utf8Text(
          new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(ivBytes) }, await key, new Uint8Array(ctBytes))),
        );
      } catch {
        return null;
      }
    },
  };
}

/** The ring of NOEMA_SECRETS_KEY (one key, or `id:base64,…`), or null when it is unset or malformed. */
export function parseSecretRing(value: string | undefined): SecretKey[] | null {
  const text = value?.trim();
  if (!text) return null;
  if (!text.includes(':')) {
    const key = fromBase64(text);
    return key && key.length === 32 ? [{ id: FIRST_SECRET_KEY_ID, key }] : null;
  }
  const ring: SecretKey[] = [];
  for (const part of text
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)) {
    const at = part.indexOf(':');
    const id = part.slice(0, at);
    const key = fromBase64(part.slice(at + 1));
    if (at < 1 || !KEY_ID.test(id) || !key || key.length !== 32 || ring.some(k => k.id === id)) return null;
    ring.push({ id, key });
  }
  return ring.length ? ring : null;
}

/** The box of NOEMA_SECRETS_KEY, or null when it is unset or malformed (secrets are then refused, never kept). */
export function secretBoxFrom(value: string | undefined): RingedSecretBox | null {
  const ring = parseSecretRing(value);
  return ring ? aesSecretBox(ring) : null;
}
