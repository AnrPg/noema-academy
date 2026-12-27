/**
 * The encodings verifiable credentials use (plan C1-CRED, docs/adr/104), pure and without dependencies:
 *
 *  · JCS, the JSON Canonicalization Scheme (RFC 8785): keys sorted by their UTF-16 code units, no white space, numbers
 *    and strings as ECMAScript writes them — what eddsa-jcs-2022 hashes.
 *  · base58-btc and Multibase (`z…`), Multikey for an Ed25519 public key (the multicodec prefix 0xed 0x01), as the
 *    Controlled Identifiers v1.0 and Data Integrity EdDSA Cryptosuites v1.0 Recommendations write them.
 *  · base64url without padding (RFC 4648 §5), for JWS (RFC 7515) and the status list's Multibase `u…`.
 */

/** RFC 8785: the canonical JSON of a value (undefined members are left out, as JSON.stringify does). */
export function jcs(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('JCS: a number must be finite');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(v => (v === undefined ? 'null' : jcs(v))).join(',')}]`;
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter(k => o[k] !== undefined)
      .sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${jcs(o[k])}`).join(',')}}`;
  }
  throw new Error(`JCS: ${typeof value} is not JSON`);
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58btc(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const b of bytes) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) {
      carry += (digits[i] ?? 0) << 8;
      digits[i] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '';
  for (const b of bytes) {
    if (b !== 0) break;
    out += '1';
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i] ?? 0] ?? '';
  return out;
}

export function fromBase58btc(text: string): Uint8Array | null {
  const bytes: number[] = [];
  for (const ch of text) {
    const v = B58.indexOf(ch);
    if (v < 0) return null;
    let carry = v;
    for (let i = 0; i < bytes.length; i++) {
      carry += (bytes[i] ?? 0) * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const ch of text) {
    if (ch !== '1') break;
    bytes.push(0);
  }
  return Uint8Array.from(bytes.reverse());
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const left = bytes.length - i;
    out += (B64URL[(n >> 18) & 63] ?? '') + (B64URL[(n >> 12) & 63] ?? '');
    if (left > 1) out += B64URL[(n >> 6) & 63] ?? '';
    if (left > 2) out += B64URL[n & 63] ?? '';
  }
  return out;
}

export function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of text) {
    acc = (acc << 6) | B64URL.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
export const b64urlJson = (v: unknown): string => base64url(utf8(JSON.stringify(v)));

/** Multikey of an Ed25519 public key (32 bytes): `z6Mk…` */
export function ed25519Multikey(raw: Uint8Array): string {
  const b = new Uint8Array(raw.length + 2);
  b.set([0xed, 0x01]);
  b.set(raw, 2);
  return `z${base58btc(b)}`;
}

/** The Ed25519 public key (32 bytes) of a Multikey, or null when it is not one. */
export function fromEd25519Multikey(mk: string): Uint8Array | null {
  if (!mk.startsWith('z')) return null;
  const b = fromBase58btc(mk.slice(1));
  return b && b.length === 34 && b[0] === 0xed && b[1] === 0x01 ? b.slice(2) : null;
}

export const concat = (...parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export const hexToBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], h => Number.parseInt(h, 16));
