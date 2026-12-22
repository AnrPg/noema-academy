/**
 * The pedagogy at run time (plan task LX-PED0; ADR 027; design doc D §6): terms bound to rules the agents and the session
 * follow, with a priority, in a policy that has a version. Phase 1 has one policy, "noema self-study", that names the rules
 * the engines already apply (retrieval, spacing, interleaving, hyper-correction, metacognition, scaffolding), and turns the
 * tutor questionnaire's answers into terms. Each move of a session says which term led to it.
 */

export type Coverage = 'executable' | 'constraint' | 'rationale';

export interface Binding {
  readonly term: string;
  /** what it makes the app do (codes; the session and the agents read them) */
  readonly rules: readonly string[];
  /** lower first when two terms disagree (D §6.3: after law, accommodations and the teacher's locks) */
  readonly priority: number;
  readonly coverage: Coverage;
}

export interface PedagogyPolicy {
  /** name@semver: pedagogy.policy_version */
  readonly id: string;
  readonly bindings: readonly Binding[];
}

const B = (term: string, priority: number, rules: readonly string[], coverage: Coverage = 'executable'): Binding => ({
  term,
  priority,
  rules,
  coverage,
});

/** "noema self-study" 1.0.0: the rules the engines already follow, as bindings. */
export const SELF_STUDY_POLICY: PedagogyPolicy = Object.freeze({
  id: 'noema-self-study@1.0.0',
  bindings: Object.freeze([
    B('wellbeing', 1, ['intervention_budget', 'quiet_mode', 'stop_when_tired'], 'constraint'),
    B('retrieval', 10, ['question_before_reveal', 'hints_after_think_time', 'warm_up_with_recall']),
    B('spacing', 11, ['fsrs_schedule', 'recheck_1_7_21_35']),
    B('interleaving', 12, ['confusables_blocked_until_first_distinction', 'then_mixed']),
    B('hyper_correction', 13, ['elaborate_when_sure_and_wrong']),
    B('metacognition', 14, ['stages_0_5', 'confidence_buttons', 'fading_prompts']),
    B('scaffolding', 15, ['target_success_70_85', 'graded_hints', 'fade_support']),
    B('cognitive_conflict', 16, ['counterexample_for_misconception', 'poe_when_trust']),
    B('formative_assessment', 17, ['one_probe_a_day', 'no_probe_in_exam']),
    B('mastery_learning', 18, ['independent_in_2_families_on_2_days', 'prerequisite_first']),
    B('self_explanation', 19, ['reason_after_lucky_or_unsure_right']),
    B('gradual_introduction', 20, ['teach_before_ask'], 'constraint'),
    B('quality', 30, ['flagged_items_out'], 'constraint'),
  ]),
});

export interface TutorAnswers {
  /** noema_tutor_profile: Socratic or direct */
  readonly style?: 'socratic' | 'direct';
  /** depth-first or breadth-first */
  readonly order?: 'depth' | 'breadth';
}

/** The policy with the tutor questionnaire's answers as terms (they come after the defaults; they never override safety). */
export function policyFor(t: TutorAnswers = {}, base: PedagogyPolicy = SELF_STUDY_POLICY): PedagogyPolicy {
  const extra: Binding[] = [];
  if (t.style === 'socratic') extra.push(B('socratic', 21, ['questions_before_explanations']));
  if (t.style === 'direct') extra.push(B('direct_instruction', 21, ['explanation_first']));
  if (t.order === 'depth') extra.push(B('depth_first', 22, ['finish_a_concept_before_the_next']));
  if (t.order === 'breadth') extra.push(B('breadth_first', 22, ['survey_before_depth']));
  return extra.length ? { id: base.id, bindings: [...base.bindings, ...extra] } : base;
}

export const bindingOf = (p: PedagogyPolicy, term: string): Binding | undefined => p.bindings.find(b => b.term === term);
export const hasRule = (p: PedagogyPolicy, rule: string): boolean => p.bindings.some(b => b.rules.includes(rule));
