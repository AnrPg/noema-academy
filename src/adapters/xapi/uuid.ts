/** SHA-1 and UUID v5 (RFC 4122 §4.3), synchronous and dependency-free: every id of the xAPI export is a UUID v5 of its content. */

/** the noema-academy namespace of every UUID v5 of the export */
export const NS = '6f1d4a52-7c1e-5b0a-9e43-2a8d1c7b3f60';

export function sha1(bytes: Uint8Array): Uint8Array {
  const ml = bytes.length,
    nb = ((ml + 9 + 63) >> 6) << 6,
    m = new Uint8Array(nb);
  m.set(bytes);
  m[ml] = 0x80;
  const bits = ml * 8,
    dv = new DataView(m.buffer);
  dv.setUint32(nb - 4, bits >>> 0);
  dv.setUint32(nb - 8, Math.floor(bits / 4294967296));
  let h0 = 0x67452301,
    h1 = 0xefcdab89,
    h2 = 0x98badcfe,
    h3 = 0x10325476,
    h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80),
    rol = (x: number, n: number): number => (x << n) | (x >>> (32 - n));
  for (let o = 0; o < nb; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rol((w[i - 3] ?? 0) ^ (w[i - 8] ?? 0) ^ (w[i - 14] ?? 0) ^ (w[i - 16] ?? 0), 1);
    let a = h0,
      b = h1,
      c = h2,
      d = h3,
      e = h4;
    for (let i = 0; i < 80; i++) {
      const f =
        i < 20
          ? ((b & c) | (~b & d)) + 0x5a827999
          : i < 40
            ? (b ^ c ^ d) + 0x6ed9eba1
            : i < 60
              ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc
              : (b ^ c ^ d) + 0xca62c1d6;
      const t = (rol(a, 5) + f + e + (w[i] ?? 0)) >>> 0;
      e = d;
      d = c;
      c = rol(b, 30) >>> 0;
      b = a;
      a = t;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20),
    ov = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((x, i) => {
    ov.setUint32(i * 4, x);
  });
  return out;
}

export const hex = (b: Uint8Array): string => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

export function uuid5(name: unknown, ns: string = NS): string {
  const nsb = Uint8Array.from((ns.replace(/-/g, '').match(/../g) ?? []).map(x => parseInt(x, 16)));
  const nb = new TextEncoder().encode(String(name)),
    all = new Uint8Array(16 + nb.length);
  all.set(nsb);
  all.set(nb, 16);
  const h = sha1(all).slice(0, 16);
  h[6] = ((h[6] ?? 0) & 0x0f) | 0x50;
  h[8] = ((h[8] ?? 0) & 0x3f) | 0x80;
  const x = hex(h);
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
