/**
 * Reciprocal rank fusion (ADR 007 §4): several rankings of the same items → one, by Σ weight / (k + rank). The SQL
 * function noema_rag_search does the same in the database; this is the reference (and the in-memory index of the tests).
 */
export const RRF_K = 60;

export interface Fused<T> {
  readonly item: T;
  readonly score: number;
  /** its rank in each list (1 = first; null = not in that list) */
  readonly ranks: readonly (number | null)[];
}

export function rrf<T>(
  lists: readonly (readonly T[])[],
  key: (x: T) => string,
  o: { k?: number; weights?: readonly number[] } = {},
): Fused<T>[] {
  const k = o.k ?? RRF_K;
  const acc = new Map<string, { item: T; score: number; ranks: (number | null)[] }>();
  lists.forEach((list, li) => {
    const w = o.weights?.[li] ?? 1;
    list.forEach((x, i) => {
      const id = key(x);
      const e = acc.get(id) ?? { item: x, score: 0, ranks: lists.map(() => null) };
      if (e.ranks[li] === null) {
        e.ranks[li] = i + 1;
        e.score += w / (k + i + 1);
      }
      acc.set(id, e);
    });
  });
  return [...acc.values()].sort((a, b) => b.score - a.score);
}

/** Cosine similarity of two vectors of the same length (0 when either is all zeros). */
export function cosine(a: readonly number[], b: readonly number[]): number {
  let d = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0,
      y = b[i] ?? 0;
    d += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

/** A vector scaled to length 1 (a zero vector stays zero). */
export function normalize(v: readonly number[]): number[] {
  const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0));
  return n ? v.map(x => x / n) : v.map(() => 0);
}
