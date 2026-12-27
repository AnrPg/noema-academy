/**
 * A QR code of a short text (ISO/IEC 18004), for the board's check-in and a live lesson's join (docs/adr/081): byte mode,
 * error correction level M, versions 1–10 (up to 213 bytes), the mask with the lowest penalty. No library: the app's
 * pieces carry nothing they do not need, and the code is only ever drawn, never read here.
 *
 *   qrModules('https://…') → boolean[][] (true: dark), row by row
 *   qrPath(modules)        → an SVG path of the dark modules, in a box of size + 8 (a quiet zone of 4)
 */

/** error-correction codewords per block and the number of blocks, level M, by version (index 0: version 1) */
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
export const QR_MAX_VERSION = 10;

/** a product in GF(2^8) modulo x^8 + x^4 + x^3 + x^2 + 1 */
function mul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** the Reed–Solomon generator of this degree (its coefficients, highest first, the leading 1 left out) */
function divisor(degree: number): number[] {
  const out = new Array<number>(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = mul(out[j] ?? 0, root);
      if (j + 1 < degree) out[j] = (out[j] ?? 0) ^ (out[j + 1] ?? 0);
    }
    root = mul(root, 0x02);
  }
  return out;
}

/** the error-correction codewords of a block of data */
export function rsRemainder(data: readonly number[], degree: number): number[] {
  const div = divisor(degree);
  const out = new Array<number>(degree).fill(0);
  for (const b of data) {
    const factor = b ^ (out.shift() ?? 0);
    out.push(0);
    div.forEach((c, i) => {
      out[i] = (out[i] ?? 0) ^ mul(c, factor);
    });
  }
  return out;
}

const rawModules = (v: number): number => {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
};
const dataCodewords = (v: number): number => Math.floor(rawModules(v) / 8) - (ECC_PER_BLOCK[v - 1] ?? 0) * (BLOCKS[v - 1] ?? 0);

function alignments(v: number): number[] {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let pos = v * 4 + 17 - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** the data codewords of the text at this version: byte mode, its length, the bytes, the terminator and the padding */
function encode(bytes: Uint8Array, v: number): number[] | null {
  const cap = dataCodewords(v) * 8;
  const bits: number[] = [];
  const put = (val: number, n: number): void => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  if (bits.length > cap) return null;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  return out;
}

/** the codewords with their error correction, blocks interleaved */
function withEcc(data: readonly number[], v: number): number[] {
  const nb = BLOCKS[v - 1] ?? 1,
    ecc = ECC_PER_BLOCK[v - 1] ?? 0;
  const raw = Math.floor(rawModules(v) / 8);
  const short = nb - (raw % nb),
    shortLen = Math.floor(raw / nb);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const len = shortLen - ecc + (i < short ? 0 : 1);
    const d = data.slice(k, k + len);
    k += len;
    blocks.push([...d, ...(i < short ? [0] : []), ...rsRemainder(d, ecc)]);
  }
  const out: number[] = [];
  for (let i = 0; i < (blocks[0]?.length ?? 0); i++)
    blocks.forEach((b, j) => {
      if (i !== shortLen - ecc || j >= short) out.push(b[i] ?? 0);
    });
  return out;
}

/** the modules of a QR code of `text` (row by row, true: dark); throws when it holds more than version 10 can */
export function qrModules(text: string, forceMask?: number): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let v = 1,
    data: number[] | null = null;
  for (; v <= QR_MAX_VERSION; v++) if ((data = encode(bytes, v))) break;
  if (!data) throw new RangeError('qr: the text is too long');
  const size = v * 4 + 17;
  const m: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean): void => {
    const row = m[y],
      f = fixed[y];
    if (!row || !f || x < 0 || x >= size) return;
    row[x] = dark;
    f[x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const)
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (cy + dy >= 0 && cy + dy < size) set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
  const al = alignments(v),
    last = al.length - 1;
  al.forEach((ax, i) => {
    al.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    });
  });
  const format = (mask: number): void => {
    const d = (0 << 3) | mask; // level M is 00
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((d << 10) | rem) ^ 0x5412;
    const bit = (i: number): boolean => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0,
        a = size - 11 + (i % 3),
        b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  const words = withEcc(data, v);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j,
          up = ((right + 1) & 2) === 0,
          y = up ? size - 1 - vert : vert;
        const row = m[y];
        if (!row || fixed[y]?.[x] || k >= words.length * 8) continue;
        row[x] = (((words[k >>> 3] ?? 0) >>> (7 - (k & 7))) & 1) !== 0;
        k++;
      }
  }
  const flip = (mask: number): void => {
    const f = MASKS[mask] ?? (() => false);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]?.[x] && f(x, y)) (m[y] as boolean[])[x] = !m[y]?.[x];
  };
  let best = 0,
    least = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    if (forceMask !== undefined && mask !== forceMask) continue;
    flip(mask);
    format(mask);
    const p = penalty(m);
    if (p < least) [best, least] = [mask, p];
    flip(mask);
  }
  flip(best);
  format(best);
  return m;
}

/** rules 1, 2 and 4 of the standard's penalty (enough to pick a readable mask) */
function penalty(m: readonly (readonly boolean[])[]): number {
  const n = m.length;
  let p = 0,
    dark = 0;
  const runs = (get: (i: number) => boolean): void => {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) p += run - 2;
        run = 1;
      }
    }
  };
  for (let y = 0; y < n; y++) {
    runs(x => !!m[y]?.[x]);
    runs(x => !!m[x]?.[y]);
    for (let x = 0; x < n; x++) {
      const c = !!m[y]?.[x];
      if (c) dark++;
      if (x < n - 1 && y < n - 1 && c === !!m[y]?.[x + 1] && c === !!m[y + 1]?.[x] && c === !!m[y + 1]?.[x + 1]) p += 3;
    }
  }
  return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
}

/** an SVG path of the dark modules, shifted by the quiet zone (4): draw it in a viewBox of 0 0 (size + 8) (size + 8) */
export function qrPath(m: readonly (readonly boolean[])[]): string {
  let d = '';
  m.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) d += `M${String(x + 4)} ${String(y + 4)}h1v1h-1z`;
    });
  });
  return d;
}
