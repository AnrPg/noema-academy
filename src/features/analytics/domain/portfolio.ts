/**
 * A learner's portfolio worked out (plan S1-GRD, docs/adr/091). Pure.
 *
 *  · The timeline: the pieces newest work first, narrowed by kind, class, goal (outcome), span and starred.
 *  · By goal: one group per outcome the pieces are tagged with (a piece under each of its outcomes), the goals by key,
 *    then the pieces tagged with none; with the learner's progress on the goal where the gradebook has one.
 */
import type { PieceKind, PortfolioPiece } from '../../../contracts/grades.ts';

export interface PieceFilter {
  readonly kind?: PieceKind;
  readonly classId?: string;
  readonly outcome?: string;
  readonly from?: number;
  readonly to?: number;
  readonly starred?: boolean;
}

/** newest work first, then the newest added */
export const timeline = (pieces: readonly PortfolioPiece[], f: PieceFilter = {}): PortfolioPiece[] =>
  pieces
    .filter(
      p =>
        (f.kind === undefined || p.kind === f.kind) &&
        (f.classId === undefined || p.classId === f.classId) &&
        (f.outcome === undefined || p.outcomes.includes(f.outcome)) &&
        (f.from === undefined || p.takenAt >= f.from) &&
        (f.to === undefined || p.takenAt < f.to) &&
        (f.starred === undefined || p.starred === f.starred),
    )
    .sort((a, b) => b.takenAt - a.takenAt || b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

export interface GoalGroup<P> {
  /** null: the pieces tagged with no goal */
  readonly outcome: string | null;
  readonly pieces: readonly PortfolioPiece[];
  readonly progress: P | null;
}

/** The timeline grouped by goal; `progress` gives the gradebook's progress on a goal (null: none). */
export function byGoal<P>(pieces: readonly PortfolioPiece[], progress: (outcome: string) => P | null = () => null): GoalGroup<P>[] {
  const keys = [...new Set(pieces.flatMap(p => p.outcomes))].sort();
  const groups: GoalGroup<P>[] = keys.map(outcome => ({
    outcome,
    pieces: pieces.filter(p => p.outcomes.includes(outcome)),
    progress: progress(outcome),
  }));
  const none = pieces.filter(p => !p.outcomes.length);
  return none.length ? [...groups, { outcome: null, pieces: none, progress: null }] : groups;
}

/** a link a piece may carry: https only, no credentials in it */
export function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}
