/**
 * Learning outcomes (plan PD2-PLAN, docs/adr/060): a framework imported once per name and version (its content hash
 * says whether it is the same), and the outcomes' coverage by published lesson plans and by the items mapped to them.
 * Pure.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import type { LearningOutcome, LessonPlan, OutcomeMap } from '../../../../contracts/planning.ts';
import { canonicalJson } from '../../../pedagogy/domain/catalog.ts';

export interface FrameworkOutcomeInput {
  readonly code: string;
  readonly text: string;
  readonly lang?: string;
  readonly subject?: string;
  readonly taxonomy?: string;
  readonly levels?: readonly { readonly dimension: string; readonly value: string }[];
}
export interface FrameworkInput {
  readonly name: string;
  readonly version: string;
  readonly source?: string;
  readonly outcomes: readonly FrameworkOutcomeInput[];
}

/** sha256 of a framework's canonical content (the outcomes in their codes' order: the order they came in does not matter) */
export const frameworkHash = (f: FrameworkInput): string =>
  sha256Hex(
    canonicalJson({
      name: f.name,
      version: f.version,
      source: f.source ?? null,
      outcomes: [...f.outcomes].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)),
    }),
  );

/** codes that come more than once */
export const duplicateCodes = (f: FrameworkInput): string[] => {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const o of f.outcomes) (seen.has(o.code) ? twice : seen).add(o.code);
  return [...twice].sort();
};

export interface OutcomeCoverage {
  readonly outcome: string;
  readonly code: string | null;
  readonly text: string;
  /** lesson plans that serve it, published and still drafts */
  readonly published: number;
  readonly drafts: number;
  /** items mapped to it */
  readonly items: number;
  /** outcomes it is aligned to, both ways */
  readonly aligned: readonly string[];
  /** a published plan or a mapped item serves it */
  readonly covered: boolean;
}

/** how many plans serve an outcome: published, and still drafts */
export interface PlanCounts {
  readonly published: number;
  readonly drafts: number;
}

/** The coverage of `outcomes` by the plans and the maps given. */
export function outcomeCoverage(
  outcomes: readonly LearningOutcome[],
  plans: readonly Pick<LessonPlan, 'outcomes' | 'status'>[],
  maps: readonly OutcomeMap[],
): OutcomeCoverage[] {
  const counts = new Map<string, PlanCounts>();
  for (const o of outcomes) {
    const serving = plans.filter(p => p.outcomes.includes(o.id));
    const published = serving.filter(p => p.status === 'published').length;
    counts.set(o.id, { published, drafts: serving.filter(p => p.status === 'draft').length });
  }
  return coverageOf(outcomes, counts, maps);
}

/** The coverage of `outcomes` by the plans counted per outcome (counted by the store: phase-3 review S1-13) and the maps. */
export function coverageOf(
  outcomes: readonly LearningOutcome[],
  counts: ReadonlyMap<string, PlanCounts>,
  maps: readonly OutcomeMap[],
): OutcomeCoverage[] {
  return outcomes.map(o => {
    const { published, drafts } = counts.get(o.id) ?? { published: 0, drafts: 0 };
    const items = maps.filter(m => m.kind === 'item' && m.outcomeId === o.id).length;
    const aligned = [
      ...new Set(
        maps
          .filter(m => m.kind === 'outcome' && (m.outcomeId === o.id || m.target === o.id))
          .map(m => (m.outcomeId === o.id ? (m.target ?? '') : m.outcomeId))
          .filter(Boolean),
      ),
    ].sort();
    return {
      outcome: o.id,
      code: o.code,
      text: o.text,
      published,
      drafts,
      items,
      aligned,
      covered: published > 0 || items > 0,
    };
  });
}
