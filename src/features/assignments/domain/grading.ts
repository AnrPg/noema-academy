/**
 * Grading's rules (plan A1-ASG, part 3, docs/adr/037): what makes a rubric, how a grade's points are worked out from it,
 * and where a comment may be anchored. Pure: the same rubric and choices always give the same points.
 */
import { MAX_LEVELS, MIN_LEVELS, type Anchor, type Choice, type RubricCriterion } from '../../../contracts/feedback.ts';
import type { SubmissionPart } from '../../../contracts/submissions.ts';

/** Points in steps of a half, so sums stay exact. */
const halves = (n: number): boolean => Number.isFinite(n) && n >= 0 && Number.isInteger(n * 2);
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Why a rubric is not one (null: it is): ids twice, too few or too many levels, points not in halves, a criterion worth 0. */
export function rubricProblem(criteria: readonly RubricCriterion[]): 'duplicate_id' | 'levels' | 'points' | 'worth_nothing' | null {
  const ids = new Set<string>();
  for (const c of criteria) {
    if (ids.has(c.id)) return 'duplicate_id';
    ids.add(c.id);
    if (c.levels.length < MIN_LEVELS || c.levels.length > MAX_LEVELS) return 'levels';
    const levelIds = new Set(c.levels.map(l => l.id));
    if (levelIds.size !== c.levels.length) return 'duplicate_id';
    if (!c.levels.every(l => halves(l.points))) return 'points';
    if (Math.max(...c.levels.map(l => l.points)) <= 0) return 'worth_nothing';
  }
  return null;
}

/** The most a rubric gives: its criteria's best levels. */
export const maxPointsOf = (criteria: readonly RubricCriterion[]): number =>
  criteria.reduce((sum, c) => sum + Math.max(...c.levels.map(l => l.points)), 0);

export interface Score {
  readonly points: number;
  readonly maxPoints: number;
  readonly penalty: number;
  /** the points left after the late penalty, to a tenth */
  readonly final: number;
}

/**
 * A grade's points from the rubric: one level for every criterion, none twice, none unknown; the late penalty takes its
 * percent of them.
 */
export function scoreOf(
  criteria: readonly RubricCriterion[],
  choices: readonly Pick<Choice, 'criterion' | 'level'>[],
  penalty: number,
): Score | 'choices' {
  if (choices.length !== criteria.length) return 'choices';
  let points = 0;
  const seen = new Set<string>();
  for (const ch of choices) {
    const c = criteria.find(x => x.id === ch.criterion);
    const l = c?.levels.find(x => x.id === ch.level);
    if (!c || !l || seen.has(c.id)) return 'choices';
    seen.add(c.id);
    points += l.points;
  }
  const p = Math.min(100, Math.max(0, penalty));
  return { points, maxPoints: maxPointsOf(criteria), penalty: p, final: round1((points * (100 - p)) / 100) };
}

/** The points on the assignment's own scale (its points, when it has them), to a tenth. */
export const scaled = (final: number, maxPoints: number, outOf: number | null): number | null =>
  outOf === null ? null : round1((final * outOf) / maxPoints);

/** Why a comment cannot sit there (null: it can): outside the text, on a part that is not there or not of that kind. */
export function anchorProblem(anchor: Anchor, text: string, parts: readonly SubmissionPart[]): 'anchor' | null {
  if (anchor.kind === 'text') return anchor.start >= 0 && anchor.end > anchor.start && anchor.end <= text.length ? null : 'anchor';
  const p = parts.find(x => x.id === anchor.partId);
  if (!p) return 'anchor';
  if (anchor.kind === 'time') {
    if (p.kind !== 'audio' && !p.mime.startsWith('video/')) return 'anchor';
    return anchor.startMs >= 0 && (anchor.endMs === null || anchor.endMs > anchor.startMs) ? null : 'anchor';
  }
  if (p.kind === 'audio') return 'anchor';
  const inside = (v: number) => v >= 0 && v <= 1;
  return inside(anchor.x) && inside(anchor.y) && anchor.w > 0 && anchor.h > 0 && anchor.x + anchor.w <= 1 && anchor.y + anchor.h <= 1
    ? null
    : 'anchor';
}
