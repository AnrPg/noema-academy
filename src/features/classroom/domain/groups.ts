/**
 * A class's standing groups (plan S1-CLS, docs/adr/081), pure: groups by hand, and the groups the app proposes from what
 * the learners know (the class's gradebook), each with its reason. Pattern: Strategy (one function a strategy, the same
 * shape out). It builds on group work's rules (src/features/assignments/domain/groups.ts, docs/adr/039): the same size
 * limit, the same seeded shuffle, so the same seed gives the same proposal (a preview and the groups formed from it agree).
 *
 *  · mixed: every group spans the levels — learners by their level (their final grade, or their mean on the outcome
 *    asked about), dealt out in a snake order so each group gets one from the top, one from the bottom, and so on. With an
 *    outcome, each group gets someone who has mastered it, while there are enough of them (reason mixed_outcome).
 *  · same_gap: learners who are weakest in the same outcome (their lowest outcome below the class's mastery threshold)
 *    work together, so the teacher can take each group on its gap; those with no gap and those with no grades yet make
 *    groups of their own.
 *  · random: at random (as group work's random groups).
 * Learners with no grades at all are spread at random among the groups of `mixed` (reason no_data when nobody has any).
 */
import { MAX_GROUP_SIZE } from '../../../contracts/groups.ts';
import type { Category, GradeEntry } from '../../../contracts/gradebook.ts';
import type { GroupReason, GroupStrategy } from '../../../contracts/lessons.ts';
import { finalGrade, outcomeProgress, standing } from '../../gradebook/domain/book.ts';
import { groupsProblem, randomGroups } from '../../assignments/domain/groups.ts';

export { groupsProblem };

export interface ProposedGroup {
  readonly members: readonly string[];
  readonly reason: GroupReason;
}

export interface ProposalInput {
  readonly strategy: GroupStrategy;
  /** the class's current learners */
  readonly learners: readonly string[];
  /** the class's grade entries (every learner's) */
  readonly entries: readonly GradeEntry[];
  /** the gradebook's categories and mastery threshold (basis points); none: the mean of the entries */
  readonly categories: readonly Category[] | null;
  readonly mastery: number;
  /** about this many in a group (2 to MAX_GROUP_SIZE) */
  readonly size: number;
  readonly seed: string;
  /** mixed: the outcome the levels are read on */
  readonly outcome?: string;
}

/** How many groups `n` learners make when none may be larger than `size` (their sizes differ by one at most). */
export const groupCount = (n: number, size: number): number => (n ? Math.ceil(n / Math.max(1, Math.min(size, MAX_GROUP_SIZE))) : 0);

/** a learner's level in basis points, or null when they have no grade that counts */
function levelOf(entries: readonly GradeEntry[], p: ProposalInput): number | null {
  if (!entries.length) return null;
  if (p.outcome !== undefined) return outcomeProgress(entries, p.mastery).find(o => o.outcome === p.outcome)?.mean ?? null;
  if (p.categories?.length) return finalGrade(p.categories, entries).final;
  const xs = standing(entries).map(e => e.score);
  return Math.round(xs.reduce((s, x) => s + x, 0) / xs.length);
}

/** deal learners out in snake order: 0 1 2 2 1 0 0 1 2 … */
function snake(sorted: readonly string[], count: number): string[][] {
  const out: string[][] = Array.from({ length: count }, () => []);
  sorted.forEach((l, i) => {
    const round = Math.floor(i / count);
    const k = i % count;
    out[round % 2 === 0 ? k : count - 1 - k]?.push(l);
  });
  return out;
}

/** split a list into groups of at most `size`, their sizes differing by one at most, keeping the order */
function chunks(list: readonly string[], size: number): string[][] {
  const count = groupCount(list.length, size);
  const out: string[][] = [];
  let from = 0;
  for (let k = 0; k < count; k++) {
    const n = Math.floor(list.length / count) + (k < list.length % count ? 1 : 0);
    out.push(list.slice(from, from + n));
    from += n;
  }
  return out;
}

const byLevel = (level: ReadonlyMap<string, number>) => (a: string, b: string) =>
  (level.get(b) ?? 0) - (level.get(a) ?? 0) || a.localeCompare(b);

