/**
 * An AI draft of a lesson plan, for review (plan PD2-AI, docs/adr/061). Claude writes only the texts and proposes the
 * terms; what is kept is decided here by fixed rules, the same as a person's choices (the template applied first, then
 * each axis as plan.set_pedagogy checks it), and its review stands on the plan alone: it waits until a person publishes
 * it, and publishing it is the approval.
 */
import type { AxisId, PedagogyRelease } from '../../../../contracts/pedagogy.ts';
import type { LessonPlan, PlanPedagogy, PlanTemplate, ReviewStatus } from '../../../../contracts/planning.ts';
import type { OversightItem } from '../../../../contracts/audit.ts';
import { pedagogyProblems, type PedagogyProblem } from '../lesson/plan.ts';
import { applyTemplate, setAxis } from '../lesson/templates.ts';

const EMPTY: PlanPedagogy = { terms: {}, template: null, variants: [] };
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every(x => b.includes(x));

/**
 * The pedagogy of a draft: the template's (when one is named), then the terms proposed per axis. A term that is not on
 * its axis, a myth, an unknown id, or a choice the template does not allow is a problem: the draft is refused with it,
 * as a person's plan.set_pedagogy would be. Proposing a locked axis's own terms again is no problem.
 */
export function draftPedagogy(
  release: PedagogyRelease,
  template: PlanTemplate | undefined,
  proposed: Partial<Record<AxisId, readonly string[]>>,
): { pedagogy: PlanPedagogy; problems: PedagogyProblem[] } {
  let p = template ? applyTemplate(EMPTY, template).pedagogy : EMPTY;
  const problems: PedagogyProblem[] = [];
  for (const [axis, list] of Object.entries(proposed) as [AxisId, readonly string[]][]) {
    const terms = [...new Set(list)];
    const locked = template?.rules.find(r => r.axis === axis && r.mode === 'locked');
    if (locked && same(locked.terms, terms)) continue;
    const no = pedagogyProblems(release, template, p, axis, terms);
    if (no.length) problems.push(...no);
    else p = { ...p, terms: setAxis(p.terms, axis, terms) };
  }
  return { pedagogy: p, problems };
}

export type { ReviewStatus } from '../../../../contracts/planning.ts';

/**
 * Where a draft's review stands: approved once a person published it (who and when); rejected once a manager rejected
 * its review item (phase-3 review S1-03); discarded once a person discarded it; awaiting until then.
 */
export function reviewOf(
  plan: Pick<LessonPlan, 'aiRef' | 'aiRejected' | 'status' | 'publishedBy' | 'publishedAt'>,
  pending: readonly Pick<OversightItem, 'id' | 'kind' | 'resultRef'>[],
): { ref: string; status: ReviewStatus; queueItem: string | null; approvedBy: string | null; approvedAt: number | null } | null {
  if (plan.aiRef === null) return null;
  const approved = plan.status === 'published';
  const item = pending.find(i => i.kind === 'review' && i.resultRef === plan.aiRef);
  return {
    ref: plan.aiRef,
    status: approved ? 'approved' : plan.status === 'discarded' ? 'discarded' : plan.aiRejected ? 'rejected' : 'awaiting_approval',
    queueItem: plan.status === 'draft' && item ? item.id : null,
    approvedBy: approved ? plan.publishedBy : null,
    approvedAt: approved ? plan.publishedAt : null,
  };
}
