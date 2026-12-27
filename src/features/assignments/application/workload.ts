/**
 * The homework load across a learner's classes on the operation bus (plan S1-ASG, docs/adr/086): assign.set_load_limits,
 * clear_load_limits, get_load_limits (a school's defaults per unit, usually a year group, and a unit's own, only lower),
 * assign.set_estimate (an assignment's minutes and kind), assign.check_workload (the warning before publishing: each
 * learner's day and week with the new work, against their limits) and the views that feed the screens — a class's
 * learners (assign.get_class_load), one learner across every class (assign.get_learner_load) and a unit's classes as a
 * heat map (assign.get_unit_load). assign.publish (assignments.ts) asks `weighWork` and takes the teacher's explicit
 * acknowledgement of work over a limit, which is recorded here (`recordOverLimit`).
 *
 *  · The load counts each published piece of work on the learner's own due day (a variant's extra days, an extension)
 *    in the tenant's time zone; excused work does not count; a learner's limits are the lowest of every unit their
 *    classes and enrolments are in, and above.
 *  · Who: limits — every member reads them; a manager sets the school's (scope school) anywhere, whoever may
 *    `unit.manage` in a unit sets its own (scope unit), never above a limit higher up (rule limit_raises). The class view
 *    — its teachers, the managers, and whoever may `learner.view` in its unit or above; the learner view — the learner,
 *    a manager, a teacher of one of their classes; the unit view (counts only, no learner named) — a manager or whoever
 *    may `learner.view` in the unit. Another class's work shows as its class, minutes and kind, never its title.
 *  · The tenant's switch `workload` (docs/adr/016): off, these are refused (switched_off) and publishing weighs nothing.
 * Every change is audited with its event (ids only); every refusal is audited.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';
import { DAY_MS, type Assignment, type WorkKind } from '../../../contracts/assignments.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import {
  LOAD_MEASURES,
  NO_LIMITS,
  WORKLOAD_LIMITS,
  type LimitScope,
  type LoadLimits,
  type LoadMeasure,
  type UnitLoadLimits,
  type WorkloadRule,
} from '../../../contracts/workload.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check, unitFacts } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { addDays, daysBetween, isDay } from '../../org/domain/calendar.ts';
import { instantOf } from '../../planning/domain/schedule/time.ts';
import { effectiveDue, mayRunAssignments } from '../domain/assignment.ts';
import {
  conflicts,
  effectiveOf,
  estimateOk,
  limitsProblem,
  loadByLearner,
  lowest,
  overOf,
  raises,
  weekOf,
  type LoadCalendar,
  type Conflict,
  type DayLoad,
} from '../domain/workload.ts';

export interface WorkloadDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
export const workloadRule = (r: WorkloadRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule: r, ...extra } });
const notFound = (entity: string): NoemaError => new NoemaError('state.not_found', `no ${entity}`, { params: { entity } });
const forbidden = (action: string, reason: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });

/** The tenant's calendar: its time zone and the day its week starts on, its saved settings', else its country's default. */
export async function calendarOf(tx: TenancyTx, tenantId: string): Promise<LoadCalendar> {
  const [s, t] = await Promise.all([tx.org.settings(tenantId), tx.tenancy.getTenant(tenantId)]);
  const o = s ?? defaultOrgSettings(tenantId, t?.country ?? 'GR');
  return { timeZone: o.timeZone, weekStart: o.weekStart };
}

/** The tenant's time zone: its saved settings', else its country's default. */
export async function timeZoneOf(tx: TenancyTx, tenantId: string): Promise<string> {
  return (await calendarOf(tx, tenantId)).timeZone;
}

/**
 * Whether the person oversees a unit's learners: a role given in the unit or above it allows learner.view (a head of a
 * year, a unit's admin). A load view is about many learners at once, so no single learner is named (authorize()'s
 * learner.view asks for one); the class views show the same as a teacher's.
 */
async function overseesUnit(tx: TenancyTx, tenantId: string, unitId: string, person: string): Promise<boolean> {
  const u = await unitFacts(tx, tenantId, unitId, person);
  return u !== undefined && u.unitId === unitId && u.grants.some(g => (g.actions as readonly string[]).includes('learner.view'));
}

