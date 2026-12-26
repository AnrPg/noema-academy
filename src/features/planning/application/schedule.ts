/**
 * A class's schedule on the operation bus (plan D1-SYL, docs/adr/080): the syllabus (plan.attach_roadmap, get_syllabus,
 * schedule_steps), the publication schedule (plan.schedule_release, get_release_schedule) and the timetable with its
 * meetings (class.set_timetable, get_timetable, export_ics). Every call runs as the signed-in person in one unit of
 * work, so row-level security applies and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: a class's members and the tenant's managers read its syllabus, releases and timetable; its teachers and the
 *    managers change them. Anyone of the tenant reads a room's lessons, a teacher's are read by themselves and the
 *    tenant's staff, a person's own week by that person. A tenant the caller does not belong to, or a class they may not
 *    see, answers as not found; a refusal is audited.
 *  · The tenant's switch `schedule` (docs/adr/016): off, every one of these is refused with the reason switched_off; the
 *    data stays. Nobody writes in their own name while their data in the tenant is being erased (rule erasing).
 *  · Time: days are LocalDays of the tenant's time zone (its settings'), and every instant — a release, a lesson — is
 *    worked out from a day and a wall-clock time in that zone, DST-safe (../domain/schedule/time.ts). A release is open
 *    exactly from its instant on: it is decided when it is read, so no job has to run on time.
 *  · The class's calendar is S1-HIER's (calendarDay / effectiveCalendar of the class's unit, else the school's): lessons
 *    are given only on its school days, so holidays and days outside a term are skipped; a lesson with a room holds a
 *    reservation of it (S1-HIER's rooms), so no room is double-booked; a teacher and a class are never in two lessons at
 *    once.
 *  · For the ICS feed (L4-ICS): `meetingsOfPerson` gives a person's lessons in a span, as that person may read them.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';
import { holds, MANAGERS, type Membership } from '../../../contracts/tenancy.ts';
import type { ClassSpace } from '../../../contracts/classroom.ts';
import {
  SCHEDULE_LIMITS as L,
  type ContentRelease,
  type Meeting,
  type ScheduleRule,
  type Syllabus,
  type Timetable,
  type TimetableSlot,
} from '../../../contracts/schedule.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { effectiveCalendar } from '../../org/application/school.ts';
import { dayStatus } from '../../org/domain/calendar.ts';
import {
  dateSteps,
  isOpen,
  opensAtOf,
  overlaps,
  plannedMeetings,
  releaseInstant,
  spreadSteps,
  syllabusSteps,
  timetableProblem,
  type StepInput,
} from '../domain/schedule/schedule.ts';
import { icsCalendar } from '../../integrations/domain/calendar/ics.ts';
import { addDays, clockOf, dayAt, daysBetween, instantOf, isDay, wallOf, weekdayOf } from '../domain/schedule/time.ts';

export interface ScheduleDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const scheduleRule = (r: ScheduleRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const STAFF_ROLES = ['owner', 'admin', 'teacher', 'staff'] as const;

/** The tenant's time zone: its saved settings', else its country's default. */
export async function tenantTimeZone(tx: TenancyTx, tenantId: string): Promise<string> {
  const [s, t] = await Promise.all([tx.org.settings(tenantId), tx.tenancy.getTenant(tenantId)]);
  return (s ?? defaultOrgSettings(tenantId, t?.country ?? 'GR')).timeZone;
}

/** The instants a span of days covers in a zone: from the first day's midnight to the midnight after the last. */
const spanOfDays = (from: string, to: string, timeZone: string): { from: number; to: number } => ({
  from: instantOf(from, '00:00', timeZone),
  to: instantOf(addDays(to, 1), '00:00', timeZone),
});

/**
 * A person's lessons in [from, to) as they may read them (the ICS feed's source, L4-ICS): the lessons of every class
 * they learn or teach in, and those they teach. Run it in a unit of work as that person.
 */
