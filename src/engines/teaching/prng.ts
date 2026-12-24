/**
 * The seeded random numbers of the teaching simulations (docs/adr/061): mulberry32 over an unsigned 32-bit seed. No
 * clock and no random source but the seed: the same seed gives the same numbers, on every machine, so a run replays exactly.
 */
import { seedOf } from '../../contracts/tdev.ts';

/** A stream of numbers in [0, 1) from a seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole number in [0, n). */
export const pick = (next: () => number, n: number): number => Math.min(n - 1, Math.floor(next() * n));

/** A shuffled copy (Fisher–Yates over the stream). */
export function shuffled<T>(next: () => number, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = pick(next, i + 1);
    const x = out[i] as T;
    out[i] = out[j] as T;
    out[j] = x;
  }
  return out;
}

/** The stream of one part of a run: independent of the order other parts draw in. */
export const streamOf = (seed: number, part: string): (() => number) => rng(seedOf(`${String(seed >>> 0)}:${part}`));