/** What holds in each of these units: the lowest of every limit on it and above it, with where each measure comes from. */
async function unitLimits(tx: TenancyTx, tenantId: string, unitIds: readonly string[], rows: readonly UnitLoadLimits[]) {
  const out = new Map<string, ReturnType<typeof effectiveOf>>();
  for (const u of new Set(unitIds)) out.set(u, effectiveOf(rows, await tx.school.ancestors(tenantId, u)));
  return out;
}

/** The limits that hold for each learner: the lowest over every unit their classes and enrolments are in, and above. */
export async function learnerLimits(tx: TenancyTx, tenantId: string, learners: readonly string[]): Promise<Map<string, LoadLimits>> {
  const rows = await tx.workload.limits(tenantId);
  const out = new Map<string, LoadLimits>();
  if (!rows.length) {
    for (const l of learners) out.set(l, NO_LIMITS);
    return out;
  }
  const places = new Map<string, readonly string[]>();
  for (const l of learners) places.set(l, (await tx.enrolment.learnerPlaces(tenantId, l)).unitIds);
  const byUnit = await unitLimits(tx, tenantId, [...places.values()].flat(), rows);
  for (const l of learners) out.set(l, lowest((places.get(l) ?? []).map(u => byUnit.get(u)?.limits ?? NO_LIMITS)));
  return out;
}

/** The class's current learners. */
const learnersOf = async (tx: TenancyTx, classId: string): Promise<string[]> =>
  (await tx.classroom.members(classId)).filter(e => e.role === 'learner' && e.until === null).map(e => e.personId);

export interface Weighing {
  readonly timeZone: string;
  /** the learners it goes to, each with their own due time */
  readonly learners: readonly { readonly learnerId: string; readonly dueAt: number; readonly limits: LoadLimits }[];
  readonly conflicts: readonly Conflict[];
}

/**
 * What a piece of work does to the load of each learner it goes to (null: the switch `workload` is off). Run it in the
 * teacher's unit of work: the load is read as they may read it (inst.learner_load).
 */
export async function weighWork(tx: TenancyTx, a: Assignment): Promise<Weighing | null> {
  if (!(await featureOn(tx, a.tenantId, 'workload'))) return null;
  const cal = await calendarOf(tx, a.tenantId);
  const timeZone = cal.timeZone;
  const [all, vs, xs] = await Promise.all([learnersOf(tx, a.classId), tx.assign.variants(a.id), tx.assign.extensions(a.id)]);
  const to = all.filter(l => a.learners === null || a.learners.includes(l));
  const dues = to
    .map(l => {
      const v = vs.find(y => y.learnerId === l) ?? null;
      return { learnerId: l, excused: v?.excused === true, dueAt: effectiveDue(a, v, xs.find(y => y.learnerId === l) ?? null, timeZone) };
    })
    .filter(x => !x.excused)
    .slice(0, WORKLOAD_LIMITS.maxLearners);
  if (!dues.length) return { timeZone, learners: [], conflicts: [] };
  const limits = await learnerLimits(
    tx,
    a.tenantId,
    dues.map(x => x.learnerId),
  );
  const from = Math.min(...dues.map(x => x.dueAt)) - 8 * DAY_MS;
  const until = Math.max(...dues.map(x => x.dueAt)) + 8 * DAY_MS;
  const entries = (
    await tx.workload.loadOf(
      a.tenantId,
      dues.map(x => x.learnerId),
      from,
      until,
    )
  ).filter(e => e.assignmentId !== a.id);
  const learners = dues.map(x => ({ learnerId: x.learnerId, dueAt: x.dueAt, limits: limits.get(x.learnerId) ?? NO_LIMITS }));
  return {
    timeZone,
    learners,
    conflicts: conflicts({ minutes: a.estimatedMinutes, kind: a.workKind }, learners, loadByLearner(entries, cal), cal),
  };
}

/** A weighing's summary: how many learners, which days and measures it goes over (never who). */
export const overSummary = (w: Weighing): { learners: number; days: string[]; measures: LoadMeasure[] } => ({
  learners: new Set(w.conflicts.map(c => c.learnerId)).size,
  days: [...new Set(w.conflicts.map(c => c.day))].sort(),
  measures: LOAD_MEASURES.filter(m => w.conflicts.some(c => c.measure === m)),
});

