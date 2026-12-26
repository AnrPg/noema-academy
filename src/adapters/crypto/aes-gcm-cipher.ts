/**
 * FieldCipher with AES-256-GCM (WebCrypto of Node; plan S1-ENR, docs/adr/077). A sealed value is
 * `fe1.<key id>.<iv, base64url>.<cipher text and tag, base64url>`; the context is the GCM's additional data. The ring's
 * first key seals; every key of the ring opens what it sealed, so a key is rotated by putting a new one first and keeping
 * the old one until nothing it sealed is left.
 *
 * The ring comes from NOEMA_RECORD_KEYS: `id:base64,id:base64,…` (32-byte keys; ids of letters and digits).
 */
import { NoemaError } from '../../kernel/errors.ts';
import type { FieldCipher } from '../../ports/field-cipher.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64u = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
const unb64u = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'base64url'));
const KEY_ID = /^[A-Za-z0-9]{1,16}$/;

export interface RawKey {
  readonly id: string;
  readonly bytes: Uint8Array;
}

/** The ring from its text (NOEMA_RECORD_KEYS); throws for a malformed one. */
export function parseKeyRing(text: string): RawKey[] {
  const keys = text
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(part => {
      const at = part.indexOf(':');
      const id = part.slice(0, at);
      const bytes = new Uint8Array(Buffer.from(part.slice(at + 1), 'base64'));
      if (at < 1 || !KEY_ID.test(id) || bytes.length !== 32) throw new Error('NOEMA_RECORD_KEYS: each key is id:base64 of 32 bytes');
      return { id, bytes };
    });
  if (!keys.length) throw new Error('NOEMA_RECORD_KEYS: no key');
  if (new Set(keys.map(k => k.id)).size !== keys.length) throw new Error('NOEMA_RECORD_KEYS: a key id twice');
  return keys;
}

/** The cipher of a ring (its keys are imported on first use, so the server is made synchronously). */
export function aesGcmCipher(ring: readonly RawKey[]): FieldCipher {
  const first = ring[0];
  if (!first) throw new Error('a cipher needs a key');
  let imported: Promise<Map<string, CryptoKey>> | null = null;
  const keyring = (): Promise<Map<string, CryptoKey>> =>
    (imported ??= (async () => {
      const keys = new Map<string, CryptoKey>();
      for (const k of ring)
        keys.set(
          k.id,
          await crypto.subtle.importKey('raw', k.bytes as Uint8Array<ArrayBuffer>, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']),
        );
      return keys;
    })());
  const unreadable = (): NoemaError => new NoemaError('invariant.failed', 'a sealed value does not open (another key, or another row)');
  return {
    keyId: first.id,
    async seal(plain, context) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = (await keyring()).get(first.id) as CryptoKey;
      const ct = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, key, enc.encode(plain)),
      );
      return `fe1.${first.id}.${b64u(iv)}.${b64u(ct)}`;
    },
    async open(sealed, context) {
      const [v, id, iv, ct] = sealed.split('.');
      const key = id ? (await keyring()).get(id) : undefined;
      if (v !== 'fe1' || !key || !iv || !ct) throw unreadable();
      try {
        const out = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: unb64u(iv) as Uint8Array<ArrayBuffer>, additionalData: enc.encode(context) },
          key,
          unb64u(ct) as Uint8Array<ArrayBuffer>,
        );
        return dec.decode(out);
      } catch {
        throw unreadable();
      }
    },
  };
}

/** A cipher with a key made now (a server without a database, tests): what it seals opens only in this process. */
export const ephemeralCipher = (): FieldCipher => aesGcmCipher([{ id: 'eph', bytes: crypto.getRandomValues(new Uint8Array(32)) }]);
