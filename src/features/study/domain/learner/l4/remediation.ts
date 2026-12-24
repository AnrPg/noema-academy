/**
 * L4 of the learner model, remediation (plan task LX-REM; design doc E §8–9): for a hypothesis, the card of the error
 * ontology and the pack material that makes it — a compare table, the exercises of a confusable neighbour, pitfalls,
 * flashcards, an exercise with a trap … — before any text is written by the LLM (only when the pack has nothing). A card
 * never shows the solution of the exercise that failed: it checks on a NEW case.
 */
import { ERROR_TAXONOMY, subtypeOf } from '../../../../../contracts/errors/index.ts';
import { chapterIn, exerciseIn, learnableIn, type ContentIndex } from '../l0/content.ts';
import type { Hypothesis } from '../l3/diagnosis.ts';

export const REMEDIATION_VERSION = 1;

/** a card of the error ontology, or "reteach" (a gap) and "detour" (a missing prerequisite) */
export type RemediationCard = string;
export type MaterialKind = 'table' | 'exercise' | 'neighbour' | 'pitfall' | 'flashcard' | 'playbook' | 'lesson' | 'section';

export interface Material {
  readonly kind: MaterialKind;
  /** an exercise id, a table kind, a micro-lesson id, or the chapter for pitfalls, flashcards and playbooks */
  readonly ref: string;
}

export interface RemediationPlan {
  readonly hypothesis: string;
  /** the card of the error ontology, or "reteach" for a gap and "detour" for a missing prerequisite */
  readonly card: RemediationCard;
  readonly technique: Technique;
  readonly material: readonly Material[];
  /** no material in the pack: the LLM writes the text (checked like any content), or the template does */
  readonly llm: boolean;
}

/** Where each card finds its material in a noema-academy pack (E §8). */
export const CARD_SOURCES: Readonly<Record<string, readonly MaterialKind[]>> = Object.freeze({
  contrastive_pair: ['table', 'neighbour'],
  minimal_pair: ['neighbour', 'exercise'],
  false_friend: ['pitfall', 'neighbour'],
  old_vs_new_definition: ['table', 'section'],
  boundary_case: ['exercise', 'pitfall'],
  rule_scope: ['exercise', 'table'],
  discriminant_feature: ['table', 'neighbour'],
  assumption_check: ['exercise', 'playbook'],
  counterexample: ['exercise', 'pitfall'],
  representation_switch: ['table', 'section'],
  retrieval_cue: ['flashcard', 'exercise'],
  encoding_repair: ['flashcard', 'section'],
  overwrite_drill: ['exercise'],
  availability_bias_disconfirmation: ['exercise', 'pitfall'],
  self_check_ritual: ['lesson', 'exercise'],
  calibration_training: ['lesson', 'exercise'],
  attribution_reframing: ['lesson'],
  method_reminder: ['lesson'],
  confusable_set_drill: ['neighbour', 'exercise'],
  partial_knowledge_decomposition: ['table', 'exercise'],
});

/** The table kind a card prefers (theory.tables: compare, summary, breakdown). */
const TABLE_FOR: Readonly<Record<string, string>> = {
  contrastive_pair: 'compare',
  discriminant_feature: 'compare',
  old_vs_new_definition: 'compare',
  rule_scope: 'summary',
  representation_switch: 'breakdown',
  partial_knowledge_decomposition: 'breakdown',
};
/** The exercise types that make a card (E §8: distinguish, predict, flaw, edge …). */
const TYPES_FOR: Readonly<Record<string, readonly string[]>> = {
  minimal_pair: ['odd', 'bucket', 'match', 'mcq'],
  boundary_case: ['predict', 'tf', 'mcq'],
  rule_scope: ['predict', 'tf'],
  assumption_check: ['flaw', 'case'],
  counterexample: ['predict', 'flaw', 'mcq'],
  retrieval_cue: ['cloze', 'free'],
  overwrite_drill: ['mcq', 'cloze', 'tf'],
  availability_bias_disconfirmation: ['mcq', 'predict'],
  self_check_ritual: ['mcq', 'tf'],
  calibration_training: ['mcq', 'tf'],
  confusable_set_drill: ['bucket', 'match', 'odd'],
  partial_knowledge_decomposition: ['order', 'scenario', 'case'],
};
/** The micro-lesson a card uses (D §5.3). */
const LESSON_FOR: Readonly<Record<string, string>> = {
  self_check_ritual: 'm7_check_before_submit',
  calibration_training: 'm1_confidence_is_not_knowledge',
  attribution_reframing: 'm9_errors_are_information',
  method_reminder: 'm6_self_explanation',
};

// ---------------------------------------------------------------------------------------------------- techniques (E §9)

export type Technique =
  | 'reteach'
  | 'minimal_pair'
  | 'predict_observe_explain'
  | 'refutation_text'
  | 'erroneous_example'
  | 'inoculation'
  | 'productive_failure'
  | 'pretest'
  | 'hyper_correction'
  | 'what_would_change'
  | 'interleave_confusables'
  | 'detour'
  | 'none';

export interface TechniqueContext {
  /** the learnable's posterior: below 0.3 the learner is a novice in it (no productive failure, no erroneous example) */
  readonly posterior: number;
  readonly exam?: boolean;
  /** the confusables were already told apart once (interleave only after the first distinction) */
  readonly distinguishedOnce?: boolean;
}

