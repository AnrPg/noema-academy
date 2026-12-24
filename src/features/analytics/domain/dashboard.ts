/**
 * The dashboards worked out (plan G1-DASH, docs/adr/051). Pure.
 *
 *  · A dashboard is a list of tiles; every tile says where its number comes from: the operation that shows the records
 *    behind it (with its input), the formula and how many records it counts.
 *  · A number about several learners (a mean, a share) is shown only when at least MIN_CELL learners stand behind it;
 *    otherwise the tile says `small_cell` and carries no number. Counts of work items stay, as the board lists them one
 *    by one to the same readers anyway.
 *  · Nothing is stored: every tile is worked out from the gradebook's entries and the board's facts when asked.
 */

/** the fewest learners a number about several learners stands on */
export const MIN_CELL = 5;

export type Formula = 'count' | 'mean' | 'share' | 'final_grade' | 'mastered_of';

export interface Source {
  /** the operation that shows the records behind the number, and its input */
  readonly op: string;
  readonly input: Readonly<Record<string, string>>;
  readonly formula: Formula;
  /** how many records the number counts (learners, entries or work items) */
  readonly records: number;
}

export interface Tile {
  readonly key: string;
  /** basis points for grades and shares, a whole number for counts; null: suppressed or nothing yet */
  readonly value: number | null;
  readonly unit: 'bp' | 'count';
  /** why there is no number */
  readonly missing?: 'small_cell' | 'no_data';
  /** a second number: what `value` is out of (mastered of how many outcomes) */
  readonly of?: number;
  readonly source: Source;
}

/** what the gradebook says of one learner in one class */
export interface LearnerFigures {
  readonly learnerId: string;
  /** basis points (null: no grade yet) */
  readonly final: number | null;
  readonly passes: boolean | null;
  /** the entries that count */
  readonly entries: number;
  readonly outcomes: readonly { readonly outcome: string; readonly mastered: boolean }[];
}

/** what the board says (work items, not learners) */
export interface PendingCounts {
  readonly toGrade: number;
  readonly open: number;
  readonly late: number;
  readonly missing: number;
}

const count = (key: string, value: number, source: Omit<Source, 'formula' | 'records'>): Tile => ({
  key,
  value,
  unit: 'count',
  source: { ...source, formula: 'count', records: value },
});

/** a number about `n` learners: kept only from MIN_CELL up */
const aggregate = (key: string, value: number | null, n: number, source: Omit<Source, 'records'>): Tile =>
  n === 0 || value === null
    ? { key, value: null, unit: 'bp', missing: 'no_data', source: { ...source, records: n } }
    : n < MIN_CELL
      ? { key, value: null, unit: 'bp', missing: 'small_cell', source: { ...source, records: n } }
      : { key, value, unit: 'bp', source: { ...source, records: n } };

const mean = (xs: readonly number[]): number | null => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);

function pendingTiles(p: PendingCounts | null, input: Readonly<Record<string, string>>): Tile[] {
  if (!p) return [];
  const src = { op: 'report.get_pending_work', input };
  return [count('to_grade', p.toGrade, src), count('open', p.open, src), count('late', p.late, src), count('missing', p.missing, src)];
}

/** One learner in one class: their final grade, outcomes mastered, and their work (for the learner and their guardian). */
export function learnerTiles(
  ref: { tenantId: string; classId: string; learnerId: string },
  f: LearnerFigures,
  pending: PendingCounts | null,
): Tile[] {
  const book = { op: 'grade.get_gradebook', input: { tenantId: ref.tenantId, classId: ref.classId, learnerId: ref.learnerId } };
  const progress = { op: 'report.get_outcome_progress', input: book.input };
  const mastered = f.outcomes.filter(o => o.mastered).length;
  return [
    f.final === null
      ? { key: 'final', value: null, unit: 'bp', missing: 'no_data', source: { ...book, formula: 'final_grade', records: f.entries } }
      : { key: 'final', value: f.final, unit: 'bp', source: { ...book, formula: 'final_grade', records: f.entries } },
    {
      key: 'outcomes_mastered',
      value: mastered,
      unit: 'count',
      of: f.outcomes.length,
      source: { ...progress, formula: 'mastered_of', records: f.outcomes.length },
    },
    ...pendingTiles(pending, { tenantId: ref.tenantId, classId: ref.classId }),
  ];
}

/** One class, for its teachers and the managers: its learners, their mean final grade, who passes, each outcome. */
export function classTiles(
  ref: { tenantId: string; classId: string },
  learners: readonly LearnerFigures[],
  pending: PendingCounts | null,
): Tile[] {
  const book = { op: 'grade.get_gradebook', input: { tenantId: ref.tenantId, classId: ref.classId } };
  const progress = { op: 'report.get_outcome_progress', input: book.input };
  const graded = learners.filter(l => l.final !== null);
  const finals = graded.map(l => l.final ?? 0);
  const passing = graded.filter(l => l.passes === true).length;
  const outcomes = [...new Set(learners.flatMap(l => l.outcomes.map(o => o.outcome)))].sort();
  return [
    count('learners', learners.length, book),
    count('graded', graded.length, book),
    aggregate('mean_final', mean(finals), graded.length, { ...book, formula: 'mean' }),
    aggregate('passing', graded.length ? Math.round((passing / graded.length) * 10_000) : null, graded.length, {
      ...book,
      formula: 'share',
    }),
    ...outcomes.map(o => {
      const with_ = learners.filter(l => l.outcomes.some(x => x.outcome === o));
      const m = with_.filter(l => l.outcomes.some(x => x.outcome === o && x.mastered)).length;
      return aggregate(`outcome:${o}`, with_.length ? Math.round((m / with_.length) * 10_000) : null, with_.length, {
        ...progress,
        formula: 'share',
      });
    }),
    ...pendingTiles(pending, ref),
  ];
}

/** The tenant, for its managers: classes, learners, the mean final grade over every graded learner, work in all. */
export function tenantTiles(
  tenantId: string,
  classes: readonly { classId: string; learners: readonly LearnerFigures[]; pending: PendingCounts | null }[],
): Tile[] {
  const book = { op: 'grade.get_gradebook', input: { tenantId } };
  const learners = new Set(classes.flatMap(c => c.learners.map(l => l.learnerId)));
  const finals = classes.flatMap(c => c.learners.filter(l => l.final !== null).map(l => l.final ?? 0));
  const sum = (k: keyof PendingCounts) => classes.reduce((s, c) => s + (c.pending?.[k] ?? 0), 0);
  const all = classes.some(c => c.pending !== null)
    ? { toGrade: sum('toGrade'), open: sum('open'), late: sum('late'), missing: sum('missing') }
    : null;
  return [
    count('classes', classes.length, { op: 'class.list_spaces', input: { tenantId } }),
    count('learners', learners.size, book),
    aggregate('mean_final', mean(finals), finals.length, { ...book, formula: 'mean' }),
    ...pendingTiles(all, { tenantId }),
  ];
}
