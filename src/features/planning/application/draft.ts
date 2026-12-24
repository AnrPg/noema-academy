/**
 * Claude's draft of a lesson plan, for review (plan PD2-AI, docs/adr/061), on the operation bus. It builds on the lesson
 * plans' use cases (application/lesson.ts) and on human oversight (docs/adr/024, 041) rather than beside them:
 *
 *  · plan.draft_with_ai makes a draft as plan.create_lesson_plan does, from the texts Claude wrote and the items,
 *    outcomes and terms it proposes; the structure is checked by fixed rules (the pedagogy as plan.set_pedagogy checks it,
 *    then the lesson plan check, answered with the draft). The draft is marked with the call it came from (`aiRef`), and
 *    the oversight guard leaves a review item that names the same call (humanOversight `review`).
 *  · Nothing of it reaches a learner: a class's learners read a plan only once it is published, and only a person
 *    publishes (plan.publish_lesson_plan refuses an agent or a service). Publishing it is the approval: the database
 *    names the person and settles the review item (033_lesson_plans.sql; the memory adapter alike).
 *  · plan.get_draft shows the draft to those who review it: its author, the teachers of its class, the managers.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { AxisId } from '../../../contracts/pedagogy.ts';
import type { Finding, LessonPlan } from '../../../contracts/planning.ts';
import type { OversightItem } from '../../../contracts/audit.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { draftPedagogy, reviewOf } from '../domain/draft/draft.ts';
import { templateOf } from '../domain/lesson/templates.ts';
import { planView, type PlanInput, type PlanKit } from './lesson.ts';

const iso = (t: number): string => new Date(t).toISOString();

/** a draft as its reviewers get it */
export const draftView = (p: LessonPlan, findings: readonly Finding[], pending: readonly OversightItem[]): Record<string, unknown> => {
  const r = reviewOf(p, pending);
  return {
    plan: planView(p),
    findings,
    review: r
      ? {
          ref: r.ref,
          status: r.status,
          ...(r.queueItem !== null ? { queueItem: r.queueItem } : {}),
          ...(r.approvedBy !== null ? { approvedBy: r.approvedBy } : {}),
          ...(r.approvedAt !== null ? { approvedAt: iso(r.approvedAt) } : {}),
        }
      : null,
  };
};

export function handlePlanDraftOperations(bus: OperationBus, kit: PlanKit): void {
  bus.handle(
    'plan.draft_with_ai',
    async (input: PlanInput & { template?: string; pedagogy?: Partial<Record<AxisId, readonly string[]>> }, ctx) => {
      const r = await kit.make(input, ctx, {
        action: 'plan.draft_with_ai',
        event: 'DraftProduced',
        ai: true,
        check: true,
        pedagogy: i => {
          const template = input.template !== undefined ? templateOf(i.release, input.template) : undefined;
          if (input.template !== undefined && !template)
            return new NoemaError('state.not_found', `no template ${input.template}`, {
              params: { entity: 'template', id: input.template },
            });
          const drafted = draftPedagogy(i.release, template, input.pedagogy ?? {});
          const no = drafted.problems[0];
          return no ? kit.pedagogyError(no) : drafted.pedagogy;
        },
      });
      if (!r.ok) return r;
      // the review item names the draft's own ref, made by the server (phase-3 review S1-02, S2-03)
      return ok({
        data: draftView(r.value.plan, r.value.findings, []),
        events: r.value.events,
        ...(r.value.plan.aiRef !== null ? { oversightRef: r.value.plan.aiRef } : {}),
      });
    },
  );

  bus.handle('plan.get_draft', async (input: { tenantId: string; planId: string }, ctx) => {
    const r = await kit.forReview(ctx, 'plan.get_draft', input.tenantId, input.planId);
    if (!r.ok) return r;
    if (r.value.plan.aiRef === null)
      return err(new NoemaError('state.not_found', `no draft ${input.planId}`, { params: { entity: 'draft', id: input.planId } }));
    return ok({ data: draftView(r.value.plan, r.value.findings, r.value.pending) });
  });
}
