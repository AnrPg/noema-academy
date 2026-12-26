/**
 * The seeded generator of the exams (plan S1-ASM, docs/adr/087): a seed (text) gives the same numbers on every machine and
 * in every run, so the same exam seed and the same learner always give the same variant. cyrb128 spreads the text into
 * four 32-bit words, sfc32 draws from them (both public-domain, well-mixed, integer-only: no floating-point drift).
 */

function cyrb128(text: string): [number, number, number, number] {
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** A generator of whole numbers from a seed: next() gives 0 … 2³²−1. */
export interface Rng {
  next(): number;
  /** a whole number from 0 to n − 1 */
  below(n: number): number;
}

export function rngOf(seed: string): Rng {
  let [a, b, c, d] = cyrb128(seed);
  const next = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
  // a few draws first, so seeds that differ in one letter part ways at once
  for (let i = 0; i < 12; i++) next();
  return {
    next,
    below(n) {
      if (n <= 1) return 0;
      // rejection sampling: no bias towards the small numbers
      const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);
      for (;;) {
        const x = next();
        if (x < limit) return x % n;
      }
    },
  };
}

/** A copy of `list` in an order the generator decides (Fisher–Yates). */
export function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.below(i + 1);
    const x = out[i] as T;
    out[i] = out[j] as T;
    out[j] = x;
  }
  return out;
}

/** A number for a text under a seed: the same pair always gives the same number (to order learners by the seed). */
export const rankOf = (seed: string, key: string): number => rngOf(`${seed}|${key}`).next();

/** A new exam seed from random bytes (24 hex characters). */
export const newSeed = (random: (n: number) => Uint8Array): string => [...random(12)].map(b => b.toString(16).padStart(2, '0')).join('');
