/**
 * The teacher's advisor (plan TD1-SIM, code Τ4, docs/adr/093): an agent of this framework that works for a teacher, not
 * a learner. Its manifest and its policy are here, next to the learning agents', so the governor decides its proposals
 * the same way (manifest, power, policy, rollout) and writes the same decision record; the outcome loop (outcomes.ts)
 * measures it with `technique_taken_up`. Its proposals are made from the teacher's own data by the teacher-dev feature
 * (src/features/teacher-dev/domain/advisor.ts): on a learner's blackboard it proposes nothing, and it is not one of the
 * ten learning agents (AGENTS).
 *
 * It informs, never more: it runs observe_only (the locked text of Τ4), so it never acts on the teacher's work — no plan
 * changed, no rehearsal started, no notification; its one weekly proposal is information the teacher reads when they
 * ask. It steers the teacher's own training, never a learner's learning.
 */
import type { AgentManifest } from './agents.ts';
import type { PedagogyPolicy } from './policy.ts';

export const advisor: AgentManifest = {
  id: 'advisor',
  version: '1.0.0',
  reads: ['teacher'],
  actions: ['suggest_technique'],
  propose: () => [],
};

/** The agents that work for a teacher (the governor's `agents` for a teacher's board). */
export const TEACHER_AGENTS: readonly AgentManifest[] = Object.freeze([advisor]);

/** "noema teacher development" 1.0.0: what justifies the advisor's one action. */
export const TEACHER_DEV_POLICY: PedagogyPolicy = Object.freeze({
  id: 'noema-teacher-development@1.0.0',
  bindings: Object.freeze([
    {
      term: 'teacher_development',
      rules: ['one_technique_a_week', 'proposal_never_grade', 'seen_by_the_teacher_alone'],
      priority: 1,
      coverage: 'constraint' as const,
    },
  ]),
});
