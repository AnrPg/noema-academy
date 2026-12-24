/**
 * The class picture on the operation bus (plan LX-CLASS part 1, docs/adr/047): report.get_class_insight,
 * report.get_class_misconception_map and plan.add_reteach, in the caller's unit of work.
 *
 *  · The picture is worked out every time (src/features/analytics/domain/insight.ts) from the answers the class's
 *    learners share with it (docs/adr/018), as row-level security lets the reader see them; nothing of it is stored.
 *  · Only a teacher of the class or a manager of the tenant reads it; a cell counted over fewer than 5 learners is held
 *    back. The options' tags come from the pack, which the teacher's device reads: the server never reads packs.
 *  · A teacher of the class or a manager plans a lesson to teach again, in their own name, for the class's learners;
 *    it is audited, and its event carries ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { isFailureSubtype } from '../../../contracts/errors/index.ts';
import { MAX_INSIGHT_EVENTS, type OptionTag, type Reteach } from '../../../contracts/insight.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { classInsight, mayPlanReteach, mayReadInsight, misconceptionMap, voidedKey, type InsightRefusal } from '../domain/insight.ts';

export interface InsightDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

/** the most planned lessons the picture lists */
const PLANNED_SHOWN = 50;

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

export const reteachView = (r: Reteach): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  classId: r.classId,
  title: r.title,
  ...(r.subject !== null ? { subject: r.subject } : {}),
  ...(r.item !== null ? { item: r.item } : {}),
  ...(r.choice !== null ? { choice: r.choice } : {}),
  ...(r.misconception !== null ? { misconception: r.misconception } : {}),
  ...(r.failure !== null ? { failure: r.failure } : {}),
  learners: r.learners,
  ...(r.plannedFor !== null ? { plannedFor: iso(r.plannedFor) } : {}),
  madeBy: r.madeBy,
  madeAt: iso(r.madeAt),
});

interface Filter {
  readonly tenantId: string;
  readonly classId: string;
  readonly subject?: string;
  readonly from?: string;
}

