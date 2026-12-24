/**
 * Pedagogy suggested from the class picture (plan PD2-PLAN, docs/adr/060; pedagogy.suggest_from_class_data): fixed rules
 * read the picture the class's learners share with it (docs/adr/047, k-anonymous: only the cells it shows) and name
 * catalogue terms that answer what it shows. A suggestion is a suggestion: it is never applied; the teacher chooses with
 * plan.set_pedagogy. No AI, no inference about a person: counts of the picture and fixed thresholds. Pure.
 */
import type { AxisId, PedagogyRelease } from '../../../../contracts/pedagogy.ts';
import type { ClassInsight } from '../../../analytics/domain/insight.ts';

export const SUGGESTION_REASONS = ['common_wrong_answer', 'stuck', 'teach_again', 'needs_help', 'knows_most'] as const;
export type SuggestionReason = (typeof SUGGESTION_REASONS)[number];

export interface Suggestion {
  readonly axis: AxisId;
  readonly term: string;
  readonly termName: string;
  readonly reason: SuggestionReason;
  /** `inst.plan.suggest.<reason>` */
  readonly key: string;
  /** what in the picture led to it (counts only) */
  readonly params: Readonly<Record<string, number>>;
  /** the plan already chooses it */
  readonly chosen: boolean;
}

/** the rules: what in the picture, which terms (a term the release lacks is left out) */
const RULES: readonly { readonly reason: SuggestionReason; readonly terms: readonly (readonly [AxisId, string])[] }[] = [
  {
    reason: 'common_wrong_answer',
    terms: [
      ['instructional-strategy', 'cognitive-conflict'],
      ['technique', 'predict-observe-explain'],
    ],
  },
  { reason: 'stuck', terms: [['assessment-type', 'assessment-for-learning']] },
  // a group taught again has not learnt the idea yet: re-instruction first (a worked example), then retrieval to
  // consolidate it — retrieval alone consolidates only what was learnt (review S2-17)
  {
    reason: 'teach_again',
    terms: [
      ['technique', 'worked-example'],
      ['instructional-strategy', 'retrieval-based-learning'],
    ],
  },
  { reason: 'needs_help', terms: [['learning-theory', 'scaffolding']] },
  { reason: 'knows_most', terms: [['instructional-strategy', 'interleaved-practice']] },
];

/** an item the class knows counts toward `knows_most` when at least this many are known and none is stuck */
const KNOWS_MOST_ITEMS = 3;

/** The suggestions for a class's picture; `chosen`: the terms a plan already has. */
export function suggestFromInsight(release: PedagogyRelease, picture: ClassInsight, chosen: ReadonlySet<string> = new Set()): Suggestion[] {
  const withWrong = picture.stuck.filter(s => s.commonWrong !== undefined).length;
  const evidence: Readonly<Record<SuggestionReason, Readonly<Record<string, number>> | null>> = {
    common_wrong_answer: withWrong ? { items: withWrong } : null,
    stuck: picture.stuck.length - withWrong > 0 ? { items: picture.stuck.length - withWrong } : null,
    teach_again: picture.reteach.length
      ? { groups: picture.reteach.length, learners: new Set(picture.reteach.flatMap(r => r.learners)).size }
      : null,
    needs_help: picture.needHelp.length ? { learners: picture.needHelp.length } : null,
    knows_most: picture.knows.items.length >= KNOWS_MOST_ITEMS && picture.stuck.length === 0 ? { items: picture.knows.items.length } : null,
  };
  const byId = new Map(release.terms.map(t => [t.id, t]));
  const out: Suggestion[] = [];
  for (const r of RULES) {
    const params = evidence[r.reason];
    if (!params) continue;
    for (const [axis, id] of r.terms) {
      const t = byId.get(id);
      if (t?.axis !== axis) continue;
      out.push({
        axis,
        term: id,
        termName: t.name.en,
        reason: r.reason,
        key: `inst.plan.suggest.${r.reason}`,
        params,
        chosen: chosen.has(id),
      });
    }
  }
  return out;
}
