/**
 * Assignments on the operation bus (plan A1-ASG, part 1, docs/adr/035): assign.create_from_pack, assign.create_from_bank,
 * assign.publish, assign.set_late_policy, assign.set_variant_for, assign.grant_extension, assign.preview,
 * assign.list_assignees, assign.list_for_class and assign.get_due_for, in the caller's unit of work.
 *
 *  · Who may do what is src/features/assignments/domain/assignment.ts; row-level security keeps the same rules, so a
 *    learner reads only what was published to them in a class they are in, whatever the API is asked.
 *  · Publishing tells each learner it goes to (kind assign.published); publishing again changes nothing, with the same
 *    event.
 *  · A learner sees their own due time and items (variant, extension), never who else it went to.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  DAY_MS,
  draftRefOfAssignment,
  type Assignment,
  type AssignmentVariant,
  type Extension,
  type LatePolicy,
  type WorkKind,
} from '../../../contracts/assignments.ts';
import { PENDING_WINDOW_DAYS } from '../../../contracts/pending.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { tell } from '../../communication/application/notify.ts';
import { overSummary, recordOverLimit, timeZoneOf, weighWork } from './workload.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import {
  addressedTo,
  assignmentFrom,
  draftProblem,
  effectiveDue,
  effectiveItems,
  latePolicyProblem,
  mayReadAssignments,
  mayRunAssignments,
  phaseOf,
  type AssignRefusal,
  type Draft,
} from '../domain/assignment.ts';

export interface AssignmentDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
/** how many published assignments, the newest due first, assign.get_due_for reads with includeClosed (S2-16) */
const DUE_HISTORY = 500;
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

interface Common {
  readonly tenantId: string;
  readonly classId: string;
  readonly title: string;
  readonly instructions?: string;
  readonly learners?: readonly string[];
  readonly dueAt: string;
  readonly latePolicy?: LatePolicy;
  readonly points?: number;
  readonly estimatedMinutes?: number;
  readonly workKind?: WorkKind;
}

/** What a teacher sees of an assignment. */
const teacherView = (a: Assignment): Record<string, unknown> => ({
  id: a.id,
  tenantId: a.tenantId,
  classId: a.classId,
  title: a.title,
  instructions: a.instructions,
  source: a.source,
  ...(a.learners !== null ? { learners: a.learners } : {}),
  dueAt: iso(a.dueAt),
  latePolicy: a.latePolicy,
  ...(a.points !== null ? { points: a.points } : {}),
  ...(a.estimatedMinutes !== null ? { estimatedMinutes: a.estimatedMinutes } : {}),
  workKind: a.workKind,
  status: a.status,
  createdBy: a.createdBy,
  createdAt: iso(a.createdAt),
  ...(a.publishedAt !== null ? { publishedAt: iso(a.publishedAt) } : {}),
  ...(a.aiDraft
    ? {
        aiDraft: {
          ref: a.aiDraft.ref,
          ...(a.aiDraft.approvedBy !== null ? { approvedBy: a.aiDraft.approvedBy } : {}),
          ...(a.aiDraft.approvedAt !== null ? { approvedAt: iso(a.aiDraft.approvedAt) } : {}),
        },
      }
    : {}),
});

/** What a learner sees: their own due time and items, the phase at `now`; never who else it went to. */
const learnerView = (
  a: Assignment,
  v: AssignmentVariant | null,
  x: Extension | null,
  now: number,
  timeZone: string,
): Record<string, unknown> => {
  const due = effectiveDue(a, v, x, timeZone);
  // the others it went to are not the learner's to see
  const rest = teacherView({ ...a, learners: null, aiDraft: null });
  return {
    ...rest,
    source: { ...a.source, items: effectiveItems(a, v) },
    dueAt: iso(due),
    phase: phaseOf(a, due, now),
    ...(due !== a.dueAt ? { classDueAt: iso(a.dueAt) } : {}),
    adjusted: v !== null || x !== null,
    ...(v?.excused === true ? { excused: true } : {}),
  };
};

