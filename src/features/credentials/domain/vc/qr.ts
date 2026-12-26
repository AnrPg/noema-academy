/**
 * A QR code (ISO/IEC 18004:2015, Model 2) for the check address printed on a certificate (plan C1-CRED, docs/adr/104):
 * byte mode, versions 1–10, every error-correction level, the mask with the lowest penalty. Pure and deterministic: the
 * same text and level always give the same modules, so a certificate prints the same bytes every time. No dependency.
 */

export type QrLevel = 'L' | 'M' | 'Q' | 'H';

/** The modules, row by row (true: dark), without the quiet zone (4 modules a printer leaves around it). */
export interface QrCode {
  readonly version: number;
  readonly size: number;
  readonly level: QrLevel;
  readonly mask: number;
  readonly modules: readonly (readonly boolean[])[];
}

const MAX_VERSION = 10;
const LEVEL_INDEX: Readonly<Record<QrLevel, number>> = { L: 0, M: 1, Q: 2, H: 3 };
/** the format's two bits of each level */
const LEVEL_BITS: Readonly<Record<QrLevel, number>> = { L: 1, M: 0, Q: 3, H: 2 };
/** error-correction codewords per block, by level then version (1–10) */
const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
] as const;
/** blocks, by level then version (1–10) */
const BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
] as const;

const at = (xs: readonly number[], i: number): number => xs[i] ?? 0;
const bit = (x: number, i: number): boolean => ((x >>> i) & 1) !== 0;

/** modules that hold data (all but the function patterns), for a version */
function rawDataModules(ver: number): number {
  let n = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const align = Math.floor(ver / 7) + 2;
    n -= (25 * align - 10) * align - 55;
    if (ver >= 7) n -= 36;
  }
  return n;
}
const dataCodewords = (ver: number, level: QrLevel): number =>
  Math.floor(rawDataModules(ver) / 8) -
  at(ECC_PER_BLOCK[LEVEL_INDEX[level]] ?? [], ver - 1) * at(BLOCKS[LEVEL_INDEX[level]] ?? [], ver - 1);

/* ── Reed–Solomon over GF(2⁸), the polynomial 0x11d ──────────────────────────────────────────────────────────────── */

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}
function rsDivisor(degree: number): number[] {
  const out: number[] = new Array<number>(degree - 1).fill(0);
  out.push(1);
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < out.length; j++) {
      out[j] = gfMul(at(out, j), root);
      if (j + 1 < out.length) out[j] = at(out, j) ^ at(out, j + 1);
    }
    root = gfMul(root, 0x02);
  }
  return out;
}
function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const out: number[] = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (out.shift() ?? 0);
    out.push(0);
    divisor.forEach((c, i) => {
      out[i] = at(out, i) ^ gfMul(c, factor);
    });
  }
  return out;
}

/* ── the codewords ───────────────────────────────────────────────────────────────────────────────────────────────── */

function codewords(bytes: Uint8Array, ver: number, level: QrLevel): number[] {
  const bits: number[] = [];
  const put = (v: number, n: number): void => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(ver, level) * 8;
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // split into blocks, add each block's error correction, interleave
  const nBlocks = at(BLOCKS[LEVEL_INDEX[level]] ?? [], ver - 1);
  const eccLen = at(ECC_PER_BLOCK[LEVEL_INDEX[level]] ?? [], ver - 1);
  const raw = Math.floor(rawDataModules(ver) / 8);
  const short = nBlocks - (raw % nBlocks);
  const shortLen = Math.floor(raw / nBlocks);
  const divisor = rsDivisor(eccLen);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < nBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < short ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, divisor);
    if (i < short) dat.push(0);
    blocks.push([...dat, ...ecc]);
  }
  const out: number[] = [];
  for (let i = 0; i < (blocks[0]?.length ?? 0); i++)
    blocks.forEach((b, j) => {
      if (i !== shortLen - eccLen || j >= short) out.push(at(b, i));
    });
  return out;
}

/* ── the matrix ──────────────────────────────────────────────────────────────────────────────────────────────────── */

