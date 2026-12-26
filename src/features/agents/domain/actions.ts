/**
 * The catalogue of the actions the learning agents may propose (ADR 019): each with the least power it needs, the outcome
 * measure declared before it is applied (ADR 024, Ξ28), and the pedagogical term that justifies it (ADR 027). An agent may
 * propose only the actions of its manifest; the governor caps the power.
 */
import type { Power } from '../../compliance/domain/decision-record.ts';

export const POWER_RANK: Readonly<Record<Power, number>> = Object.freeze({ inform: 0, suggest: 1, nudge: 2, block: 3, enforce: 4 });
export const minPower = (a: Power, b: Power): Power => (POWER_RANK[a] <= POWER_RANK[b] ? a : b);

/** The outcome measures (outcomes.ts measures them from the evidence that follows). */
export type Measure =
  | 'next_independent_ok'
  | 'misconception_gone_7d'
  | 'hypothesis_closed'
  | 'session_completed'
  | 'calibration_improves'
  // the teacher's advisor (docs/adr/093): did the teacher practise or plan with the suggested term afterwards?
  | 'technique_taken_up'
  | 'none';

export interface ActionInfo {
  readonly power: Power;
  readonly measure: Measure;
  /** the term of the pedagogy policy that justifies it (policy.ts), or a safety reason */
  readonly term: string;
}

export const ACTIONS = Object.freeze({
  recheck: { power: 'suggest', measure: 'next_independent_ok', term: 'spacing' },
  retention_overview: { power: 'inform', measure: 'none', term: 'spacing' },
  remediate: { power: 'suggest', measure: 'misconception_gone_7d', term: 'cognitive_conflict' },
  reteach: { power: 'suggest', measure: 'next_independent_ok', term: 'scaffolding' },
  probe: { power: 'suggest', measure: 'hypothesis_closed', term: 'formative_assessment' },
  prereq_detour: { power: 'suggest', measure: 'next_independent_ok', term: 'mastery_learning' },
  plan_session: { power: 'suggest', measure: 'session_completed', term: 'retrieval' },
  change_representation: { power: 'suggest', measure: 'next_independent_ok', term: 'scaffolding' },
  harder_item: { power: 'suggest', measure: 'session_completed', term: 'scaffolding' },
  easier_success: { power: 'suggest', measure: 'session_completed', term: 'scaffolding' },
  segment: { power: 'suggest', measure: 'session_completed', term: 'scaffolding' },
  micro_lesson: { power: 'suggest', measure: 'calibration_improves', term: 'metacognition' },
  calibration_mirror: { power: 'inform', measure: 'calibration_improves', term: 'metacognition' },
  ask_prediction: { power: 'suggest', measure: 'calibration_improves', term: 'metacognition' },
  suggest_break: { power: 'nudge', measure: 'session_completed', term: 'wellbeing' },
  streak_freeze_offer: { power: 'inform', measure: 'none', term: 'wellbeing' },
  hyper_correct: { power: 'suggest', measure: 'next_independent_ok', term: 'hyper_correction' },
  self_explain: { power: 'suggest', measure: 'next_independent_ok', term: 'self_explanation' },
  independent_followup: { power: 'suggest', measure: 'next_independent_ok', term: 'retrieval' },
  review_item: { power: 'inform', measure: 'none', term: 'quality' },
  // the teacher's advisor (docs/adr/093): one technique a week, read by the teacher on request; it never acts
  suggest_technique: { power: 'inform', measure: 'technique_taken_up', term: 'teacher_development' },
} satisfies Record<string, ActionInfo>);

export type ActionId = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS).sort() as ActionId[];
export const actionInfo = (a: string): ActionInfo | undefined => (ACTIONS as Readonly<Record<string, ActionInfo>>)[a];

/** Claims the governor never accepts (myths, D §6.2): a proposal that rests on one is rejected. */
export const MYTHS: readonly string[] = [
  'learning_style',
  'learning_styles',
  'left_brain',
  'right_brain',
  'brain_gym',
  'multiple_intelligences',
];
