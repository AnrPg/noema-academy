/**
 * A teacher's progress in training and their diagnostic profile (docs/adr/062, 063), worked out from their own runs
 * every time they ask; nothing of it is stored apart from the runs, and nobody else reads it.
 *
 * A scenario and a seed make the same run: played again (a replay of a branch, the same seed asked for once more, a
 * diagnosis whose hidden model the debrief has shown), it is practice, not new evidence. So progress and the profile
 * count each (scenario, seed) once, by its first completion; `runs` still counts every run started.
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

/** The completed runs that count, oldest completion first: each (scenario, seed) once, by its first completion. */
export function countedRuns(sims: readonly Simulation[], engine?: Simulation['engine']): Simulation[] {
  const seen = new Set<string>();
  const out: Simulation[] = [];
  for (const s of sims.filter(x => x.status === 'completed' && x.result && (engine === undefined || x.engine === engine)).sort(byTime)) {
    const key = `${s.scenarioId}\u0000${String(s.seed)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export function progressOf(sims: readonly Simulation[], scenarios: readonly Scenario[]): Progress {
  const done = countedRuns(sims);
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
  /** the latest diagnosis counted: the one `latest` is taken from */
  readonly last: Simulation | null;
}

const mean = (xs: readonly number[]): number | null => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export function diagnosticProfileOf(sims: readonly Simulation[]): DiagnosticProfile {
  const done = countedRuns(sims, 'diagnosis@1');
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
  return { diagnoses: done.length, criteria, weakest, last: done[done.length - 1] ?? null };
}