/** The technique for a hypothesis, with the "when not" of E §9 applied. */
export function techniqueFor(h: Pick<Hypothesis, 'kind' | 'support'>, c: TechniqueContext): Technique {
  if (c.exam) return 'none'; // nothing before the exam is final (E §7.5)
  switch (h.kind) {
    case 'slip':
      return 'none';
    case 'gap':
      return 'reteach';
    case 'prerequisite':
      return 'detour';
    case 'interference':
      return c.distinguishedOnce ? 'interleave_confusables' : 'minimal_pair';
    case 'misconception':
      if (c.posterior < 0.3) return 'refutation_text'; // low trust in the basic idea: no POE yet
      return h.support === 'strong' ? 'predict_observe_explain' : 'erroneous_example';
  }
}

/** The exercises the learner got wrong in a subject (remediation never shows them again as material). */
export function failedItems(
  evidence: readonly { readonly subject: string; readonly item: string; readonly ok: boolean }[],
  subject: string,
): ReadonlySet<string> {
  return new Set(evidence.filter(e => e.subject === subject && !e.ok).map(e => e.item));
}

/** The remediation of one hypothesis: card, technique, material (never the failed exercise). */
export function remediationFor(
  h: Hypothesis,
  content: ContentIndex | undefined,
  o: {
    readonly failed?: ReadonlySet<string>;
    readonly posterior?: number;
    readonly exam?: boolean;
    readonly distinguishedOnce?: boolean;
  } = {},
): RemediationPlan {
  const technique = techniqueFor(h, {
    posterior: o.posterior ?? 0.5,
    ...(o.exam !== undefined ? { exam: o.exam } : {}),
    ...(o.distinguishedOnce !== undefined ? { distinguishedOnce: o.distinguishedOnce } : {}),
  });
  const failed = o.failed ?? new Set<string>();
  const L = learnableIn(content, h.subject, h.learnable);
  const own = (L?.exercises ?? []).filter(x => !failed.has(x));
  if (h.kind === 'gap' || h.kind === 'slip') {
    const material: Material[] =
      h.kind === 'gap'
        ? [{ kind: 'section', ref: L?.chapter ?? '' }, ...own.slice(0, 2).map(ref => ({ kind: 'exercise' as const, ref }))]
        : [];
    return {
      hypothesis: h.id,
      card: 'reteach',
      technique,
      material: material.filter(m => m.ref),
      llm: h.kind === 'gap' && !own.length && !L?.chapter,
    };
  }
  if (h.kind === 'prerequisite') {
    const P = learnableIn(content, h.subject, h.target);
    const material: Material[] = [
      ...(P?.chapter ? [{ kind: 'section' as const, ref: P.chapter }] : []),
      ...(P?.exercises ?? [])
        .filter(ref => !o.failed?.has(ref))
        .slice(0, 2)
        .map(ref => ({ kind: 'exercise' as const, ref })),
    ];
    return { hypothesis: h.id, card: 'detour', technique, material, llm: !material.length };
  }
  const card = h.kind === 'interference' ? (subtypeOf(h.target)?.card ?? 'contrastive_pair') : 'counterexample';
  const ch = L?.chapter ? chapterIn(content, h.subject, L.chapter) : undefined;
  const material: Material[] = [];
  for (const kind of CARD_SOURCES[card] ?? []) {
    if (kind === 'table') {
      const want = TABLE_FOR[card];
      const t = want && ch?.tables.includes(want as 'compare') ? want : ch?.tables[0];
      if (t) material.push({ kind, ref: t });
    } else if (kind === 'neighbour') {
      for (const n of L?.with ?? [])
        for (const x of (learnableIn(content, h.subject, n)?.exercises ?? []).filter(y => !failed.has(y)).slice(0, 2))
          material.push({ kind, ref: x });
    } else if (kind === 'exercise') {
      const types = TYPES_FOR[card];
      const fit = own.filter(x => {
        const ex = exerciseIn(content, h.subject, x);
        if (h.kind === 'misconception')
          return (
            !!ex &&
            (ex.trap !== undefined ||
              ex.whyTags?.some(t => t?.misconception === h.target) === true ||
              (types ?? []).includes(ex.type ?? ''))
          );
        return !types || types.includes(ex?.type ?? '');
      });
      for (const x of fit.slice(0, 2)) material.push({ kind, ref: x });
    } else if (kind === 'pitfall' && ch?.pitfalls) material.push({ kind, ref: L?.chapter ?? '' });
    else if (kind === 'flashcard' && ch?.flashcards) material.push({ kind, ref: L?.chapter ?? '' });
    else if (kind === 'playbook' && ch?.playbooks) material.push({ kind, ref: L?.chapter ?? '' });
    else if (kind === 'section' && L?.chapter) material.push({ kind, ref: L.chapter });
    else if (kind === 'lesson' && LESSON_FOR[card]) material.push({ kind, ref: LESSON_FOR[card] ?? '' });
  }
  return { hypothesis: h.id, card, technique, material, llm: !material.length };
}

/** Every card of the taxonomy has a way to be made from a pack (checked by the tests with CARD_SOURCES). */
export const remediationCards = (): readonly string[] => ERROR_TAXONOMY.cards;
