/**
 * L4 of the learner model, feedback (plan task LX-FB; design doc D §4.4–4.5): which of the 13 forms of feedback fits an
 * answer, how far it reveals (levels 1–4, default 1–2), the graded hints H0–H5 (the level used is the evidence's
 * condition), and when a self-explanation by tapping is due (right by luck, D06; right for a wrong reason, D07). Feedback
 * talks about the task, the process and self-regulation, never about the self (Hattie & Timperley).
 */
import type { Confidence } from '../l0/observations.ts';

export const FEEDBACK_VERSION = 1;

export const FEEDBACK_FORMS = [
  'immediate',
  'delayed',
  'elaborated',
  'socratic',
  'graded_hints',
  'contrastive',
  'worked_example',
  'counterexample',
  'error_specific',
  'counterfactual',
  'metacognitive',
  'feedforward',
  'debriefing',
] as const;
export type FeedbackForm = (typeof FEEDBACK_FORMS)[number];

export interface FeedbackSituation {
  readonly ok: boolean;
  readonly conf?: Confidence;
  readonly mode?: string;
  /** the same failure subtype a second time for this learner */
  readonly sameSubtypeAgain?: boolean;
  /** the open hypothesis of the learnable: a gap, a slip … */
  readonly kind?: 'gap' | 'misconception' | 'interference' | 'prerequisite' | 'slip';
  readonly simulation?: boolean;
  /** learning.feedback.hyper_correction (default on) */
  readonly hyperCorrection?: boolean;
  /** the tutor questionnaire's choice: Socratic or direct */
  readonly socratic?: boolean;
}

export interface FeedbackChoice {
  readonly form: FeedbackForm;
  /** how far it reveals at first: 1 the result, 2 why, 3 an example and the alternatives, 4 the evidence and history */
  readonly reveal: 1 | 2 | 3 | 4;
  /** never the solution (a slip: "look again") */
  readonly withSolution: boolean;
  /** a remediation card follows */
  readonly card: boolean;
  /** one concrete next step always follows (feedforward) */
  readonly feedforward: true;
  /** the reason code (ui.why.<code>) */
  readonly why: string;
}

/** The table of D §4.4, in its order. */
export function chooseFeedback(s: FeedbackSituation): FeedbackChoice {
  const base = { feedforward: true as const };
  if (s.mode === 'exam') return { ...base, form: 'delayed', reveal: 1, withSolution: false, card: false, why: 'exam_feedback_after' };
  if (s.simulation) return { ...base, form: 'debriefing', reveal: 3, withSolution: true, card: false, why: 'simulation_debrief' };
  if (s.ok) {
    if (s.conf === 'sure') return { ...base, form: 'immediate', reveal: 1, withSolution: false, card: false, why: 'right_and_sure' };
    return { ...base, form: 'elaborated', reveal: 2, withSolution: true, card: false, why: 'right_but_unsure' };
  }
  if (s.kind === 'slip') return { ...base, form: 'metacognitive', reveal: 1, withSolution: false, card: false, why: 'look_again' };
  if (s.sameSubtypeAgain) return { ...base, form: 'error_specific', reveal: 2, withSolution: true, card: true, why: 'same_mistake_again' };
  if (s.conf === 'sure' && s.hyperCorrection !== false)
    return {
      ...base,
      form: s.kind === 'misconception' ? 'counterexample' : 'contrastive',
      reveal: 3,
      withSolution: true,
      card: false,
      why: 'sure_but_wrong',
    };
  if (s.socratic) return { ...base, form: 'socratic', reveal: 1, withSolution: false, card: false, why: 'socratic_choice' };
  return { ...base, form: 'worked_example', reveal: 2, withSolution: true, card: false, why: 'gap_teach' };
}

// ---------------------------------------------------------------------------------------------------- hints (H0–H5)

/** H1 "notice…", H2 which element matters, H3 which principle, H4 a worked example like it, H5 the solution explained. */
export const HINT_LEVELS = ['notice', 'element', 'principle', 'worked_example', 'solution'] as const;

export interface HintAnswer {
  /** the level to show, or null when refused */
  readonly level: number | null;
  readonly refused?: 'think_first' | 'exam' | 'no_more';
}

/** The next hint: one level at a time, after the minimum time to think (hint gaming, D §4.2), never in an exam. */
export function nextHint(
  current: number,
  msSinceShown: number,
  o: { readonly minThinkSeconds?: number; readonly mode?: string } = {},
): HintAnswer {
  if (o.mode === 'exam') return { level: null, refused: 'exam' };
  if (current >= HINT_LEVELS.length) return { level: null, refused: 'no_more' };
  if (current === 0 && msSinceShown < (o.minThinkSeconds ?? 8) * 1000) return { level: null, refused: 'think_first' };
  return { level: current + 1 };
}

/** After a success with help H4 or more, an independent exercise must follow before anything counts as mastery. */
export const needsIndependentFollowUp = (ok: boolean, hints: number): boolean => ok && hints >= 4;

// ---------------------------------------------------------------------------------------------------- self-explanation (Ξ13)

export const SELF_EXPLANATION_FORMS = [
  'choose_reason',
  'choose_causes',
  'build_from_tiles',
  'rank_arguments',
  'pick_critical_cue',
  'mark_passage',
  'match_claims_evidence',
  'reject_weak_explanation',
  'choose_counterexample',
  'cause_effect_chain',
  'predict_consequences',
  'fix_peer_explanation',
  'teach_back_phrases',
  'what_would_change',
] as const;
export type SelfExplanationForm = (typeof SELF_EXPLANATION_FORMS)[number];

/** When a self-explanation is due as a second step: right with a guess (D06, maybe luck) or right but unsure (D07). */
export function selfExplanationDue(
  ok: boolean,
  conf: Confidence | undefined,
): { readonly form: SelfExplanationForm; readonly cause: 'D06' | 'D07' } | null {
  if (!ok) return null;
  if (conf === 'guess') return { form: 'choose_reason', cause: 'D06' };
  if (conf === 'think') return { form: 'choose_causes', cause: 'D07' };
  return null;
}