export async function meetingsOfPerson(tx: TenancyTx, tenantId: string, personId: string, from: number, to: number): Promise<Meeting[]> {
  const standing = await tx.classroom.standings(tenantId);
  const classIds = [...standing.entries()].filter(([, s]) => s.member || s.teacher).map(([id]) => id);
  const [mine, taught] = await Promise.all([
    classIds.length ? tx.schedule.meetings(tenantId, { classIds }, from, to) : Promise.resolve([]),
    tx.schedule.meetings(tenantId, { teacherId: personId }, from, to),
  ]);
  const all = new Map([...mine, ...taught].map(m => [m.id, m]));
  return [...all.values()].sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id));
}

/**
 * The Roadmaps of a class held back from the person at `now`: those whose whole-Roadmap release has not opened yet.
 * None for the class's teachers and the tenant's managers, who prepare them. Whatever the switch `schedule` says: content
 * held back stays held back while the feature is off (docs/adr/080). Run it in a unit of work as that person.
 */
export async function heldBackRoadmaps(tx: TenancyTx, tenantId: string, classId: string, now: number): Promise<ReadonlySet<string>> {
  const [standing, membership] = await Promise.all([tx.classroom.standing(tenantId, classId), tx.tenancy.myMembership(tenantId)]);
  if (standing.teacher || holds(membership, MANAGERS)) return new Set();
  const releases = await tx.schedule.releases(tenantId, classId);
  return new Set(releases.filter(r => r.stepId === null && !isOpen(r.opensAt, now)).map(r => r.roadmapId));
}

/** Where the class's calendar is read: its own unit, else the class space's unit, else the school's root (null: none). */
async function calendarUnitOf(tx: TenancyTx, space: ClassSpace): Promise<string | null> {
  const own = await tx.school.unitOfClass(space.tenantId, space.id);
  if (own) return own.id;
  if (space.unitId !== null && (await tx.school.unit(space.tenantId, space.unitId))) return space.unitId;
  return (await tx.school.units(space.tenantId, { archived: false })).find(u => u.parentId === null)?.id ?? null;
}

/** Whether a day is a school day of the class (its unit's calendar and those above it; none: Monday to Friday). */
async function schoolDaysOf(
  tx: TenancyTx,
  space: ClassSpace,
): Promise<{ schoolDays: readonly number[]; isSchoolDay: (day: string) => boolean }> {
  const unit = await calendarUnitOf(tx, space);
  const cal = unit ? await effectiveCalendar(tx, space.tenantId, unit) : { periods: [], schoolDays: [1, 2, 3, 4, 5] };
  return { schoolDays: cal.schoolDays, isSchoolDay: day => dayStatus(day, cal.periods, cal.schoolDays).schoolDay };
}