/** Keep the record of work published over a limit, with its event. The caller audits the publication. */
export async function recordOverLimit(
  tx: TenancyTx,
  a: Assignment,
  w: Weighing,
  by: string,
  at: number,
  event: (type: string, data: unknown) => CloudEvent,
): Promise<{ summary: ReturnType<typeof overSummary>; event: CloudEvent }> {
  const summary = overSummary(w);
  await tx.workload.recordOverride({
    tenantId: a.tenantId,
    classId: a.classId,
    assignmentId: a.id,
    publishedBy: by,
    publishedAt: at,
    learners: summary.learners,
    days: summary.days,
    measures: summary.measures,
  });
  const e = event('noema.assign.AssignmentPublishedOverLimit.v1', {
    assignmentId: a.id,
    classId: a.classId,
    tenantId: a.tenantId,
    learners: summary.learners,
    measures: summary.measures,
  });
  await tx.outbox.append([e]);
  return { summary, event: e };
}

/** What a conflict looks like in an answer. */
export const conflictView = (c: Conflict): Record<string, unknown> => ({ ...c });

const limitsView = (l: LoadLimits): Record<string, number> =>
  Object.fromEntries(LOAD_MEASURES.flatMap(m => (l[m] !== null ? [[m, l[m]]] : [])));

const dayCell = (
  day: string,
  d: DayLoad,
  week: DayLoad,
  limits: LoadLimits,
  title: (assignmentId: string) => string | null,
): Record<string, unknown> => ({
  day,
  minutes: d.minutes,
  tests: d.tests,
  ...(d.unestimated ? { unestimated: d.unestimated } : {}),
  over: overOf(d, week, limits).filter(m => m.endsWith('PerDay')),
  items: d.entries.map(e => {
    const t = title(e.assignmentId);
    return {
      classId: e.classId,
      ...(e.minutes !== null ? { minutes: e.minutes } : {}),
      kind: e.kind,
      // another class's work: its class, minutes and kind only
      ...(t !== null ? { assignmentId: e.assignmentId, title: t } : {}),
    };
  }),
});