export function handleInsightOperations(bus: OperationBus, d: InsightDeps): void {
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  const refusal = (action: string, no: InsightRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

  /** the class, and whether the person may act on it (`write`: plan; otherwise read the picture) */
  const gate = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, input: Filter, write: boolean) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
    if (!m || !tenant) return { error: noTenant() } as const;
    const space = await tx.classroom.space(input.classId);
    if (!space || space.tenantId !== input.tenantId) {
      await denied(tx, ctx, now, input.tenantId, action, input.classId, 'not_found');
      return { error: noClass(input.classId) } as const;
    }
    const teacher = (await tx.classroom.standing(input.tenantId, input.classId)).teacher;
    const no = (write ? mayPlanReteach : mayReadInsight)(ctx.principal.id, tenant, m, teacher);
    if (no) {
      await denied(tx, ctx, now, input.tenantId, action, input.classId, no);
      return { error: refusal(action, no) } as const;
    }
    return { ok: true } as const;
  };

  /** the class's learners and the answers shared with it under the filter (the newest, at most MAX_INSIGHT_EVENTS) */
  const sources = async (tx: TenancyTx, input: Filter, from: number | null) => {
    const [members, events] = await Promise.all([
      tx.classroom.members(input.classId),
      tx.insight.answers(input.tenantId, input.classId, { subject: input.subject ?? null, from, limit: MAX_INSIGHT_EVENTS + 1 }),
    ]);
    const cut = events.length > MAX_INSIGHT_EVENTS;
    return {
      learners: [...new Set(members.filter(e => e.role === 'learner').map(e => e.personId))].sort(),
      events: cut ? events.slice(1) : events,
      cut,
    };
  };

  /** the exercises the content-quality analysis voided for the class, in one read (docs/adr/048, S2-27, R2-S2-08) */
  const voidedOf = async (tx: TenancyTx, input: Filter): Promise<Set<string>> =>
    new Set((await tx.quality.voided(input.tenantId, input.classId, null)).map(v => voidedKey(v.subject, v.item)));

  bus.handle('report.get_class_insight', async (input: Filter, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const from = input.from !== undefined ? Date.parse(input.from) : null;
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, now, 'report.get_class_insight', input, false);
      if ('error' in g) return err(g.error);
      const s = await sources(tx, input, from);
      const voided = await voidedOf(tx, input);
      const picture = classInsight(s.events, s.learners, { subject: input.subject ?? null, from, voided });
      const planned = await tx.insight.reteaches(input.tenantId, input.classId, PLANNED_SHOWN);
      return ok({ data: { ...picture, planned: planned.map(reteachView), ...(s.cut ? { cut: 'oldest' } : {}) } });
    });
  });

  bus.handle('report.get_class_misconception_map', async (input: Filter & { tags?: readonly OptionTag[] }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const from = input.from !== undefined ? Date.parse(input.from) : null;
    const bad = (input.tags ?? []).find(t => t.failure !== undefined && !isFailureSubtype(t.failure));
    if (bad?.failure !== undefined) return err(rule('failure', `${bad.failure} is not a failure subtype of the error ontology`));
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, now, 'report.get_class_misconception_map', input, false);
      if ('error' in g) return err(g.error);
      const s = await sources(tx, input, from);
      // voided exercises count for nothing in the misconception map either (R2-S2-08)
      const voided = await voidedOf(tx, input);
      const map = misconceptionMap(s.events, s.learners, input.tags ?? [], { subject: input.subject ?? null, from, voided });
      return ok({ data: { ...map, ...(s.cut ? { cut: 'oldest' } : {}) } });
    });
  });

  bus.handle(
    'plan.add_reteach',
    async (
      input: Filter & {
        title: string;
        item?: string;
        choice?: string;
        misconception?: string;
        failure?: string;
        learners?: readonly string[];
        plannedFor?: string;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const title = input.title.trim();
      if (!title) return err(rule('title', 'a plan has a title'));
      if (input.choice !== undefined && input.item === undefined) return err(rule('choice_item', 'a wrong answer is an exercise’s'));
      if (input.subject === undefined && input.item === undefined && input.misconception === undefined && input.failure === undefined)
        return err(rule('target', 'a plan names what it teaches again: a subject, an exercise, a misconception or a failure subtype'));
      const failure: string | undefined = input.failure;
      if (failure !== undefined && !isFailureSubtype(input.failure))
        return err(rule('failure', `${failure} is not a failure subtype of the error ontology`));
      const learners = [...new Set(input.learners ?? [])].sort();
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, now, 'plan.add_reteach', input, true);
        if ('error' in g) return err(g.error);
        if (!(await tx.classroom.writable(input.tenantId))) {
          await denied(tx, ctx, now, input.tenantId, 'plan.add_reteach', input.classId, 'erasing');
          return err(rule('erasing', 'your data in this tenant is being erased'));
        }
        if (learners.length) {
          const enrolled = new Set(
            (await tx.classroom.members(input.classId))
              .filter(e => e.role === 'learner' && (e.until === null || e.until > now))
              .map(e => e.personId),
          );
          const outside = learners.filter(l => !enrolled.has(l));
          if (outside.length) return err(rule('learners', 'a plan is for the class’s learners'));
        }
        const r: Reteach = {
          id: safeId('rt_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          title,
          subject: input.subject ?? null,
          item: input.item ?? null,
          choice: input.choice ?? null,
          misconception: input.misconception ?? null,
          failure: input.failure ?? null,
          learners,
          plannedFor: input.plannedFor !== undefined ? Date.parse(input.plannedFor) : null,
          madeBy: person,
          madeAt: now,
        };
        await tx.insight.addReteach(r);
        // the audit names the plan and how many it is for, never who
        await audited(tx, ctx, now, r.tenantId, 'plan.add_reteach', r.id, [String(learners.length)]);
        const e: CloudEvent = {
          specversion: '1.0',
          id: d.newId(),
          source: '/noema/plan',
          type: 'noema.plan.ReteachAdded.v1',
          subject: r.id,
          time: iso(now),
          datacontenttype: 'application/json',
          tenantid: r.tenantId,
          ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
          data: { tenantId: r.tenantId, classId: r.classId, reteachId: r.id },
        };
        await tx.outbox.append([e]);
        return ok({ data: reteachView(r), events: [e.id] });
      });
    },
  );
}