export function handleScheduleOperations(bus: OperationBus, d: ScheduleDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: type.startsWith('noema.class.') ? '/noema/class' : '/noema/plan',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, e: CloudEvent): Promise<string[]> => {
    await tx.outbox.append([e]);
    return [e.id];
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    r: ScheduleRule,
    extra = {},
  ) => {
    await denied(tx, ctx, tenantId, op, target, r);
    return err(scheduleRule(r, extra));
  };

  interface Gate {
    readonly membership: Membership | null;
    readonly timeZone: string;
  }
  /** a member of the tenant (else not found), the switch on (else switched_off); a writer is not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<Gate>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'schedule'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(scheduleRule('erasing'));
    }
    return ok({ membership: member.value.membership, timeZone: await tenantTimeZone(tx, tenantId) });
  };
  /** the class, when the person sees it (a member or a manager) */
  const seeClass = async (tx: TenancyTx, tenantId: string, classId: string): Promise<ClassSpace | null> => {
    const s = await tx.classroom.space(classId);
    return s && s.tenantId === tenantId ? s : null;
  };
  /** the class, when the person teaches it or manages the tenant; otherwise refused (audited) */
  const runClass = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, classId: string, g: Gate) => {
    const space = await seeClass(tx, tenantId, classId);
    if (!space) {
      await denied(tx, ctx, tenantId, op, classId, 'not_found');
      return err(notFound('class', classId));
    }
    if (!holds(g.membership, MANAGERS) && !(await tx.classroom.standing(tenantId, classId)).teacher) {
      await denied(tx, ctx, tenantId, op, classId, 'not_teacher');
      return err(new NoemaError('auth.forbidden', `${op} refused (not_teacher)`, { params: { action: op, reason: 'not_teacher' } }));
    }
    return ok(space);
  };

  // ── the syllabus ──────────────────────────────────────────────────────────────────────────────────────────────────
  const syllabusView = (s: Syllabus, title: string, releases: readonly ContentRelease[], now: number, extra = {}) => {
    const whole = opensAtOf(releases, s.roadmapId, null);
    return {
      classId: s.classId,
      roadmapId: s.roadmapId,
      title,
      revision: s.revision,
      ...(whole !== null ? { opensAt: iso(whole) } : {}),
      open: isOpen(whole, now),
      steps: s.steps.map((x, k) => {
        const at = opensAtOf(releases, s.roadmapId, x.stepId);
        return {
          stepId: x.stepId,
          title: x.title,
          position: k + 1,
          ...(x.on !== null ? { on: x.on } : {}),
          ...(at !== null ? { opensAt: iso(at) } : {}),
          open: isOpen(at, now),
        };
      }),
      ...extra,
    };
  };
  const titleOf = async (tx: TenancyTx, classId: string, roadmapId: string): Promise<string | null> =>
    (await tx.classroom.roadmaps(classId)).find(r => r.roadmapId === roadmapId)?.title ?? null;

  bus.handle(
    'plan.attach_roadmap',
    async (input: { tenantId: string; classId: string; roadmapId: string; revision: number; steps: StepInput[] }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'plan.attach_roadmap';
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const run = await runClass(tx, ctx, op, input.tenantId, input.classId, g.value);
        if (!run.ok) return run;
        const title = await titleOf(tx, input.classId, input.roadmapId);
        if (title === null) return refuse(tx, ctx, input.tenantId, op, input.classId, 'not_attached', { roadmapId: input.roadmapId });
        const was = await tx.schedule.syllabus(input.tenantId, input.classId, input.roadmapId);
        const revision = was?.revision ?? 0;
        if (revision !== input.revision) return err(stale(revision));
        const steps = syllabusSteps(input.steps, was?.steps);
        if (!steps) return refuse(tx, ctx, input.tenantId, op, input.classId, 'steps');
        const s: Syllabus = {
          tenantId: input.tenantId,
          classId: input.classId,
          roadmapId: input.roadmapId,
          steps,
          updatedBy: person,
          updatedAt: now,
          revision: revision + 1,
        };
        if (!(await tx.schedule.saveSyllabus(s, revision))) return err(stale(revision));
        // a step the Roadmap no longer has is no longer held back
        const kept = new Set(steps.map(x => x.stepId));
        for (const r of await tx.schedule.releases(input.tenantId, input.classId))
          if (r.roadmapId === s.roadmapId && r.stepId !== null && !kept.has(r.stepId))
            await tx.schedule.dropRelease(r.tenantId, r.classId, r.roadmapId, r.stepId);
        await audited(tx, ctx, now, s.tenantId, op, s.classId, [s.roadmapId]);
        const events = await emit(
          tx,
          event(ctx, 'noema.plan.PlanRoadmapAttached.v1', s.classId, s.tenantId, {
            tenantId: s.tenantId,
            classId: s.classId,
            roadmapId: s.roadmapId,
            revision: s.revision,
            steps: steps.length,
          }),
        );
        const releases = await tx.schedule.releases(s.tenantId, s.classId);
        return ok({ data: syllabusView(s, title, releases, now), events });
      });
    },
  );

  bus.handle('plan.get_syllabus', async (input: { tenantId: string; classId: string; roadmapId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'plan.get_syllabus', input.tenantId);
      if (!g.ok) return g;
      const space = await seeClass(tx, input.tenantId, input.classId);
      if (!space) return err(notFound('class', input.classId));
      const now = d.now();
      const [syllabi, roadmaps, releases] = await Promise.all([
        tx.schedule.syllabi(input.tenantId, space.id),
        tx.classroom.roadmaps(space.id),
        tx.schedule.releases(input.tenantId, space.id),
      ]);
      const titles = new Map(roadmaps.map(r => [r.roadmapId, r.title]));
      return ok({
        data: {
          classId: space.id,
          timeZone: g.value.timeZone,
          today: dayAt(now, g.value.timeZone),
          syllabi: syllabi
            .filter(s => input.roadmapId === undefined || s.roadmapId === input.roadmapId)
            .map(s => syllabusView(s, titles.get(s.roadmapId) ?? s.roadmapId, releases, now)),
        },
      });
    }),
  );

  bus.handle(
    'plan.schedule_steps',
    async (
      input: {
        tenantId: string;
        classId: string;
        roadmapId: string;
        revision: number;
        steps?: { stepId: string; on: string | null }[];
        spread?: { from: string; perLesson?: number; startAt?: string };
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'plan.schedule_steps';
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const run = await runClass(tx, ctx, op, input.tenantId, input.classId, g.value);
        if (!run.ok) return run;
        const was = await tx.schedule.syllabus(input.tenantId, input.classId, input.roadmapId);
        if (!was) return refuse(tx, ctx, input.tenantId, op, input.classId, 'not_attached', { roadmapId: input.roadmapId });
        if (was.revision !== input.revision) return err(stale(was.revision));
        if ((input.steps === undefined) === (input.spread === undefined))
          return refuse(tx, ctx, input.tenantId, op, input.classId, 'steps');
        let steps = was.steps;
        let counts: { dated: number; left: number } | undefined;
        if (input.steps) {
          const r = dateSteps(was.steps, input.steps);
          if ('rule' in r) return refuse(tx, ctx, input.tenantId, op, input.classId, r.rule, r.stepId ? { stepId: r.stepId } : {});
          steps = r.steps;
        } else if (input.spread) {
          const from = input.spread.from;
          if (!isDay(from)) return refuse(tx, ctx, input.tenantId, op, input.classId, 'release_time');
          const tz = g.value.timeZone;
          const span = spanOfDays(from, addDays(from, L.maxSpreadDays - 1), tz);
          // the class's lessons from that day on; with no timetable, its school days
          let days = [
            ...new Set((await tx.schedule.meetings(input.tenantId, { classIds: [input.classId] }, span.from, span.to)).map(m => m.day)),
          ]
            .filter(x => x >= from)
            .sort();
          if (!days.length) {
            const cal = await schoolDaysOf(tx, run.value);
            for (let k = 0, day = from; k < L.maxSpreadDays; k++, day = addDays(day, 1)) if (cal.isSchoolDay(day)) days.push(day);
          }
          days = days.slice(0, L.maxSteps);
          const r = spreadSteps(was.steps, days, input.spread.perLesson ?? 1, input.spread.startAt);
          if ('rule' in r) return refuse(tx, ctx, input.tenantId, op, input.classId, r.rule, r.stepId ? { stepId: r.stepId } : {});
          steps = r.steps;
          counts = { dated: r.dated, left: r.left };
        }
        const s: Syllabus = { ...was, steps, updatedBy: person, updatedAt: now, revision: was.revision + 1 };
        if (!(await tx.schedule.saveSyllabus(s, was.revision))) return err(stale(was.revision));
        await audited(tx, ctx, now, s.tenantId, op, s.classId, [s.roadmapId]);
        const events = await emit(
          tx,
          event(ctx, 'noema.plan.StepsScheduled.v1', s.classId, s.tenantId, {
            tenantId: s.tenantId,
            classId: s.classId,
            roadmapId: s.roadmapId,
            revision: s.revision,
            dated: steps.filter(x => x.on !== null).length,
          }),
        );
        const [title, releases] = await Promise.all([titleOf(tx, s.classId, s.roadmapId), tx.schedule.releases(s.tenantId, s.classId)]);
        return ok({ data: syllabusView(s, title ?? s.roadmapId, releases, now, counts ?? {}), events });
      });
    },
  );

  // ── the publication schedule ──────────────────────────────────────────────────────────────────────────────────────
  const releaseView = (r: ContentRelease, now: number) => ({
    classId: r.classId,
    roadmapId: r.roadmapId,
    ...(r.stepId !== null ? { stepId: r.stepId } : {}),
    on: r.on,
    at: r.at,
    timeZone: r.timeZone,
    opensAt: iso(r.opensAt),
    open: isOpen(r.opensAt, now),
  });

  bus.handle(
    'plan.schedule_release',
    async (
      input: { tenantId: string; classId: string; roadmapId: string; stepId?: string; on?: string; at?: string; clear?: boolean },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'plan.schedule_release';
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const run = await runClass(tx, ctx, op, input.tenantId, input.classId, g.value);
        if (!run.ok) return run;
        const s = await tx.schedule.syllabus(input.tenantId, input.classId, input.roadmapId);
        if (!s) return refuse(tx, ctx, input.tenantId, op, input.classId, 'not_attached', { roadmapId: input.roadmapId });
        const stepId = input.stepId ?? null;
        if (stepId !== null && !s.steps.some(x => x.stepId === stepId))
          return refuse(tx, ctx, input.tenantId, op, input.classId, 'step_unknown', { stepId });
        const target = { classId: s.classId, roadmapId: s.roadmapId, ...(stepId !== null ? { stepId } : {}) };
        if (input.clear === true) {
          if (input.on !== undefined || input.at !== undefined) return refuse(tx, ctx, input.tenantId, op, input.classId, 'release_time');
          if (!(await tx.schedule.dropRelease(s.tenantId, s.classId, s.roadmapId, stepId)))
            return ok({ data: { ...target, cleared: true }, noop: true });
          await audited(tx, ctx, now, s.tenantId, op, s.classId, [s.roadmapId, ...(stepId !== null ? [stepId] : []), 'cleared']);
          const events = await emit(
            tx,
            event(ctx, 'noema.plan.ContentReleaseScheduled.v1', s.classId, s.tenantId, { tenantId: s.tenantId, ...target, cleared: true }),
          );
          return ok({ data: { ...target, open: true, cleared: true }, events });
        }
        const tz = g.value.timeZone;
        const opensAt = input.on !== undefined && input.at !== undefined ? releaseInstant(input.on, input.at, tz) : null;
        if (opensAt === null || input.on === undefined || input.at === undefined)
          return refuse(tx, ctx, input.tenantId, op, input.classId, 'release_time');
        const r: ContentRelease = {
          tenantId: s.tenantId,
          classId: s.classId,
          roadmapId: s.roadmapId,
          stepId,
          on: input.on,
          at: input.at,
          timeZone: tz,
          opensAt,
          scheduledBy: person,
          scheduledAt: now,
        };
        await tx.schedule.saveRelease(r);
        await audited(tx, ctx, now, s.tenantId, op, s.classId, [s.roadmapId, ...(stepId !== null ? [stepId] : [])]);
        const events = await emit(
          tx,
          event(ctx, 'noema.plan.ContentReleaseScheduled.v1', s.classId, s.tenantId, {
            tenantId: s.tenantId,
            ...target,
            opensAt: iso(opensAt),
          }),
        );
        return ok({ data: releaseView(r, now), events });
      });
    },
  );

  bus.handle('plan.get_release_schedule', async (input: { tenantId: string; classId: string; from?: string; to?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'plan.get_release_schedule', input.tenantId);
      if (!g.ok) return g;
      if (
        (input.from !== undefined && !isDay(input.from)) ||
        (input.to !== undefined && !isDay(input.to)) ||
        (input.from && input.to && input.to < input.from)
      )
        return err(scheduleRule('range'));
      const space = await seeClass(tx, input.tenantId, input.classId);
      if (!space) return err(notFound('class', input.classId));
      const now = d.now();
      const list = (await tx.schedule.releases(input.tenantId, space.id)).filter(
        r => (input.from === undefined || r.on >= input.from) && (input.to === undefined || r.on <= input.to),
      );
      const next = list.find(r => !isOpen(r.opensAt, now));
      return ok({
        data: {
          classId: space.id,
          timeZone: g.value.timeZone,
          today: dayAt(now, g.value.timeZone),
          releases: list.map(r => releaseView(r, now)),
          ...(next ? { next: iso(next.opensAt) } : {}),
        },
      });
    }),
  );

  // ── the timetable ─────────────────────────────────────────────────────────────────────────────────────────────────
  const timetableView = (t: Timetable) => ({
    classId: t.classId,
    timeZone: t.timeZone,
    from: t.from,
    until: t.until,
    revision: t.revision,
    slots: t.slots.map(s => ({
      id: s.id,
      weekday: s.weekday,
      starts: s.starts,
      ends: s.ends,
      teacherId: s.teacherId,
      ...(s.resourceId !== null ? { resourceId: s.resourceId } : {}),
    })),
  });

  bus.handle(
    'class.set_timetable',
    async (
      input: {
        tenantId: string;
        classId: string;
        revision: number;
        from: string;
        until: string;
        slots: { weekday: number; starts: string; ends: string; teacherId?: string; resourceId?: string }[];
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.set_timetable';
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const run = await runClass(tx, ctx, op, input.tenantId, input.classId, g.value);
        if (!run.ok) return run;
        const space = run.value;
        const tz = g.value.timeZone;
        const was = await tx.schedule.timetable(input.tenantId, space.id);
        const revision = was?.revision ?? 0;
        if (revision !== input.revision) return err(stale(revision));
        const cal = await schoolDaysOf(tx, space);
        const no = timetableProblem(input.from, input.until, input.slots, cal.schoolDays);
        if (no) return refuse(tx, ctx, input.tenantId, op, space.id, no.rule, no.index !== undefined ? { index: no.index } : {});

        // the teachers of the class: its maker, those enrolled as teachers, its co-teachers
        const [members, staff] = await Promise.all([tx.classroom.members(space.id), tx.school.classStaff(input.tenantId, space.id)]);
        const teachers = new Set([
          space.createdBy,
          ...members.filter(e => e.role === 'teacher' && e.until === null).map(e => e.personId),
          ...staff.filter(s => s.role === 'coteacher').map(s => s.personId),
        ]);
        const fallback = teachers.has(person) ? person : space.createdBy;
        const slots: TimetableSlot[] = [];
        for (const [k, s] of input.slots.entries()) {
          const teacherId = s.teacherId ?? fallback;
          if (!teachers.has(teacherId)) return refuse(tx, ctx, input.tenantId, op, space.id, 'teacher_not_staff', { index: k, teacherId });
          if (s.resourceId !== undefined && !(await tx.school.resource(input.tenantId, s.resourceId)))
            return err(notFound('resource', s.resourceId));
          slots.push({
            id: safeId('ts_', d.newId()),
            weekday: s.weekday,
            starts: s.starts,
            ends: s.ends,
            teacherId,
            resourceId: s.resourceId ?? null,
          });
        }

        // the lessons it gives, from now on, on the class's school days
        let skippedDays = 0;
        const weekdays = new Set(slots.map(s => s.weekday));
        for (let day = input.from; day <= input.until; day = addDays(day, 1))
          if (weekdays.has(weekdayOf(day)) && !cal.isSchoolDay(day)) skippedDays++;
        const planned = plannedMeetings(input.from, input.until, slots, tz, cal.isSchoolDay, now);
        if (planned.length > L.maxMeetings)
          return refuse(tx, ctx, input.tenantId, op, space.id, 'too_many_meetings', { max: L.maxMeetings });

        // what the old timetable leaves: its lessons from now on go; those under way stay (a new one beside them waits)
        const far = instantOf(addDays(input.until > dayAt(now, tz) ? input.until : dayAt(now, tz), 2), '00:00', tz);
        const own = await tx.schedule.meetings(
          input.tenantId,
          { classIds: [space.id] },
          Math.min(now, planned[0]?.startsAt ?? now) - 86_400_000,
          Math.max(far, now + 1),
        );
        const going = new Set(own.filter(m => m.startsAt >= now).map(m => m.id));
        const freed = new Set(own.filter(m => going.has(m.id) && m.reservationId !== null).map(m => m.reservationId as string));
        const underWay = own.filter(m => !going.has(m.id));
        const lessons = planned.filter(p => !underWay.some(m => overlaps(m, p)));

        // clashes: a teacher teaching elsewhere then, a room taken then (the old timetable's own lessons aside)
        if (lessons.length) {
          const span = { from: lessons[0]?.startsAt ?? now, to: Math.max(...lessons.map(p => p.endsAt)) };
          for (const teacherId of new Set(slots.map(s => s.teacherId))) {
            const busy = (await tx.schedule.meetings(input.tenantId, { teacherId }, span.from, span.to)).filter(m => !going.has(m.id));
            const hit = lessons.find(p => p.slot.teacherId === teacherId && busy.some(m => overlaps(m, p)));
            if (hit) {
              const other = busy.find(m => overlaps(m, hit));
              return refuse(tx, ctx, input.tenantId, op, space.id, 'teacher_clash', {
                teacherId,
                day: hit.day,
                starts: hit.slot.starts,
                ...(other && other.classId !== space.id ? { classId: other.classId } : {}),
              });
            }
          }
          const rooms = [...new Set(slots.flatMap(s => (s.resourceId ? [s.resourceId] : [])))];
          if (rooms.length) {
            const taken = (await tx.school.reservations(input.tenantId, rooms, span.from, span.to)).filter(r => !freed.has(r.id));
            const hit = lessons.find(
              p => p.slot.resourceId !== null && taken.some(r => r.resourceId === p.slot.resourceId && overlaps(r, p)),
            );
            if (hit) {
              const r = taken.find(x => x.resourceId === hit.slot.resourceId && overlaps(x, hit));
              return refuse(tx, ctx, input.tenantId, op, space.id, 'room_clash', {
                resourceId: hit.slot.resourceId,
                day: hit.day,
                starts: hit.slot.starts,
                ...(r ? { reservationId: r.id } : {}),
              });
            }
          }
        }

        // the change: the old lessons from now on go (their rooms with them), the new ones come with their rooms
        const replaced = await tx.schedule.cancelMeetings(input.tenantId, space.id, now, person, now);
        for (const p of lessons) {
          let reservationId: string | null = null;
          if (p.slot.resourceId !== null) {
            reservationId = safeId('rv_', d.newId());
            const kept = await tx.school.reserve({
              id: reservationId,
              tenantId: input.tenantId,
              resourceId: p.slot.resourceId,
              startsAt: p.startsAt,
              endsAt: p.endsAt,
              title: space.title,
              classId: space.id,
              reservedBy: person,
              reservedAt: now,
              status: 'active',
              cancelledBy: null,
              cancelledAt: null,
            });
            // taken meanwhile: nothing of this change is kept (thrown: the unit of work rolls back)
            if (!kept) throw scheduleRule('room_clash', { resourceId: p.slot.resourceId, day: p.day, starts: p.slot.starts });
          }
          const m: Meeting = {
            id: safeId('mt_', d.newId()),
            tenantId: input.tenantId,
            classId: space.id,
            slotId: p.slot.id,
            day: p.day,
            startsAt: p.startsAt,
            endsAt: p.endsAt,
            teacherId: p.slot.teacherId,
            resourceId: p.slot.resourceId,
            reservationId,
            status: 'active',
            cancelledBy: null,
            cancelledAt: null,
          };
          if (!(await tx.schedule.addMeeting(m)))
            throw scheduleRule('teacher_clash', { teacherId: m.teacherId, day: m.day, starts: p.slot.starts });
        }
        const t: Timetable = {
          tenantId: input.tenantId,
          classId: space.id,
          timeZone: tz,
          from: input.from,
          until: input.until,
          slots,
          setBy: person,
          setAt: now,
          revision: revision + 1,
        };
        if (!(await tx.schedule.saveTimetable(t, revision))) throw stale(revision);
        await audited(tx, ctx, now, t.tenantId, op, t.classId);
        const events = await emit(
          tx,
          event(ctx, 'noema.class.TimetableChanged.v1', t.classId, t.tenantId, {
            tenantId: t.tenantId,
            classId: t.classId,
            revision: t.revision,
            meetings: lessons.length,
            replaced: replaced.length,
          }),
        );
        return ok({ data: { timetable: timetableView(t), meetings: lessons.length, replaced: replaced.length, skippedDays }, events });
      });
    },
  );

  /** whose lessons: the caller's own, a class's, a teacher's or a room's — checked, in a span of days */
  const lessonsOf = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    input: { tenantId: string; from: string; to: string; classId?: string; teacherId?: string; resourceId?: string },
  ) => {
    const g = await gate(tx, ctx, op, input.tenantId);
    if (!g.ok) return g;
    const views = [input.classId, input.teacherId, input.resourceId].filter(x => x !== undefined).length;
    if (views > 1) return err(scheduleRule('one_view'));
    if (!isDay(input.from) || !isDay(input.to) || input.to < input.from || daysBetween(input.from, input.to) >= L.maxReadDays)
      return err(scheduleRule('range', { maxDays: L.maxReadDays }));
    const tz = g.value.timeZone;
    const span = spanOfDays(input.from, input.to, tz);
    const me = ctx.principal.id;
    let view: 'me' | 'class' | 'teacher' | 'room' = 'me';
    let list: readonly Meeting[];
    let timetable: Timetable | null = null;
    if (input.classId !== undefined) {
      view = 'class';
      const space = await seeClass(tx, input.tenantId, input.classId);
      if (!space) return err(notFound('class', input.classId));
      [list, timetable] = await Promise.all([
        tx.schedule.meetings(input.tenantId, { classIds: [space.id] }, span.from, span.to),
        tx.schedule.timetable(input.tenantId, space.id),
      ]);
    } else if (input.teacherId !== undefined) {
      view = 'teacher';
      if (input.teacherId !== me && !holds(g.value.membership, STAFF_ROLES)) {
        await denied(tx, ctx, input.tenantId, op, input.teacherId, 'not_staff');
        return err(new NoemaError('auth.forbidden', `${op} refused (not_staff)`, { params: { action: op, reason: 'not_staff' } }));
      }
      list = await tx.schedule.meetings(input.tenantId, { teacherId: input.teacherId }, span.from, span.to);
    } else if (input.resourceId !== undefined) {
      view = 'room';
      if (!(await tx.school.resource(input.tenantId, input.resourceId))) return err(notFound('resource', input.resourceId));
      list = await tx.schedule.meetings(input.tenantId, { resourceIds: [input.resourceId] }, span.from, span.to);
    } else list = await meetingsOfPerson(tx, input.tenantId, me, span.from, span.to);
    const [spaces, rooms] = await Promise.all([tx.classroom.spaces(input.tenantId), tx.school.resources(input.tenantId, {})]);
    const titles = new Map(spaces.map(s => [s.id, s.title]));
    const roomNames = new Map(rooms.map(r => [r.id, r.name]));
    const meetings = list.map(m => ({
      id: m.id,
      classId: m.classId,
      ...(titles.has(m.classId) ? { classTitle: titles.get(m.classId) } : {}),
      day: m.day,
      starts: clockOf(wallOf(m.startsAt, tz).minutes),
      ends: clockOf(wallOf(m.endsAt, tz).minutes),
      from: iso(m.startsAt),
      to: iso(m.endsAt),
      teacherId: m.teacherId,
      ...(m.resourceId !== null ? { resourceId: m.resourceId } : {}),
      ...(m.resourceId !== null && roomNames.has(m.resourceId) ? { room: roomNames.get(m.resourceId) } : {}),
    }));
    return ok({ view, timeZone: tz, list, meetings, timetable, titles, roomNames });
  };

  bus.handle(
    'class.get_timetable',
    async (input: { tenantId: string; from: string; to: string; classId?: string; teacherId?: string; resourceId?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const r = await lessonsOf(tx, ctx, 'class.get_timetable', input);
        if (!r.ok) return r;
        return ok({
          data: {
            view: r.value.view,
            timeZone: r.value.timeZone,
            from: input.from,
            to: input.to,
            meetings: r.value.meetings,
            ...(r.value.timetable ? { timetable: timetableView(r.value.timetable) } : {}),
          },
        });
      }),
  );

  bus.handle(
    'class.export_ics',
    async (input: { tenantId: string; from: string; to: string; classId?: string; teacherId?: string; resourceId?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const r = await lessonsOf(tx, ctx, 'class.export_ics', input);
        if (!r.ok) return r;
        const { list, titles, roomNames } = r.value;
        // the same UID as the lesson in a person's feed (L4-ICS): an imported file and a feed update one event
        const ics = icsCalendar({
          prodId: '-//Noema Academy//Timetable//EN',
          name: 'Noema Academy',
          stamp: d.now(),
          events: list.map(m => ({
            uid: `lesson.${m.id}@noema-academy`,
            start: { at: m.startsAt },
            end: { at: m.endsAt },
            summary: titles.get(m.classId) ?? m.classId,
            ...(m.resourceId !== null ? { location: roomNames.get(m.resourceId) ?? m.resourceId } : {}),
          })),
        });
        return ok({
          data: { filename: `timetable-${input.from}-${input.to}.ics`, contentType: 'text/calendar', ics, count: list.length },
        });
      }),
  );
}