export function handleAssignmentOperations(bus: OperationBus, d: AssignmentDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/assign',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });
  const noAssignment = (id: string): NoemaError =>
    new NoemaError('state.not_found', `no assignment ${id}`, { params: { entity: 'assignment' } });
  const refusal = (action: string, no: AssignRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  const when = (raw: string): number => Date.parse(raw);
  /** an agent or a service, not a person */
  const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';

  /** a change to a class's assignments: refused (and audited) unless the person teaches it or manages the tenant */
  const running = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string, classId: string) => {
    const writable = await tx.classroom.writable(tenantId);
    const [tenant, m, space] = await Promise.all([
      tx.tenancy.getTenant(tenantId),
      tx.tenancy.myMembership(tenantId),
      tx.classroom.space(classId),
    ]);
    if (!space || space.tenantId !== tenantId) {
      if (m) await denied(tx, ctx, now, tenantId, action, classId, 'not_found');
      return { error: m ? noClass(classId) : noTenant() } as const;
    }
    const no = mayRunAssignments(ctx.principal.id, tenant, m, await tx.classroom.standing(tenantId, classId));
    if (no) {
      await denied(tx, ctx, now, tenantId, action, classId, no);
      return { error: refusal(action, no) } as const;
    }
    if (!writable) {
      await denied(tx, ctx, now, tenantId, action, classId, 'erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') } as const;
    }
    return { ok: true } as const;
  };

  /** an assignment the person runs: it must be in the tenant, and they must run its class */
  const runningAssignment = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string, id: string) => {
    const a = await tx.assign.get(id);
    if (!a || a.tenantId !== tenantId) {
      const m = await tx.tenancy.myMembership(tenantId);
      if (m) await denied(tx, ctx, now, tenantId, action, id, 'not_found');
      return { error: m ? noAssignment(id) : noTenant() } as const;
    }
    const run = await running(tx, ctx, now, action, tenantId, a.classId);
    if ('error' in run) return { error: run.error } as const;
    return { assignment: a } as const;
  };

  /** the class's current learners */
  const learnersOf = async (tx: TenancyTx, classId: string): Promise<string[]> =>
    (await tx.classroom.members(classId)).filter(e => e.role === 'learner' && e.until === null).map(e => e.personId);

  const reading = async (tx: TenancyTx, person: string, tenantId: string): Promise<NoemaError | null> => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    const no = mayReadAssignments(person, tenant, m);
    return no ? refusal('assign.read', no) : null;
  };

  const ACTIONS = { pack: 'assign.create_from_pack', bank: 'assign.create_from_bank', lesson: 'assign.draft_from_lesson' } as const;
  const create = (kind: 'pack' | 'bank' | 'lesson') => async (input: Common & Record<string, unknown>, ctx: CallContext) => {
    const person = ctx.principal.id;
    const now = d.now();
    const action = ACTIONS[kind];
    // an agent's draft carries a ref the server makes from its id, and its oversight review item names the same
    // (docs/adr/041); never the call's correlation id, which the client chooses (phase-3 review S1-02)
    const id = safeId('as_', d.newId());
    const aiDraftRef = kind === 'lesson' && automated(ctx) ? draftRefOfAssignment(id) : undefined;
    return d.transact(person, async tx => {
      const run = await running(tx, ctx, now, action, input.tenantId, input.classId);
      if ('error' in run) return err(run.error);
      if (input.latePolicy && latePolicyProblem(input.latePolicy))
        return err(rule('penalty_range', 'a penalty is 1 to 100 percent a day, at most 1 to 100 percent in all'));
      if (input.learners?.length) {
        const inClass = new Set(await learnersOf(tx, input.classId));
        if (!input.learners.every(l => inClass.has(l))) return err(rule('not_in_class', 'every learner named must be in the class'));
      }
      const draft: Draft = {
        id,
        tenantId: input.tenantId,
        classId: input.classId,
        title: input.title,
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        learners: input.learners ?? null,
        dueAt: when(input.dueAt),
        ...(input.latePolicy ? { latePolicy: input.latePolicy } : {}),
        points: input.points ?? null,
        estimatedMinutes: input.estimatedMinutes ?? null,
        workKind: input.workKind ?? 'homework',
        by: person,
        at: now,
        ...(aiDraftRef !== undefined ? { aiDraftRef } : {}),
      };
      const a =
        kind !== 'bank'
          ? assignmentFrom.pack(draft, {
              packId: input['packId'] as string,
              ...(input['chapter'] !== undefined ? { chapter: input['chapter'] as number } : {}),
              ...(input['section'] !== undefined ? { section: input['section'] as string } : {}),
              ...(input['exercises'] !== undefined ? { items: input['exercises'] as string[] } : {}),
            })
          : assignmentFrom.bank(draft, input['items'] as string[]);
      const problem = draftProblem(a, now);
      if (problem)
        return err(
          rule(
            problem,
            problem === 'title'
              ? 'an assignment needs a title'
              : problem === 'due_in_past'
                ? 'the due time has passed'
                : 'a section is named with its chapter',
          ),
        );
      await tx.assign.create(a);
      await audited(tx, ctx, now, a.tenantId, action, a.id, [a.classId]);
      const e = event(
        ctx,
        kind === 'lesson' ? 'noema.assign.AssignmentDrafted.v1' : 'noema.assign.AssignmentCreated.v1',
        a.id,
        a.tenantId,
        {
          assignmentId: a.id,
          classId: a.classId,
          tenantId: a.tenantId,
        },
      );
      await tx.outbox.append([e]);
      return ok({ data: teacherView(a), events: [e.id], ...(aiDraftRef !== undefined ? { oversightRef: aiDraftRef } : {}) });
    });
  };
  bus.handle('assign.create_from_pack', create('pack'));
  bus.handle('assign.create_from_bank', create('bank'));
  bus.handle('assign.draft_from_lesson', create('lesson'));

  bus.handle('assign.publish', async (input: { tenantId: string; assignmentId: string; acknowledgeOverLimit?: boolean }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await runningAssignment(tx, ctx, now, 'assign.publish', input.tenantId, input.assignmentId);
      if ('error' in run) return err(run.error);
      const a = run.assignment;
      // published again: the same event's id as the first time; it is written only once
      const e = event(
        ctx,
        'noema.assign.AssignmentPublished.v1',
        a.id,
        a.tenantId,
        { assignmentId: a.id, classId: a.classId, tenantId: a.tenantId },
        `ev_published_${a.id}`,
      );
      if (a.status !== 'draft') return ok({ data: { ...teacherView(a), already: true }, events: [e.id] });
      // an agent's draft reaches learners only once a person approved it, and publishing it is that approval
      if (a.aiDraft && automated(ctx)) {
        await denied(tx, ctx, now, a.tenantId, 'assign.publish', a.id, 'ai_draft');
        return err(
          new NoemaError('auth.forbidden', 'a person publishes a draft Claude made', {
            params: { action: 'assign.publish', reason: 'ai_draft' },
          }),
        );
      }
      if (a.dueAt <= now) return err(rule('due_in_past', 'the due time has passed: set a later one first'));
      // the homework load (S1-ASG, docs/adr/086): work that takes a learner over a limit is published only once the
      // teacher acknowledged it (assign.check_workload shows what it does); never refused beyond that
      const weighed = await weighWork(tx, a);
      const over = weighed !== null && weighed.conflicts.length > 0;
      if (over && input.acknowledgeOverLimit !== true) {
        const s = overSummary(weighed);
        return err(
          new NoemaError('input.constraint', 'this work takes learners over a load limit: check it, then publish it acknowledging that', {
            params: { rule: 'over_load_limit', learners: s.learners, days: s.days.length },
          }),
        );
      }
      if (!(await tx.assign.publish(a.id, now))) return err(noAssignment(a.id));
      const published: Assignment = {
        ...a,
        status: 'published',
        publishedAt: now,
        aiDraft: a.aiDraft ? { ...a.aiDraft, approvedBy: person, approvedAt: now } : null,
      };
      await audited(tx, ctx, now, a.tenantId, 'assign.publish', a.id, [
        a.classId,
        ...(a.aiDraft ? ['ai_draft_approved'] : []),
        ...(over ? ['over_load_limit'] : []),
      ]);
      const overLimit = over
        ? await recordOverLimit(tx, a, weighed, person, now, (type, data) => event(ctx, type, a.id, a.tenantId, data))
        : null;
      // each learner it goes to hears of it in the app (and by e-mail or push as they chose)
      const to = (await learnersOf(tx, a.classId)).filter(l => addressedTo(a, l));
      await tell(tx, {
        tenantId: a.tenantId,
        kind: 'assign.published',
        params: { assignmentId: a.id, classId: a.classId },
        source: a.id,
        by: person,
        at: now,
        to,
        newId: d.newId,
      });
      await tx.outbox.append([e]);
      return ok({
        data: { ...teacherView(published), already: false, recipients: to.length, ...(overLimit ? { overLimit: overLimit.summary } : {}) },
        events: overLimit ? [e.id, overLimit.event.id] : [e.id],
      });
    });
  });

  bus.handle('assign.set_late_policy', async (input: { tenantId: string; assignmentId: string; policy: LatePolicy }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await runningAssignment(tx, ctx, now, 'assign.set_late_policy', input.tenantId, input.assignmentId);
      if ('error' in run) return err(run.error);
      if (latePolicyProblem(input.policy))
        return err(rule('penalty_range', 'a penalty is 1 to 100 percent a day, at most 1 to 100 percent in all'));
      const policy: LatePolicy =
        input.policy.kind === 'penalty'
          ? { kind: 'penalty', perDay: input.policy.perDay, max: input.policy.max }
          : { kind: input.policy.kind };
      await tx.assign.setLatePolicy(run.assignment.id, policy);
      await audited(tx, ctx, now, input.tenantId, 'assign.set_late_policy', run.assignment.id, [policy.kind]);
      const e = event(ctx, 'noema.assign.LatePolicySet.v1', run.assignment.id, input.tenantId, {
        assignmentId: run.assignment.id,
        tenantId: input.tenantId,
        kind: policy.kind,
      });
      await tx.outbox.append([e]);
      return ok({ data: teacherView({ ...run.assignment, latePolicy: policy }), events: [e.id] });
    });
  });

  /** the learner must be one of the class's current learners, and the assignment must go to them */
  const forLearner = async (tx: TenancyTx, a: Assignment, learnerId: string): Promise<NoemaError | null> => {
    const inClass = (await learnersOf(tx, a.classId)).includes(learnerId);
    if (!inClass) return rule('not_in_class', 'the learner is not in the class');
    return addressedTo(a, learnerId) ? null : rule('not_addressed', 'the assignment does not go to this learner');
  };

  bus.handle(
    'assign.set_variant_for',
    async (
      input: {
        tenantId: string;
        assignmentId: string;
        learnerId: string;
        items?: readonly string[];
        extraDays?: number;
        excused?: boolean;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const run = await runningAssignment(tx, ctx, now, 'assign.set_variant_for', input.tenantId, input.assignmentId);
        if ('error' in run) return err(run.error);
        const a = run.assignment;
        const no = await forLearner(tx, a, input.learnerId);
        if (no) return err(no);
        const v: AssignmentVariant = {
          tenantId: a.tenantId,
          classId: a.classId,
          assignmentId: a.id,
          learnerId: input.learnerId,
          items: input.items?.length ? [...new Set(input.items)] : null,
          extraDays: input.extraDays ?? 0,
          ...(input.excused === true ? { excused: true } : {}),
          setBy: person,
          setAt: now,
        };
        await tx.assign.setVariant(v);
        await audited(tx, ctx, now, a.tenantId, 'assign.set_variant_for', a.id, [input.learnerId]);
        const e = event(ctx, 'noema.assign.AssignmentVariantSet.v1', a.id, a.tenantId, {
          assignmentId: a.id,
          learnerId: input.learnerId,
          tenantId: a.tenantId,
        });
        await tx.outbox.append([e]);
        const x = (await tx.assign.extensions(a.id)).find(y => y.learnerId === input.learnerId) ?? null;
        return ok({ data: { learnerId: input.learnerId, ...learnerView(a, v, x, now, await timeZoneOf(tx, a.tenantId)) }, events: [e.id] });
      });
    },
  );

  bus.handle('assign.grant_extension', async (input: { tenantId: string; assignmentId: string; learnerId: string; dueAt: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await runningAssignment(tx, ctx, now, 'assign.grant_extension', input.tenantId, input.assignmentId);
      if ('error' in run) return err(run.error);
      const a = run.assignment;
      const no = await forLearner(tx, a, input.learnerId);
      if (no) return err(no);
      const v = (await tx.assign.variants(a.id)).find(y => y.learnerId === input.learnerId) ?? null;
      const due = when(input.dueAt);
      const tz = await timeZoneOf(tx, a.tenantId);
      if (due <= effectiveDue(a, v, null, tz)) return err(rule('not_later', 'an extension gives a later due time'));
      const x: Extension = {
        tenantId: a.tenantId,
        classId: a.classId,
        assignmentId: a.id,
        learnerId: input.learnerId,
        dueAt: due,
        grantedBy: person,
        grantedAt: now,
      };
      await tx.assign.grantExtension(x);
      await audited(tx, ctx, now, a.tenantId, 'assign.grant_extension', a.id, [input.learnerId]);
      const e = event(ctx, 'noema.assign.ExtensionGranted.v1', a.id, a.tenantId, {
        assignmentId: a.id,
        learnerId: input.learnerId,
        tenantId: a.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: { learnerId: input.learnerId, ...learnerView(a, v, x, now, tz) }, events: [e.id] });
    });
  });

  bus.handle('assign.preview', async (input: { tenantId: string; assignmentId: string; learnerId?: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const run = await runningAssignment(tx, ctx, now, 'assign.preview', input.tenantId, input.assignmentId);
      if ('error' in run) return err(run.error);
      const a = run.assignment;
      const tz = await timeZoneOf(tx, a.tenantId);
      if (input.learnerId === undefined) return ok({ data: learnerView({ ...a, status: 'published' }, null, null, now, tz) });
      const no = await forLearner(tx, a, input.learnerId);
      if (no) return err(no);
      const [vs, xs] = await Promise.all([tx.assign.variants(a.id), tx.assign.extensions(a.id)]);
      const v = vs.find(y => y.learnerId === input.learnerId) ?? null;
      const x = xs.find(y => y.learnerId === input.learnerId) ?? null;
      return ok({ data: { learnerId: input.learnerId, ...learnerView({ ...a, status: 'published' }, v, x, now, tz) } });
    });
  });

  bus.handle('assign.list_assignees', async (input: { tenantId: string; assignmentId: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const run = await runningAssignment(tx, ctx, now, 'assign.list_assignees', input.tenantId, input.assignmentId);
      if ('error' in run) return err(run.error);
      const a = run.assignment;
      const [learners, vs, xs] = await Promise.all([learnersOf(tx, a.classId), tx.assign.variants(a.id), tx.assign.extensions(a.id)]);
      const tz = await timeZoneOf(tx, a.tenantId);
      const assignees = learners
        .filter(l => addressedTo(a, l))
        .sort()
        .map(l => {
          const v = vs.find(y => y.learnerId === l) ?? null;
          const x = xs.find(y => y.learnerId === l) ?? null;
          const due = effectiveDue(a, v, x, tz);
          return {
            learnerId: l,
            dueAt: iso(due),
            phase: phaseOf(a, due, now),
            variant: v !== null,
            ...(x ? { extendedTo: iso(x.dueAt) } : {}),
          };
        });
      return ok({ data: { assignmentId: a.id, assignees } });
    });
  });

  /** what a person sees of the assignments given: a teacher's view where they run the class, a learner's otherwise */
  const views = async (tx: TenancyTx, person: string, tenantId: string, list: readonly Assignment[], now: number) => {
    const m = await tx.tenancy.myMembership(tenantId);
    const manager = !!m && holds(m, MANAGERS);
    const teaches = new Map<string, boolean>();
    const out: Record<string, unknown>[] = [];
    const tz = await timeZoneOf(tx, tenantId);
    for (const a of list) {
      if (!teaches.has(a.classId)) teaches.set(a.classId, manager || (await tx.classroom.standing(tenantId, a.classId)).teacher);
      if (teaches.get(a.classId)) {
        out.push(teacherView(a));
        continue;
      }
      if (a.status !== 'published' || !addressedTo(a, person)) continue;
      const [vs, xs] = await Promise.all([tx.assign.variants(a.id), tx.assign.extensions(a.id)]);
      out.push(learnerView(a, vs.find(y => y.learnerId === person) ?? null, xs.find(y => y.learnerId === person) ?? null, now, tz));
    }
    return out;
  };

  bus.handle('assign.list_for_class', async (input: { tenantId: string; classId: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const no = await reading(tx, ctx.principal.id, input.tenantId);
      if (no) return err(no);
      const space = await tx.classroom.space(input.classId);
      if (!space || space.tenantId !== input.tenantId) return err(noClass(input.classId));
      const list = await tx.assign.forClass(input.classId);
      return ok({ data: { assignments: await views(tx, ctx.principal.id, input.tenantId, list, now) } });
    });
  });

  bus.handle('assign.get_due_for', async (input: { tenantId: string; learnerId?: string; includeClosed?: boolean }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const no = await reading(tx, person, input.tenantId);
      if (no) return err(no);
      const learner = input.learnerId ?? person;
      const m = await tx.tenancy.myMembership(input.tenantId);
      const manager = !!m && holds(m, MANAGERS);
      // someone else's assignments: a manager, or a teacher (who then sees only the classes they run)
      if (learner !== person && !manager && !(m && holds(m, ['teacher']))) return err(refusal('assign.get_due_for', 'not_allowed'));
      // the learner's published assignments, variants and extensions, each read once (S2-16)
      // bounded (S2-16): work due in the board's window or later; with closed work, the newest DUE_HISTORY of all
      const bound = input.includeClosed ? { limit: DUE_HISTORY } : { since: now - PENDING_WINDOW_DAYS * DAY_MS };
      const [all, terms] = await Promise.all([
        tx.assign.publishedFor(input.tenantId, learner, bound),
        tx.assign.termsOf(input.tenantId, learner),
      ]);
      const due: { at: number; view: Record<string, unknown> }[] = [];
      const tz = await timeZoneOf(tx, input.tenantId);
      const classes = new Map<string, { teacher: boolean; learners: string[] }>();
      for (const a of all) {
        if (a.status !== 'published' || !addressedTo(a, learner)) continue;
        let c = classes.get(a.classId);
        if (!c) {
          const teacher = manager || (await tx.classroom.standing(input.tenantId, a.classId)).teacher;
          c = { teacher, learners: await learnersOf(tx, a.classId) };
          classes.set(a.classId, c);
        }
        // someone else's list: only where the asker runs the class; and only while the learner is in it
        if (learner !== person && !c.teacher) continue;
        if (!c.learners.includes(learner)) continue;
        const v = terms.variants.find(y => y.assignmentId === a.id) ?? null;
        const x = terms.extensions.find(y => y.assignmentId === a.id) ?? null;
        const view = learnerView(a, v, x, now, tz);
        if (view['phase'] === 'closed' && !input.includeClosed) continue;
        due.push({ at: effectiveDue(a, v, x, tz), view });
      }
      due.sort((p, q) => p.at - q.at);
      return ok({ data: { learnerId: learner, assignments: due.map(x => x.view) } });
    });
  });
}