function mixed(p: ProposalInput, byLearner: ReadonlyMap<string, GradeEntry[]>): ProposedGroup[] {
  const level = new Map<string, number>();
  for (const l of p.learners) {
    const v = levelOf(byLearner.get(l) ?? [], p);
    if (v !== null) level.set(l, v);
  }
  const count = groupCount(p.learners.length, p.size);
  if (!level.size)
    return randomGroups(p.learners, p.size, p.seed).map(members => ({ members, reason: { strategy: 'mixed', code: 'no_data' } }));
  const ranked = [...level.keys()].sort(byLevel(level));
  const groups = snake(ranked, count);
  // learners with no grade yet go where there is room, at random, the smallest groups first
  const unknown = randomGroups(
    p.learners.filter(l => !level.has(l)),
    1,
    p.seed,
  ).flat();
  for (const l of unknown) [...groups].sort((a, b) => a.length - b.length)[0]?.push(l);
  const strong = p.outcome !== undefined ? new Set(ranked.filter(l => (level.get(l) ?? 0) >= p.mastery)) : null;
  return groups
    .filter(g => g.length)
    .map(members => {
      const known = members.filter(m => level.has(m)).map(m => level.get(m) ?? 0);
      const low = known.length ? Math.min(...known) : undefined;
      const high = known.length ? Math.max(...known) : undefined;
      const withStrong = strong !== null && members.some(m => strong.has(m));
      return {
        members,
        reason: {
          strategy: 'mixed',
          code: withStrong ? 'mixed_outcome' : 'mixed',
          ...(p.outcome !== undefined ? { outcome: p.outcome } : {}),
          ...(low !== undefined ? { low } : {}),
          ...(high !== undefined ? { high } : {}),
        },
      };
    });
}

function sameGap(p: ProposalInput, byLearner: ReadonlyMap<string, GradeEntry[]>): ProposedGroup[] {
  const gap = new Map<string, string[]>();
  const noGap: string[] = [];
  const noData: string[] = [];
  for (const l of [...p.learners].sort()) {
    const progress = outcomeProgress(byLearner.get(l) ?? [], p.mastery);
    if (!progress.length) {
      noData.push(l);
      continue;
    }
    const weakest = [...progress].sort((a, b) => a.mean - b.mean || a.outcome.localeCompare(b.outcome))[0];
    if (!weakest || weakest.mastered) noGap.push(l);
    else gap.set(weakest.outcome, [...(gap.get(weakest.outcome) ?? []), l]);
  }
  const out: ProposedGroup[] = [];
  for (const [outcome, members] of [...gap.entries()].sort((a, b) => a[0].localeCompare(b[0])))
    for (const c of chunks(members, p.size)) out.push({ members: c, reason: { strategy: 'same_gap', code: 'same_gap', outcome } });
  for (const c of chunks(noGap, p.size)) out.push({ members: c, reason: { strategy: 'same_gap', code: 'no_gap' } });
  for (const c of chunks(noData, p.size)) out.push({ members: c, reason: { strategy: 'same_gap', code: 'no_data' } });
  return out;
}

/** The groups the app proposes for the class's learners, each with its reason. Every learner once, none over `size`. */
export function proposeGroups(p: ProposalInput): ProposedGroup[] {
  const learners = [...new Set(p.learners)].sort();
  const input = { ...p, learners, size: Math.max(2, Math.min(p.size, MAX_GROUP_SIZE)) };
  const byLearner = new Map<string, GradeEntry[]>();
  for (const e of p.entries) if (learners.includes(e.learnerId)) byLearner.set(e.learnerId, [...(byLearner.get(e.learnerId) ?? []), e]);
  if (input.strategy === 'random')
    return randomGroups(learners, input.size, p.seed).map(members => ({ members, reason: { strategy: 'random', code: 'random' } }));
  return input.strategy === 'same_gap' ? sameGap(input, byLearner) : mixed(input, byLearner);
}

/** Whether a reason a client sends with a proposed group is one the app never gives (its strategy and code disagree). */
export function badReason(r: GroupReason): boolean {
  const codes: Record<GroupStrategy, readonly string[]> = {
    mixed: ['mixed', 'mixed_outcome', 'no_data'],
    same_gap: ['same_gap', 'no_gap', 'no_data'],
    random: ['random'],
  };
  return !codes[r.strategy].includes(r.code);
}