function alignmentPositions(ver: number): number[] {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2;
  const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let pos = ver * 4 + 10; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

const maskAt = (mask: number, x: number, y: number): boolean => {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
};

class Grid {
  readonly m: boolean[][];
  readonly fn: boolean[][];
  readonly size: number;
  constructor(size: number) {
    this.size = size;
    this.m = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }
  get(x: number, y: number): boolean {
    return this.m[y]?.[x] === true;
  }
  set(x: number, y: number, dark: boolean): void {
    const row = this.m[y];
    if (row) row[x] = dark;
  }
  fix(x: number, y: number, dark: boolean): void {
    this.set(x, y, dark);
    const row = this.fn[y];
    if (row) row[x] = true;
  }
  isFn(x: number, y: number): boolean {
    return this.fn[y]?.[x] === true;
  }
}

function functionPatterns(g: Grid, ver: number): void {
  const size = g.size;
  for (let i = 0; i < size; i++) {
    g.fix(6, i, i % 2 === 0);
    g.fix(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const)
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) g.fix(x, y, d !== 2 && d !== 4);
      }
  const pos = alignmentPositions(ver);
  const last = pos.length - 1;
  pos.forEach((px, i) => {
    pos.forEach((py, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) g.fix(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    });
  });
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      g.fix(a, b, bit(bits, i));
      g.fix(b, a, bit(bits, i));
    }
  }
}

function formatBits(g: Grid, level: QrLevel, mask: number): void {
  const size = g.size;
  const data = (LEVEL_BITS[level] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  for (let i = 0; i <= 5; i++) g.fix(8, i, bit(bits, i));
  g.fix(8, 7, bit(bits, 6));
  g.fix(8, 8, bit(bits, 7));
  g.fix(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i++) g.fix(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i++) g.fix(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i++) g.fix(8, size - 15 + i, bit(bits, i));
  g.fix(8, size - 8, true);
}

function placeData(g: Grid, data: readonly number[]): void {
  const size = g.size;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!g.isFn(x, y) && i < data.length * 8) {
          g.set(x, y, bit(at(data, i >>> 3), 7 - (i & 7)));
          i++;
        }
      }
  }
}

function applyMask(g: Grid, mask: number): void {
  for (let y = 0; y < g.size; y++) for (let x = 0; x < g.size; x++) if (!g.isFn(x, y) && maskAt(mask, x, y)) g.set(x, y, !g.get(x, y));
}

const FINDER_A = [true, false, true, true, true, false, true, false, false, false, false];
const FINDER_B = [false, false, false, false, true, false, true, true, true, false, true];

/** the penalty of ISO/IEC 18004 §7.8.3 (runs, 2×2 blocks, finder-like patterns, balance) */
function penalty(g: Grid): number {
  const size = g.size;
  let p = 0;
  const line = (get: (i: number) => boolean): void => {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) p += 3 + (run - 5);
        run = 1;
      }
    }
    for (let i = 0; i + 11 <= size; i++) {
      let a = true;
      let b = true;
      for (let k = 0; k < 11; k++) {
        if (get(i + k) !== FINDER_A[k]) a = false;
        if (get(i + k) !== FINDER_B[k]) b = false;
      }
      if (a) p += 40;
      if (b) p += 40;
    }
  };
  for (let y = 0; y < size; y++) line(x => g.get(x, y));
  for (let x = 0; x < size; x++) line(y => g.get(x, y));
  for (let y = 0; y + 1 < size; y++)
    for (let x = 0; x + 1 < size; x++) {
      const c = g.get(x, y);
      if (c === g.get(x + 1, y) && c === g.get(x, y + 1) && c === g.get(x + 1, y + 1)) p += 3;
    }
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (g.get(x, y)) dark++;
  const total = size * size;
  p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return p;
}

/** The QR code of a text (UTF-8, byte mode) at a level; null when it does not fit in version 10. */
export function qrEncode(text: string, level: QrLevel = 'M'): QrCode | null {
  const bytes = new TextEncoder().encode(text);
  let ver = 1;
  while (ver <= MAX_VERSION && 4 + (ver <= 9 ? 8 : 16) + bytes.length * 8 > dataCodewords(ver, level) * 8) ver++;
  if (ver > MAX_VERSION) return null;
  const data = codewords(bytes, ver, level);
  const size = ver * 4 + 17;
  let best: { mask: number; grid: Grid; score: number } | null = null;
  for (let mask = 0; mask < 8; mask++) {
    const g = new Grid(size);
    functionPatterns(g, ver);
    formatBits(g, level, mask);
    placeData(g, data);
    applyMask(g, mask);
    const score = penalty(g);
    if (!best || score < best.score) best = { mask, grid: g, score };
  }
  if (!best) return null;
  return { version: ver, size, level, mask: best.mask, modules: best.grid.m.map(r => [...r]) };
}
