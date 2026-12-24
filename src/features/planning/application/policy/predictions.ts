/**
 * Teacher predictions on the operation bus (plan LX-PED, Ξ24, docs/adr/064): plan.record_class_prediction and
 * plan.list_class_predictions, in the caller's tenancy unit of work.
 *
 *  · A teacher of the class predicts, before a lesson, how many of the class will get a subject or an exercise — a set of
 *    one to five questions of the lesson at once, each question of a lesson once (the set is kept whole or not at all). The
 *    prediction is theirs alone: row-level security lets only its author read it (no manager, no co-teacher), and no
 *    other operation reads it. It is never a grade and never reaches a learner.
 *  · A prediction is made before its lesson: its `from` is never more than `PREDICTION_SLACK_MS` before it is recorded
 *    (rule `from_past`), so no window is "predicted" whose answers the class picture already shows.
 *  · A prediction has a window, [from, to): the lesson and the days after it (a week unless the call names its end, at
 *    most 30 days: PREDICTION_WINDOW_MS, PREDICTION_WINDOW_MAX_MS), never the weeks of practice that follow, so it does
 *    not drift and is `final` once `to` has passed (phase-3 review S2-R2-01). `from` lies at most a year ahead.
 *  · Listing compares each with the answers the class's learners shared in its window (docs/adr/018, 047),
 *    k-anonymous: fewer than 5 learners leaves it waiting. The answers are read per class, subject and window, so one
 *    prediction never widens another's; when a read hits the cap (MAX_INSIGHT_EVENTS, newest kept) the window is
 *    incomplete and the prediction waits, `cut`, rather than being compared on part of it. The comparison is worked out
 *    each time; nothing is stored.
 *  · A refusal is audited, a prediction made is not (the audit log is the managers' reading: phase-3 review S1-04); the
 *    event carries ids only and never leaves the tenant by webhook (src/contracts/webhooks.ts).
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { MAX_INSIGHT_EVENTS } from '../../../../contracts/insight.ts';
import {
  MAX_PREDICTIONS_LISTED,
  PREDICTION_AHEAD_MAX_MS,
  PREDICTION_SLACK_MS,
  PREDICTION_WINDOW_MAX_MS,
  PREDICTION_WINDOW_MS,
  type ClassPrediction,
} from '../../../../contracts/pedagogy-runtime.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { calibration, compare, mayPredict, mayReadOwnPredictions, type Outcome } from '../../domain/policy/prediction.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';

export interface PredictionDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

export const predictionView = (p: ClassPrediction): Record<string, unknown> => ({
  id: p.id,
  tenantId: p.tenantId,
  classId: p.classId,
  ...(p.lessonRef !== null ? { lessonRef: p.lessonRef } : {}),
  subject: p.subject,
  ...(p.item !== null ? { item: p.item } : {}),
  predictedBp: p.predictedBp,
  from: iso(p.from),
  to: iso(p.to),
  recordedAt: iso(p.recordedAt),
});

export function handlePredictionOperations(bus: OperationBus, d: PredictionDeps): void {
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });

  bus.handle(
    'plan.record_class_prediction',
    async (
      input: {
        tenantId: string;
        classId: string;
        lessonRef?: string;
        from?: string;
        to?: string;
        predictions: readonly { subject: string; item?: string; predictedBp: number }[];
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const from = input.from !== undefined ? Date.parse(input.from) : now;
      if (!Number.isFinite(from)) return err(rule('from', 'from is a time'));
      // made before the lesson: never after it with the lesson's start as `from` (phase-3 review S1-17; 038 alike)
      if (from < now - PREDICTION_SLACK_MS) return err(rule('from_past', 'a prediction is made before the lesson begins'));
      // a lesson at most a year ahead (S2-R2-16), and a window of the lesson and the days after it (S2-R2-01)
      if (from > now + PREDICTION_AHEAD_MAX_MS) return err(rule('from_far', 'a prediction is for a lesson at most a year ahead'));
      const to = input.to !== undefined ? Date.parse(input.to) : from + PREDICTION_WINDOW_MS;
      if (!Number.isFinite(to) || to <= from || to > from + PREDICTION_WINDOW_MAX_MS)
        return err(rule('to', 'a prediction’s window ends after its start, at most 30 days later'));
      // each question of the set once
      const key = (q: { subject: string; item?: string | null }): string => `${q.subject}\u0000${q.item ?? ''}`;
      if (new Set(input.predictions.map(key)).size !== input.predictions.length)
        return err(rule('predicted', 'a question twice in the set'));
      return d.transact(person, async tx => {
        const action = 'plan.record_class_prediction';
        const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
        if (!tenant || !m) return err(noTenant());
        // teacher predictions are the pedagogy policy's (LX-PED): hidden while pedagogy.enabled is off (S2-10)
        if (m.status === 'active' && !(await featureOn(tx, input.tenantId, 'pedagogy'))) {
          await denied(tx, ctx, now, input.tenantId, action, input.classId, 'switched_off');
          return err(switchedOff(action));
        }
        const space = await tx.classroom.space(input.classId);
        if (!space || space.tenantId !== input.tenantId) {
          await denied(tx, ctx, now, input.tenantId, action, input.classId, 'not_found');
          return err(noClass(input.classId));
        }
        const teacher = (await tx.classroom.standing(input.tenantId, input.classId)).teacher;
        const no = mayPredict(person, tenant, m, teacher);
        if (no) {
          await denied(tx, ctx, now, input.tenantId, action, input.classId, no);
          return err(
            no === 'not_member'
              ? noTenant()
              : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } }),
          );
        }
        if (!(await tx.classroom.writable(input.tenantId))) return err(rule('erasing', 'your data in this tenant is being erased'));
        // a question of the lesson is predicted once: a prediction is never changed, and a later one would not be before the lesson
        if (input.lessonRef !== undefined) {
          const had = new Set((await tx.predictions.mine(input.tenantId, input.classId, MAX_PREDICTIONS_LISTED, input.lessonRef)).map(key));
          if (input.predictions.some(q => had.has(key(q))))
            return err(rule('predicted', 'this question of the lesson is predicted already'));
        }
        const made: ClassPrediction[] = input.predictions.map(q => ({
          id: safeId('pr_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          madeBy: person,
          lessonRef: input.lessonRef ?? null,
          subject: q.subject,
          item: q.item ?? null,
          predictedBp: q.predictedBp,
          from,
          to,
          recordedAt: now,
        }));
        const events: CloudEvent[] = [];
        for (const p of made) {
          // the teacher's own: not in the audit log, which managers read (phase-3 review S1-04); only a refusal is audited
          await tx.predictions.record(p);
          events.push({
            specversion: '1.0',
            id: d.newId(),
            source: '/noema/plan',
            type: 'noema.plan.ClassPredictionRecorded.v1',
            subject: p.id,
            time: iso(now),
            datacontenttype: 'application/json',
            tenantid: p.tenantId,
            ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
            // ids only: what the teacher predicted stays in their row
            data: { predictionId: p.id, tenantId: p.tenantId, classId: p.classId },
          });
        }
        await tx.outbox.append(events);
        return ok({ data: { predictions: made.map(predictionView) }, events: events.map(e => e.id) });
      });
    },
  );

  bus.handle(
    'plan.list_class_predictions',
    async (input: { tenantId: string; classId?: string; lessonRef?: string; limit?: number }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
        const no = mayReadOwnPredictions(person, tenant, m);
        if (no === 'not_member') return err(noTenant());
        if (!(await featureOn(tx, input.tenantId, 'pedagogy'))) {
          await denied(tx, ctx, now, input.tenantId, 'plan.list_class_predictions', input.classId ?? null, 'switched_off');
          return err(switchedOff('plan.list_class_predictions'));
        }
        if (no) {
          await denied(tx, ctx, now, input.tenantId, 'plan.list_class_predictions', input.classId ?? null, no);
          return err(new NoemaError('auth.forbidden', `plan.list_class_predictions refused (${no})`, { params: { reason: no } }));
        }
        const mine = await tx.predictions.mine(
          input.tenantId,
          input.classId ?? null,
          Math.min(input.limit ?? 50, MAX_PREDICTIONS_LISTED),
          input.lessonRef ?? null,
        );
        // each class's learners once, and its answers once per subject and start, as row-level security lets this
        // teacher read them: a prediction's window is its own, never widened by an older one
        type Events = Awaited<ReturnType<TenancyTx['insight']['answers']>>;
        const learnersOf = new Map<string, string[]>();
        for (const classId of new Set(mine.map(p => p.classId))) {
          const members = await tx.classroom.members(classId);
          learnersOf.set(classId, [...new Set(members.filter(e => e.role === 'learner').map(e => e.personId))].sort());
        }
        const windows = new Map<string, { events: Events; cut: boolean }>();
        const windowKey = (p: ClassPrediction): string => `${p.classId}\u0000${p.subject}\u0000${String(p.from)}\u0000${String(p.to)}`;
        for (const p of mine) {
          const w = windowKey(p);
          if (windows.has(w)) continue;
          const events = await tx.insight.answers(input.tenantId, p.classId, {
            subject: p.subject,
            from: p.from,
            to: p.to,
            limit: MAX_INSIGHT_EVENTS,
          });
          windows.set(w, { events, cut: events.length >= MAX_INSIGHT_EVENTS });
        }
        const items = mine.map(p => {
          const learners = learnersOf.get(p.classId);
          const w = windows.get(windowKey(p));
          const outcome: Outcome =
            !learners || !w
              ? { status: 'waiting', learners: 0 }
              : w.cut
                ? { status: 'waiting', learners: 0, cut: true }
                : compare(p, w.events, learners);
          // once its window has ended nothing it reads changes any more
          return { prediction: predictionView(p), outcome: now >= p.to ? { ...outcome, final: true as const } : outcome };
        });
        const cal = calibration(items.map(x => x.outcome));
        return ok({ data: { items, ...(cal ? { calibration: cal } : {}) } });
      });
    },
  );
}
