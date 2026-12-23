/**
 * Group work's rules (plan A1-ASG, part 5, docs/adr/039): whether groups formed by hand hold, and groups formed at
 * random. Pure: the caller passes the learners and the seed.
 */
import { MAX_GROUP_SIZE } from '../../../contracts/groups.ts';

export type GroupsProblem = 'not_addressed' | 'duplicate_member' | 'group_size';

/** Groups by hand: only the learners the work is for, each once, 1 to 10 in a group. */
export function groupsProblem(groups: readonly (readonly string[])[], learners: readonly string[]): GroupsProblem | null {
  const seen = new Set<string>();
  for (const g of groups) {
    if (g.length < 1 || g.length > MAX_GROUP_SIZE) return 'group_size';
    for (const m of g) {
      if (!learners.includes(m)) return 'not_addressed';
      if (seen.has(m)) return 'duplicate_member';
      seen.add(m);
    }
  }
  return null;
}

/** A small, seeded generator (mulberry32): the same seed, the same groups. */
function generator(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Groups at random of about `size` learners: as many groups as it takes for none to be larger than `size`, their sizes
 * differing by one at most (7 learners in groups of 3: 3, 2, 2). Every learner once.
 */
export function randomGroups(learners: readonly string[], size: number, seed: string): string[][] {
  const pool = [...new Set(learners)].sort();
  const next = generator(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
  }
  if (!pool.length) return [];
  const count = Math.ceil(pool.length / Math.max(1, Math.min(size, MAX_GROUP_SIZE)));
  const out: string[][] = Array.from({ length: count }, () => []);
  pool.forEach((l, i) => out[i % count]?.push(l));
  return out;
}
