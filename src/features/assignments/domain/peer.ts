/**
 * Peer review's rules (plan A1-ASG, part 6, docs/adr/040): who reviews which work. Pure: the caller passes the work
 * handed in and the seed.
 */
import { randomGroups } from './groups.ts';

export interface Work {
  readonly submissionId: string;
  /** its learner, or its group's members */
  readonly authors: readonly string[];
}

/**
 * Each work gets `n` reviewers from `n` other works' authors, in a shuffled ring (work i is reviewed by works i+1 … i+n),
 * so every work's authors review `n` works between them, taking turns in a group. Nobody reviews their own work or their
 * group's. 'too_few' when there are not more than `n` works.
 */
export function peerPlan(works: readonly Work[], n: number, seed: string): { submissionId: string; reviewerId: string }[] | 'too_few' {
  if (works.length <= n || n < 1) return 'too_few';
  // the same seeded shuffle as random groups, over the works' ids
  const order = randomGroups(
    works.map(w => w.submissionId),
    1,
    seed,
  ).map(g => g[0] as string);
  const ring = order.map(id => works.find(w => w.submissionId === id) as Work);
  const turn = new Map<string, number>();
  const out: { submissionId: string; reviewerId: string }[] = [];
  ring.forEach((w, i) => {
    for (let k = 1; k <= n; k++) {
      const by = ring[(i + k) % ring.length] as Work;
      const t = turn.get(by.submissionId) ?? 0;
      turn.set(by.submissionId, t + 1);
      out.push({ submissionId: w.submissionId, reviewerId: by.authors[t % by.authors.length] as string });
    }
  });
  return out;
}
