/**
 * A teacher's progress in training and their diagnostic profile (docs/adr/062, 063), worked out from their own runs
 * every time they ask; nothing of it is stored apart from the runs, and nobody else reads it.
 */
import { DIAGNOSTIC_CRITERIA, type DiagnosticCriterion, type Scenario, type Simulation } from '../../../contracts/tdev.ts';

export interface ScenarioProgress {
  readonly scenarioId: string;
  readonly runs: number;
  readonly completed: number;
  readonly best: number | null;
  readonly last: number | null;
  readonly lastAt: number | null;
}
export interface Progress {
  readonly completed: number;
  readonly minutes: number;
  /** the catalogue terms of the scenarios completed, sorted */
  readonly terms: readonly string[];
  readonly scenarios: readonly ScenarioProgress[];
}

const byTime = (a: Simulation, b: Simulation): number =>
  (a.completedAt ?? a.startedAt) - (b.completedAt ?? b.startedAt) || (a.id < b.id ? -1 : 1);

export function progressOf(sims: readonly Simulation[], scenarios: readonly Scenario[]): Progress {
  const done = sims.filter(s => s.status === 'completed' && s.result).sort(byTime);
  const meta = new Map(scenarios.map(s => [s.id, s]));
  const ids = [...new Set(sims.map(s => s.scenarioId))].sort();
  return {
    completed: done.length,
    minutes: done.reduce((a, s) => a + (meta.get(s.scenarioId)?.minutes ?? 0), 0),
    terms: [...new Set(done.flatMap(s => meta.get(s.scenarioId)?.terms ?? []))].sort(),
    scenarios: ids.map(id => {
      const mine = done.filter(s => s.scenarioId === id);
      const last = mine[mine.length - 1];
      return {
        scenarioId: id,
        runs: sims.filter(s => s.scenarioId === id).length,
        completed: mine.length,
        best: mine.length ? Math.max(...mine.map(s => s.result?.total ?? 0)) : null,
        last: last?.result?.total ?? null,
        lastAt: last?.completedAt ?? null,
      };
    }),
  };
}

export interface CriterionProfile {
  readonly criterion: DiagnosticCriterion;
  /** basis points; null without a diagnosis */
  readonly mean: number | null;
  /** the mean of the latest three */
  readonly recent: number | null;
  readonly latest: number | null;
}
export interface DiagnosticProfile {
  readonly diagnoses: number;
  readonly criteria: readonly CriterionProfile[];
  /** the criterion with the lowest mean (ties: the plan's order), once there is a diagnosis */
  readonly weakest: DiagnosticCriterion | null;
}

const mean = (xs: readonly number[]): number | null => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export function diagnosticProfileOf(sims: readonly Simulation[]): DiagnosticProfile {
  const done = sims.filter(s => s.engine === 'diagnosis@1' && s.status === 'completed' && s.result).sort(byTime);
  const criteria = DIAGNOSTIC_CRITERIA.map(c => {
    const xs = done.map(s => s.result?.criteria[c] ?? 0);
    return { criterion: c, mean: mean(xs), recent: mean(xs.slice(-3)), latest: xs.length ? (xs[xs.length - 1] ?? null) : null };
  });
  let weakest: DiagnosticCriterion | null = null;
  let low = Infinity;
  for (const c of criteria)
    if (c.mean !== null && c.mean < low) {
      low = c.mean;
      weakest = c.criterion;
    }
  return { diagnoses: done.length, criteria, weakest };
}