export function handleWorkloadOperations(bus: OperationBus, d: WorkloadDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/assign',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, at: number, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, at);

  /** a member of the tenant (else not found), the switch `workload` on (else switched_off); a writer is not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write: boolean) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    if (!tenant || !m || m.status !== 'active' || m.personId !== ctx.principal.id)
      return { error: new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } }) } as const;
    if (!(await featureOn(tx, tenantId, 'workload'))) {
      await denied(tx, ctx, d.now(), tenantId, op, null, 'switched_off');
      return { error: switchedOff(op) } as const;
    }
    if (write && (tenant.status !== 'active' || !tenant.enabled)) {
      await denied(tx, ctx, d.now(), tenantId, op, null, 'tenant_suspended');
      return { error: forbidden(op, 'tenant_suspended') } as const;
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, d.now(), tenantId, op, null, 'erasing');
      return {
        error: new NoemaError('input.constraint', 'your data in this tenant is being erased', { params: { rule: 'erasing' } }),
      } as const;
    }
    return { tenant, m, manager: holds(m, MANAGERS) } as const;
  };

  /** who may set a unit's limits of a scope: the school's a manager; a unit's own also whoever may manage the unit */
  const settingLimits = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    input: { tenantId: string; unitId: string; scope: LimitScope },
  ) => {
    const g = await gate(tx, ctx, op, input.tenantId, true);
    if ('error' in g) return { error: g.error } as const;
    const unit = await tx.school.unit(input.tenantId, input.unitId);
    if (!unit) return { error: notFound('unit') } as const;
    if (g.manager) return { unit } as const;
    if (input.scope === 'school') {
      await denied(tx, ctx, d.now(), input.tenantId, op, input.unitId, 'not_allowed');
      return { error: forbidden(op, 'not_allowed') } as const;
    }
    const may = await check(
      tx,
      ctx.principal.id,
      'unit.manage',
      { tenantId: input.tenantId, unitId: input.unitId },
      { now: d.now() },
      'unit',
      ctx.correlationId,
    );
    if (!may.ok) return { error: may.error } as const;
    return { unit } as const;
  };

  const limitsAnswer = async (tx: TenancyTx, tenantId: string, unitId: string) => {
    const rows = await tx.workload.limits(tenantId);
    const chain = await tx.school.ancestors(tenantId, unitId);
    const eff = effectiveOf(rows, chain);
    const depth = new Map(chain.map(c => [c.unitId, c.depth]));
    return {
      tenantId,
      unitId,
      own: rows
        .filter(r => r.unitId === unitId)
        .map(r => ({ scope: r.scope, limits: limitsView(r.limits), setBy: r.setBy, setAt: iso(r.setAt) })),
      above: rows
        .filter(r => r.unitId !== unitId && depth.has(r.unitId))
        .sort((a, b) => (depth.get(a.unitId) ?? 0) - (depth.get(b.unitId) ?? 0))
        .map(r => ({ unitId: r.unitId, scope: r.scope, limits: limitsView(r.limits) })),
      effective: limitsView(eff.limits),
      from: Object.fromEntries(Object.entries(eff.from)),
    };
  };

  bus.handle('assign.get_load_limits', async (input: { tenantId: string; unitId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'assign.get_load_limits', input.tenantId, false);
      if ('error' in g) return err(g.error);
      if (!(await tx.school.unit(input.tenantId, input.unitId))) return err(notFound('unit'));
      return ok({ data: await limitsAnswer(tx, input.tenantId, input.unitId) });
    }),
  );

  bus.handle(
    'assign.set_load_limits',
    async (
      input: {
        tenantId: string;
        unitId: string;
        scope: LimitScope;
        minutesPerDay?: number | null;
        minutesPerWeek?: number | null;
        testsPerDay?: number | null;
        testsPerWeek?: number | null;
      },
      ctx,
    ) => {
      const op = 'assign.set_load_limits';
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const s = await settingLimits(tx, ctx, op, input);
        if ('error' in s) return err(s.error);
        const limits: LoadLimits = {
          minutesPerDay: input.minutesPerDay ?? null,
          minutesPerWeek: input.minutesPerWeek ?? null,
          testsPerDay: input.testsPerDay ?? null,
          testsPerWeek: input.testsPerWeek ?? null,
        };
        const problem = limitsProblem(limits);
        if (problem) return err(workloadRule(problem, 'give at least one limit, each a whole number in its range'));
        const rows = await tx.workload.limits(input.tenantId);
        const above = new Set((await tx.school.ancestors(input.tenantId, input.unitId)).filter(c => c.depth >= 1).map(c => c.unitId));
        const school = rows.find(r => r.unitId === input.unitId && r.scope === 'school')?.limits ?? null;
        const raised = raises(
          limits,
          input.scope,
          rows.filter(r => above.has(r.unitId)).map(r => r.limits),
          school,
        );
        if (raised.length) {
          await denied(tx, ctx, now, input.tenantId, op, input.unitId, 'limit_raises');
          return err(workloadRule('limit_raises', 'a unit only lowers the limits above it', { measures: raised.join(',') }));
        }
        await tx.workload.saveLimits({
          tenantId: input.tenantId,
          unitId: input.unitId,
          scope: input.scope,
          limits,
          setBy: ctx.principal.id,
          setAt: now,
        });
        await audited(tx, ctx, now, input.tenantId, op, input.unitId, [input.scope]);
        const e = event(ctx, 'noema.assign.LoadLimitsSet.v1', input.unitId, input.tenantId, {
          tenantId: input.tenantId,
          unitId: input.unitId,
          scope: input.scope,
        });
        await tx.outbox.append([e]);
        return ok({ data: await limitsAnswer(tx, input.tenantId, input.unitId), events: [e.id] });
      });
    },
  );

  bus.handle('assign.clear_load_limits', async (input: { tenantId: string; unitId: string; scope: LimitScope }, ctx) => {
    const op = 'assign.clear_load_limits';
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const s = await settingLimits(tx, ctx, op, input);
      if ('error' in s) return err(s.error);
      if (!(await tx.workload.clearLimits(input.tenantId, input.unitId, input.scope))) return err(notFound('limits'));
      await audited(tx, ctx, now, input.tenantId, op, input.unitId, [input.scope]);
      const e = event(ctx, 'noema.assign.LoadLimitsCleared.v1', input.unitId, input.tenantId, {
        tenantId: input.tenantId,
        unitId: input.unitId,
        scope: input.scope,
      });
      await tx.outbox.append([e]);
      return ok({ data: await limitsAnswer(tx, input.tenantId, input.unitId), events: [e.id] });
    });
  });

  /** an assignment the person runs (a teacher of its class or a manager) */
  const running = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, assignmentId: string, write: boolean) => {
    const g = await gate(tx, ctx, op, tenantId, write);
    if ('error' in g) return { error: g.error } as const;
    const a = await tx.assign.get(assignmentId);
    if (!a || a.tenantId !== tenantId) return { error: notFound('assignment') } as const;
    const no = mayRunAssignments(ctx.principal.id, g.tenant, g.m, await tx.classroom.standing(tenantId, a.classId));
    if (no) {
      await denied(tx, ctx, d.now(), tenantId, op, a.id, no);
      return { error: forbidden(op, no) } as const;
    }
    return { assignment: a } as const;
  };

  bus.handle(
    'assign.set_estimate',
    async (input: { tenantId: string; assignmentId: string; estimatedMinutes: number | null; workKind?: WorkKind }, ctx) => {
      const op = 'assign.set_estimate';
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const r = await running(tx, ctx, op, input.tenantId, input.assignmentId, true);
        if ('error' in r) return err(r.error);
        const a = r.assignment;
        if (!estimateOk(input.estimatedMinutes)) return err(workloadRule('limit_range', 'an estimate is 1 to 600 minutes'));
        const kind = input.workKind ?? a.workKind;
        await tx.assign.setEstimate(a.id, input.estimatedMinutes, kind);
        await audited(tx, ctx, now, a.tenantId, op, a.id, [kind]);
        const e = event(ctx, 'noema.assign.AssignmentEstimateSet.v1', a.id, a.tenantId, {
          assignmentId: a.id,
          classId: a.classId,
          tenantId: a.tenantId,
        });
        await tx.outbox.append([e]);
        return ok({
          data: {
            assignmentId: a.id,
            ...(input.estimatedMinutes !== null ? { estimatedMinutes: input.estimatedMinutes } : {}),
            workKind: kind,
          },
          events: [e.id],
        });
      });
    },
  );

  bus.handle('assign.check_workload', async (input: { tenantId: string; assignmentId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const r = await running(tx, ctx, 'assign.check_workload', input.tenantId, input.assignmentId, false);
      if ('error' in r) return err(r.error);
      const a = r.assignment;
      const w = await weighWork(tx, a);
      if (!w) return err(switchedOff('assign.check_workload'));
      const s = overSummary(w);
      return ok({
        data: {
          assignmentId: a.id,
          timeZone: w.timeZone,
          ...(a.estimatedMinutes !== null ? { estimatedMinutes: a.estimatedMinutes } : { unestimated: true }),
          workKind: a.workKind,
          weighed: w.learners.length,
          overLimit: w.conflicts.length > 0,
          learnersOver: s.learners,
          days: s.days,
          measures: s.measures,
          conflicts: w.conflicts.slice(0, WORKLOAD_LIMITS.maxConflicts).map(conflictView),
          conflictCount: w.conflicts.length,
          // publishing it takes assign.publish with acknowledgeOverLimit: true
          ...(w.conflicts.length ? { needsAcknowledgement: true } : {}),
        },
      });
    }),
  );

  /** a span of days in the tenant's zone: [from, from + days) as instants */
  const span = (from: string, days: number, tz: string) => ({
    from: instantOf(from, '00:00', tz),
    to: instantOf(addDays(from, days), '00:00', tz),
  });
  const spanProblem = (from: string, days: number): boolean =>
    !isDay(from) || !Number.isInteger(days) || days < 1 || days > WORKLOAD_LIMITS.maxDays;

  /**
   * The rows of a view: each learner's days with work in the span, their weeks and their limits. Titles show only for
   * the work the person may read (tx.assign.get).
   */
  const learnerRows = async (
    tx: TenancyTx,
    tenantId: string,
    learners: readonly string[],
    from: string,
    days: number,
    cal: LoadCalendar,
  ) => {
    const tz = cal.timeZone;
    const s = span(from, days, tz);
    // the weeks the span touches, whole, so a week's total is right at the span's edges
    const wFrom = instantOf(weekOf(from, cal.weekStart), '00:00', tz);
    const wTo = instantOf(addDays(weekOf(addDays(from, days - 1), cal.weekStart), 7), '00:00', tz);
    const [entries, limits] = await Promise.all([
      tx.workload.loadOf(tenantId, learners, Math.min(s.from, wFrom), Math.max(s.to, wTo)),
      learnerLimits(tx, tenantId, learners),
    ]);
    const titles = new Map<string, string | null>();
    for (const id of new Set(entries.map(e => e.assignmentId))) titles.set(id, (await tx.assign.get(id))?.title ?? null);
    const load = loadByLearner(entries, cal);
    const inSpan = (day: string): boolean => daysBetween(from, day) >= 0 && daysBetween(from, day) < days;
    const empty: DayLoad = { minutes: 0, tests: 0, unestimated: 0, entries: [] };
    return learners.map(l => {
      const ll = load.get(l);
      const lim = limits.get(l) ?? NO_LIMITS;
      const dayCells = [...(ll?.days.entries() ?? [])]
        .filter(([day]) => inSpan(day))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, dl]) => dayCell(day, dl, ll?.weeks.get(weekOf(day, cal.weekStart)) ?? empty, lim, id => titles.get(id) ?? null));
      const weeks = [...(ll?.weeks.entries() ?? [])]
        .filter(([w]) => daysBetween(w, from) < 7 && daysBetween(from, w) < days)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([week, wl]) => ({
          week,
          minutes: wl.minutes,
          tests: wl.tests,
          over: overOf(empty, wl, lim).filter(m => m.endsWith('PerWeek')),
        }));
      return { learnerId: l, limits: limitsView(lim), days: dayCells, weeks };
    });
  };

  bus.handle('assign.get_class_load', async (input: { tenantId: string; classId: string; from: string; days: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assign.get_class_load';
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if ('error' in g) return err(g.error);
      const space = await tx.classroom.space(input.classId);
      if (!space || space.tenantId !== input.tenantId) return err(notFound('class'));
      if (spanProblem(input.from, input.days))
        return err(workloadRule('span', `a view spans 1 to ${String(WORKLOAD_LIMITS.maxDays)} days`));
      if (!g.manager && !(await tx.classroom.standing(input.tenantId, input.classId)).teacher) {
        const unit = await tx.school.unitOfClass(input.tenantId, input.classId);
        if (!unit) {
          await denied(tx, ctx, d.now(), input.tenantId, op, input.classId, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
        if (!(await overseesUnit(tx, input.tenantId, unit.id, ctx.principal.id))) {
          await denied(tx, ctx, d.now(), input.tenantId, op, input.classId, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
      }
      const cal = await calendarOf(tx, input.tenantId);
      const tz = cal.timeZone;
      const learners = (await learnersOf(tx, input.classId)).sort().slice(0, WORKLOAD_LIMITS.maxLearners);
      const rows = await learnerRows(tx, input.tenantId, learners, input.from, input.days, cal);
      return ok({
        data: {
          classId: input.classId,
          from: input.from,
          dayCount: input.days,
          timeZone: tz,
          learners: rows,
        },
      });
    }),
  );

  bus.handle('assign.get_learner_load', async (input: { tenantId: string; learnerId?: string; from: string; days: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assign.get_learner_load';
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if ('error' in g) return err(g.error);
      if (spanProblem(input.from, input.days))
        return err(workloadRule('span', `a view spans 1 to ${String(WORKLOAD_LIMITS.maxDays)} days`));
      const learner = input.learnerId ?? ctx.principal.id;
      if (learner !== ctx.principal.id && !g.manager) {
        const places = await tx.enrolment.learnerPlaces(input.tenantId, learner);
        let teaches = false;
        for (const c of places.classIds) if ((await tx.classroom.standing(input.tenantId, c)).teacher) teaches = true;
        if (!teaches) {
          await denied(tx, ctx, d.now(), input.tenantId, op, learner, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
      }
      const cal = await calendarOf(tx, input.tenantId);
      const tz = cal.timeZone;
      const [row] = await learnerRows(tx, input.tenantId, [learner], input.from, input.days, cal);
      const r = row ?? { learnerId: learner, limits: {}, days: [], weeks: [] };
      return ok({ data: { from: input.from, dayCount: input.days, timeZone: tz, ...r } });
    }),
  );

  bus.handle('assign.get_unit_load', async (input: { tenantId: string; unitId: string; from: string; days: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assign.get_unit_load';
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if ('error' in g) return err(g.error);
      if (!(await tx.school.unit(input.tenantId, input.unitId))) return err(notFound('unit'));
      if (spanProblem(input.from, input.days))
        return err(workloadRule('span', `a view spans 1 to ${String(WORKLOAD_LIMITS.maxDays)} days`));
      if (!g.manager) {
        if (!(await overseesUnit(tx, input.tenantId, input.unitId, ctx.principal.id))) {
          await denied(tx, ctx, d.now(), input.tenantId, op, input.unitId, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
      }
      const cal = await calendarOf(tx, input.tenantId);
      const tz = cal.timeZone;
      const below = new Set((await tx.school.descendants(input.tenantId, input.unitId)).map(s => s.unitId));
      const classUnits = (await tx.school.units(input.tenantId, { archived: false })).filter(
        u => below.has(u.id) && u.kind === 'class' && u.classId !== null,
      );
      const members = new Map<string, string[]>();
      for (const u of classUnits) if (u.classId) members.set(u.classId, (await learnersOf(tx, u.classId)).sort());
      const everyone = [...new Set([...members.values()].flat())];
      if (everyone.length > WORKLOAD_LIMITS.maxLearners)
        return err(workloadRule('too_many_learners', 'choose a smaller unit', { max: WORKLOAD_LIMITS.maxLearners }));
      const rows = new Map((await learnerRows(tx, input.tenantId, everyone, input.from, input.days, cal)).map(r => [r.learnerId, r]));
      const median = (xs: number[]): number => {
        const s = [...xs].sort((p, q) => p - q);
        const k = Math.floor(s.length / 2);
        return s.length === 0 ? 0 : s.length % 2 ? (s[k] ?? 0) : ((s[k - 1] ?? 0) + (s[k] ?? 0)) / 2;
      };
      const { from: f0, to: t0 } = span(input.from, input.days, tz);
      const overrides = await tx.workload.overrides(input.tenantId, f0 - 60 * DAY_MS, t0);
      const classes = classUnits.map(u => {
        const ls = members.get(u.classId ?? '') ?? [];
        const days: Record<string, unknown>[] = [];
        for (let k = 0; k < input.days; k++) {
          const day = addDays(input.from, k);
          const cells = ls.map(
            l => (rows.get(l)?.days.find(c => c['day'] === day) ?? null) as { minutes: number; tests: number; over: string[] } | null,
          );
          const minutes = cells.map(c => c?.minutes ?? 0);
          if (!cells.some(c => c)) continue;
          days.push({
            day,
            learnersOver: cells.filter(c => (c?.over.length ?? 0) > 0).length,
            maxMinutes: Math.max(0, ...minutes),
            medianMinutes: median(minutes),
            maxTests: Math.max(0, ...cells.map(c => c?.tests ?? 0)),
          });
        }
        return { classId: u.classId, unitId: u.id, name: u.name, learners: ls.length, days };
      });
      return ok({
        data: {
          unitId: input.unitId,
          from: input.from,
          dayCount: input.days,
          timeZone: tz,
          classes,
          overrides: overrides
            .filter(
              o =>
                classUnits.some(u => u.classId === o.classId) &&
                o.days.some(x => daysBetween(input.from, x) >= 0 && daysBetween(input.from, x) < input.days),
            )
            .map(o => ({
              assignmentId: o.assignmentId,
              classId: o.classId,
              publishedAt: iso(o.publishedAt),
              learners: o.learners,
              days: o.days,
              measures: o.measures,
            })),
        },
      });
    }),
  );
}
