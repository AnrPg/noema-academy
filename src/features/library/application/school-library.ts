/**
 * The institution's library and course copies on the operation bus (plan S1-LIB, docs/adr/078): library.create_item,
 * save_version, submit_for_approval, approve, reject, publish, archive_item, search, get_item, list_reviews, use_item;
 * plan.preview_copy and plan.copy_course_to_term. Every call runs as the signed-in person in one unit of work, so
 * row-level security applies and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: the institution's staff (owner, admin, teacher, staff); a learner or a guardian is refused (not_staff). A version
 *    is decided on by someone who may approve in the item's unit — authorize() with the unit action library.approve in
 *    that unit, so a role given there or above allows it and one given below or beside never does (docs/adr/075) — and
 *    never by its maker. A class is used or copied into by its teachers or a manager.
 *  · Built on what the school has: a version is made from a lesson plan (PD2-PLAN, docs/adr/060), an assignment with its
 *    rubric (docs/adr/035, 037), a Roadmap a class follows (docs/adr/018) or a class's whole course; using or copying
 *    makes draft plans, draft assignments and attached Roadmaps in the stores those features keep. Nothing about learners
 *    is ever read into a version or a copy.
 *  · Dates: a course's due times are days of its term in the tenant's time zone (the calendar of docs/adr/076); a copy
 *    moves them to the same day of the new term, the next school day when that one is not.
 *  · Commands are a person's acts: an agent or a service is refused (person_acts, audited); the queries are on MCP.
 *  · The tenant's switch `library` (docs/adr/016): off, every one of these is refused with the reason switched_off; the
 *    data stays. Lesson plans come and go only while lesson planning (`plan`) is on too (rule plan_switched_off).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Assignment } from '../../../contracts/assignments.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';
import type { LessonPlan } from '../../../contracts/planning.ts';
import type { CalendarPeriod, OrgUnit } from '../../../contracts/school.ts';
import {
  LIBRARY_LIMITS,
  NEVER_COPIED,
  copySourceKey,
  type AssignmentBody,
  type CopySource,
  type CourseBody,
  type CourseCopy,
  type CopyPart,
  type LibraryContent,
  type LibraryItem,
  type LibraryRule,
  type LibraryVersion,
  type PlanBody,
  type RoadmapRef,
} from '../../../contracts/school-library.ts';
import type { Tenant } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { authorize } from '../../identity/domain/authorize.ts';
import { audited, check, personFacts, unitFacts } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { effectiveCalendar } from '../../org/application/school.ts';
import { daysBetween } from '../../org/domain/calendar.ts';
import {
  assignmentBodyOf,
  assignmentSourceProblem,
  contentCounts,
  courseProblem,
  planBodyOf,
  planSourceProblem,
  reachOf,
  stepProblem,
  type Step,
} from '../domain/institution/library.ts';
import { dueInTerm, moveDue, termOfDues, type MovedDue } from '../domain/institution/dates.ts';

export interface SchoolLibraryDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const STAFF_ROLES = ['owner', 'admin', 'teacher', 'staff'] as const;
const MANAGERS = ['owner', 'admin'] as const;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const libraryRule = (r: LibraryRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const forbidden = (action: string, reason: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';
const clean = (s: string): string => s.trim().replace(/\s+/g, ' ');
const cleanText = (s: string | undefined): string | null => (s === undefined || !s.trim() ? null : s.trim());

/** What a version is made from (one of them). */
export interface SourceInput {
  readonly planId?: string;
  readonly assignmentId?: string;
  readonly classId?: string;
  readonly roadmapId?: string;
  readonly termId?: string;
}

export const itemView = (i: LibraryItem, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: i.id,
  tenantId: i.tenantId,
  ...(i.unitId !== null ? { unitId: i.unitId } : {}),
  kind: i.kind,
  title: i.title,
  ...(i.summary !== null ? { summary: i.summary } : {}),
  ...(i.subject !== null ? { subject: i.subject } : {}),
  status: i.status,
  ...(i.publishedVersion !== null ? { publishedVersion: i.publishedVersion } : {}),
  createdBy: i.createdBy,
  createdAt: iso(i.createdAt),
  updatedAt: iso(i.updatedAt),
  revision: i.revision,
  ...extra,
});

export const versionView = (v: LibraryVersion, content = true): Record<string, unknown> => ({
  itemId: v.itemId,
  version: v.version,
  status: v.status,
  ...(v.note !== null ? { note: v.note } : {}),
  madeBy: v.madeBy,
  madeAt: iso(v.madeAt),
  ...(v.submittedAt !== null ? { submittedAt: iso(v.submittedAt) } : {}),
  ...(v.decidedBy !== null ? { decidedBy: v.decidedBy } : {}),
  ...(v.decidedAt !== null ? { decidedAt: iso(v.decidedAt) } : {}),
  ...(v.decisionNote !== null ? { decisionNote: v.decisionNote } : {}),
  ...(v.publishedBy !== null ? { publishedBy: v.publishedBy } : {}),
  ...(v.publishedAt !== null ? { publishedAt: iso(v.publishedAt) } : {}),
  counts: contentCounts(v.content),
  ...(content ? { content: v.content } : {}),
});

const movedView = (title: string, from: string | null, m: MovedDue): Record<string, unknown> => ({
  title,
  ...(from !== null ? { from } : {}),
  to: m.day,
  dueAt: iso(m.at),
  ...(m.adjusted ? { adjusted: m.adjusted } : {}),
});
const termView = (p: CalendarPeriod): Record<string, unknown> => ({ id: p.id, name: p.name, startsOn: p.startsOn, endsOn: p.endsOn });

/** The tenant's time zone: its saved settings', else its country's default. */
async function timeZoneOf(tx: TenancyTx, tenant: Tenant): Promise<string> {
  const s = await tx.org.settings(tenant.id);
  return (s ?? defaultOrgSettings(tenant.id, tenant.country)).timeZone;
}

/** The unit a class's calendar and library reach come from: its class unit, else the school itself (null: no tree). */
async function unitForClass(tx: TenancyTx, tenantId: string, classId: string): Promise<OrgUnit | null> {
  const own = await tx.school.unitOfClass(tenantId, classId);
  if (own) return own;
  return (await tx.school.units(tenantId, { archived: false })).find(u => u.parentId === null) ?? null;
}

export function handleSchoolLibraryOperations(bus: OperationBus, d: SchoolLibraryDeps): void {
  const event = (
    ctx: CallContext,
    area: 'library' | 'plan',
    name: string,
    subject: string,
    tenant: string,
    data: Record<string, unknown>,
  ) =>
    ({
      specversion: '1.0',
      id: d.newId(),
      source: `/noema/${area}`,
      type: `noema.${area}.${name}.v1`,
      subject,
      time: iso(d.now()),
      datacontenttype: 'application/json',
      tenantid: tenant,
      ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
      data: { tenantId: tenant, ...data },
    }) satisfies CloudEvent;
  const emit = async (tx: TenancyTx, e: CloudEvent): Promise<string[]> => {
    await tx.outbox.append([e]);
    return [e.id];
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  /** a refusal by a rule: audited, then answered */
  const refuse = async (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, r: LibraryRule) => {
    await denied(tx, ctx, tenantId, op, target, r);
    return err(libraryRule(r));
  };

  interface Gate {
    readonly tenant: Tenant;
    readonly manager: boolean;
  }
  /**
   * The gate of every operation here: the caller belongs to the tenant (else not found), is a person when it writes
   * (person_acts), the library is on (switched_off), they are staff (not_staff), and a writer is not being erased.
   */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write: boolean): Promise<Result<Gate>> => {
    const now = d.now();
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    const tenant = member.value.tenant as Tenant;
    const m = member.value.membership;
    if (write && automated(ctx)) {
      await denied(tx, ctx, tenantId, op, null, 'person_acts');
      return err(forbidden(op, 'person_acts'));
    }
    if (!(await featureOn(tx, tenantId, 'library'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (!m || m.status !== 'active' || !m.roles.some(r => (STAFF_ROLES as readonly string[]).includes(r))) {
      await denied(tx, ctx, tenantId, op, null, 'not_staff');
      return err(forbidden(op, 'not_staff'));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(libraryRule('erasing'));
    }
    return ok({ tenant, manager: m.roles.some(r => (MANAGERS as readonly string[]).includes(r)) });
  };
  /** whether the person may approve in the unit (a manager everywhere; a role given there or above), asked without an audit entry */
  const mayApprove = async (tx: TenancyTx, person: string, tenantId: string, unitId: string | null): Promise<boolean> => {
    const own = await personFacts(tx, tenantId);
    const unit = unitId !== null ? await unitFacts(tx, tenantId, unitId, person) : undefined;
    const facts = unit ? { ...own, unit } : own;
    return authorize({ id: person, kind: 'person' }, 'library.approve', { tenantId, ...(unitId !== null ? { unitId } : {}) }, facts, {
      now: d.now(),
    }).allow;
  };
  /** a class of the tenant the person teaches (a manager: any) */
  const ownClass = async (tx: TenancyTx, ctx: CallContext, g: Gate, op: string, tenantId: string, classId: string) => {
    const space = await tx.classroom.space(classId);
    if (space?.tenantId !== tenantId) return err(notFound('class', classId));
    if (!g.manager && !(await tx.classroom.standing(tenantId, classId)).teacher) {
      await denied(tx, ctx, tenantId, op, classId, 'not_allowed');
      return err(forbidden(op, 'not_allowed'));
    }
    return ok(space);
  };
  /** the item's unit path from the root, as names */
  const pathOf = async (tx: TenancyTx, tenantId: string, unitId: string | null) => {
    if (unitId === null) return [];
    const above = await tx.school.ancestors(tenantId, unitId);
    const units = await Promise.all([...above].reverse().map(a => tx.school.unit(tenantId, a.unitId)));
    return units.filter((u): u is OrgUnit => u !== null).map(u => ({ id: u.id, name: u.name }));
  };

  /* ---------- a class's course, read with nothing about its learners ---------- */

  /** the terms of a class's calendar, its time zone */
  const calendarOf = async (tx: TenancyTx, tenant: Tenant, classId: string) => {
    const unit = await unitForClass(tx, tenant.id, classId);
    const cal = unit ? await effectiveCalendar(tx, tenant.id, unit.id) : { periods: [] as CalendarPeriod[], schoolDays: [1, 2, 3, 4, 5] };
    return { periods: cal.periods, schoolDays: cal.schoolDays, timeZone: await timeZoneOf(tx, tenant) };
  };
  const findTerm = (periods: readonly CalendarPeriod[], termId: string): Result<CalendarPeriod> => {
    const p = periods.find(x => x.id === termId);
    if (!p) return err(libraryRule('term_unknown'));
    return p.kind === 'term' ? ok(p) : err(libraryRule('not_a_term'));
  };
  /**
   * A class's course: its plans (published ones, archived or not, and drafts not archived; never a reteaching lesson,
   * Claude's draft not yet published or a discarded plan), the Roadmaps it follows and its assignments with their rubrics (never
   * an agent's draft nobody approved),
   * each due time as a day of the term it ran in (`termId`, or the term of its first due day).
   */
  const courseOfClass = async (
    tx: TenancyTx,
    tenant: Tenant,
    classId: string,
    termId: string | undefined,
  ): Promise<Result<{ course: CourseBody; term: CalendarPeriod | null }>> => {
    const [plans, roadmaps, allAssignments, cal] = await Promise.all([
      tx.plans.plans(tenant.id, { classId, archived: null, limit: LIBRARY_LIMITS.maxCoursePlans + 1 }),
      tx.classroom.roadmaps(classId),
      tx.assign.forClass(classId),
      calendarOf(tx, tenant, classId),
    ]);
    // an agent's assignment draft nobody approved stays behind, as Claude's unpublished plan does
    const assignments = allAssignments.filter(a => assignmentSourceProblem(a) === null);
    const kept = plans.filter(p => planSourceProblem(p) === null && !(p.status === 'draft' && p.archivedAt));
    if (kept.length && !(await featureOn(tx, tenant.id, 'plan'))) return err(libraryRule('plan_switched_off'));
    let term: CalendarPeriod | null = null;
    if (termId !== undefined) {
      const t = findTerm(cal.periods, termId);
      if (!t.ok) return t;
      term = t.value;
    } else if (assignments.length) {
      term = termOfDues(
        assignments.map(a => a.dueAt),
        cal.periods,
        cal.timeZone,
      );
    }
    if (assignments.length && !term) return err(libraryRule('term_unknown'));
    const bodies: AssignmentBody[] = [];
    for (const a of [...assignments].sort((x, y) => x.dueAt - y.dueAt || x.id.localeCompare(y.id))) {
      const rubric = await tx.feedback.rubric(a.id);
      bodies.push(assignmentBodyOf(a, rubric?.criteria ?? null, term ? dueInTerm(a.dueAt, cal.timeZone, term) : null));
    }
    const course: CourseBody = {
      termDays: term ? daysBetween(term.startsOn, term.endsOn) + 1 : null,
      plans: [...kept].sort((a, b) => a.madeAt - b.madeAt || a.id.localeCompare(b.id)).map(planBodyOf),
      roadmaps: roadmaps.map(r => ({ roadmapId: r.roadmapId, title: r.title })),
      assignments: bodies,
    };
    const big = courseProblem(course);
    return big ? err(libraryRule(big)) : ok({ course, term });
  };

  /** a version's content from a source the school already has (one of them) */
  const contentFrom = async (tx: TenancyTx, ctx: CallContext, g: Gate, op: string, from: SourceInput): Promise<Result<LibraryContent>> => {
    const tenantId = g.tenant.id;
    const named = [from.planId, from.assignmentId, from.classId].filter(x => x !== undefined).length;
    if (named !== 1 || (from.roadmapId !== undefined && from.classId === undefined)) return err(libraryRule('source_unknown'));
    if (from.planId !== undefined) {
      if (!(await featureOn(tx, tenantId, 'plan'))) return err(libraryRule('plan_switched_off'));
      const p = await tx.plans.plan(from.planId);
      if (p?.tenantId !== tenantId) return err(notFound('lesson_plan', from.planId));
      const no = planSourceProblem(p);
      if (no) return refuse(tx, ctx, tenantId, op, p.id, no);
      return ok({ kind: 'lesson_plan', plan: planBodyOf(p) });
    }
    if (from.assignmentId !== undefined) {
      const a = await tx.assign.get(from.assignmentId);
      if (a?.tenantId !== tenantId) return err(notFound('assignment', from.assignmentId));
      const c = await ownClass(tx, ctx, g, op, tenantId, a.classId);
      if (!c.ok) return c;
      const no = assignmentSourceProblem(a);
      if (no) return refuse(tx, ctx, tenantId, op, a.id, no);
      const rubric = await tx.feedback.rubric(a.id);
      return ok({ kind: 'assignment', assignment: assignmentBodyOf(a, rubric?.criteria ?? null, null) });
    }
    const classId = from.classId as string;
    const c = await ownClass(tx, ctx, g, op, tenantId, classId);
    if (!c.ok) return c;
    if (from.roadmapId !== undefined) {
      const r = (await tx.classroom.roadmaps(classId)).find(x => x.roadmapId === from.roadmapId);
      if (!r) return err(notFound('roadmap', from.roadmapId));
      return ok({ kind: 'roadmap', roadmap: { roadmapId: r.roadmapId, title: r.title } });
    }
    const course = await courseOfClass(tx, g.tenant, classId, from.termId);
    if (!course.ok)
      return refuse(tx, ctx, tenantId, op, classId, (course.error.params['rule'] as LibraryRule | undefined) ?? 'source_unknown');
    return ok({ kind: 'course', course: course.value.course });
  };

  /* ---------- what using and copying make: drafts in the stores of their features ---------- */

  const newPlan = (tenantId: string, classId: string, body: PlanBody, person: string, now: number): LessonPlan => ({
    id: safeId('lp_', d.newId()),
    tenantId,
    classId,
    reteachId: null,
    title: body.title,
    subject: body.subject,
    release: body.release,
    minutes: body.minutes,
    outcomes: body.outcomes,
    phases: body.phases,
    pedagogy: body.pedagogy,
    status: 'draft',
    aiRef: null,
    aiRejected: false,
    madeBy: person,
    madeAt: now,
    updatedAt: now,
    revision: 1,
    publishedBy: null,
    publishedAt: null,
  });
  /** a draft assignment for the whole class (never the learners the source named) and its rubric */
  const makeAssignment = async (tx: TenancyTx, tenantId: string, classId: string, body: AssignmentBody, dueAt: number, person: string) => {
    const now = d.now();
    const a: Assignment = {
      id: safeId('as_', d.newId()),
      tenantId,
      classId,
      title: body.title,
      instructions: body.instructions,
      source: body.source,
      learners: null,
      dueAt,
      latePolicy: body.latePolicy,
      points: body.points,
      status: 'draft',
      createdBy: person,
      createdAt: now,
      publishedAt: null,
      aiDraft: null,
      // a copy's teacher estimates it for their own class (S1-ASG): the library keeps no estimate
      estimatedMinutes: null,
      workKind: 'homework',
    };
    await tx.assign.create(a);
    if (body.rubric?.length) {
      await tx.feedback.setRubric({ tenantId, classId, assignmentId: a.id, criteria: body.rubric, setBy: person, setAt: now });
      return { id: a.id, rubric: true };
    }
    return { id: a.id, rubric: false };
  };
  const attach = (tx: TenancyTx, tenantId: string, classId: string, r: RoadmapRef, person: string) =>
    tx.classroom.attach({ tenantId, classId, roadmapId: r.roadmapId, title: r.title, attachedBy: person, attachedAt: d.now() });

  /* ---------- the library ---------- */

  /** an item of the tenant the person reads, and its version (null: not asked) */
  const itemOf = async (tx: TenancyTx, tenantId: string, itemId: string): Promise<Result<LibraryItem>> => {
    const i = await tx.library.item(tenantId, itemId);
    return i ? ok(i) : err(notFound('library_item', itemId));
  };
  const versionOf = async (tx: TenancyTx, tenantId: string, itemId: string, version: number): Promise<Result<LibraryVersion>> => {
    const v = await tx.library.version(tenantId, itemId, version);
    return v ? ok(v) : err(notFound('library_version', `${itemId}@${String(version)}`));
  };

  bus.handle(
    'library.create_item',
    async (
      input: { tenantId: string; unitId?: string; title: string; summary?: string; subject?: string; note?: string; from: SourceInput },
      ctx,
    ) => {
      const op = 'library.create_item';
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (input.unitId !== undefined) {
          const u = await tx.school.unit(input.tenantId, input.unitId);
          if (u?.status !== 'active') return refuse(tx, ctx, input.tenantId, op, input.unitId, 'unit_unknown');
        }
        const content = await contentFrom(tx, ctx, g.value, op, input.from);
        if (!content.ok) return content;
        const now = d.now();
        const item: LibraryItem = {
          id: safeId('li_', d.newId()),
          tenantId: input.tenantId,
          unitId: input.unitId ?? null,
          kind: content.value.kind,
          title: clean(input.title).slice(0, LIBRARY_LIMITS.maxTitle),
          summary: cleanText(input.summary),
          subject: input.subject ?? (content.value.kind === 'lesson_plan' ? content.value.plan.subject : null),
          status: 'active',
          publishedVersion: null,
          createdBy: person,
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        const v: LibraryVersion = {
          tenantId: item.tenantId,
          itemId: item.id,
          unitId: item.unitId,
          version: 1,
          content: content.value,
          note: cleanText(input.note),
          status: 'draft',
          madeBy: person,
          madeAt: now,
          submittedAt: null,
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          publishedBy: null,
          publishedAt: null,
        };
        await tx.library.createItem(item, v);
        await audited(tx, ctx, now, item.tenantId, op, item.id, [item.kind]);
        const events = await emit(
          tx,
          event(ctx, 'library', 'LibraryItemCreated', item.id, item.tenantId, {
            itemId: item.id,
            kind: item.kind,
            ...(item.unitId !== null ? { unitId: item.unitId } : {}),
            version: 1,
          }),
        );
        const made = (await tx.library.version(item.tenantId, item.id, 1)) ?? v;
        return ok({ data: { item: itemView(item), version: versionView(made) }, events });
      });
    },
  );

  bus.handle('library.save_version', async (input: { tenantId: string; itemId: string; note?: string; from: SourceInput }, ctx) => {
    const op = 'library.save_version';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const item = await itemOf(tx, input.tenantId, input.itemId);
      if (!item.ok) return item;
      const i = item.value;
      if (i.status !== 'active') return refuse(tx, ctx, i.tenantId, op, i.id, 'item_archived');
      const content = await contentFrom(tx, ctx, g.value, op, input.from);
      if (!content.ok) return content;
      if (content.value.kind !== i.kind) return refuse(tx, ctx, i.tenantId, op, i.id, 'kind_mismatch');
      const state = await tx.library.versionState(i.tenantId, i.id);
      const now = d.now();
      let saved: LibraryVersion;
      if (state.open !== null) {
        // the caller's own draft is replaced; anyone else's version on its way, or a sent one, is waited for
        const mine = state.open === 'draft' ? await tx.library.version(i.tenantId, i.id, state.last) : null;
        if (mine?.status !== 'draft' || mine.madeBy !== person) return refuse(tx, ctx, i.tenantId, op, i.id, 'version_open');
        saved = { ...mine, content: content.value, note: cleanText(input.note) ?? mine.note };
        if (!(await tx.library.saveVersion(saved, 'draft'))) return refuse(tx, ctx, i.tenantId, op, i.id, 'version_open');
      } else {
        if (state.last >= LIBRARY_LIMITS.maxVersions) return refuse(tx, ctx, i.tenantId, op, i.id, 'too_many');
        saved = {
          tenantId: i.tenantId,
          itemId: i.id,
          unitId: i.unitId,
          version: state.last + 1,
          content: content.value,
          note: cleanText(input.note),
          status: 'draft',
          madeBy: person,
          madeAt: now,
          submittedAt: null,
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          publishedBy: null,
          publishedAt: null,
        };
        await tx.library.addVersion(saved);
      }
      await audited(tx, ctx, now, i.tenantId, op, i.id, [String(saved.version)]);
      const events = await emit(
        tx,
        event(ctx, 'library', 'LibraryVersionSaved', i.id, i.tenantId, { itemId: i.id, version: saved.version }),
      );
      return ok({ data: { item: itemView(i), version: versionView(saved) }, events });
    });
  });

  /** one step of a version's workflow: who may, the change, its audit entry and its event */
  const workflow =
    (op: string, step: Step, eventName: string) =>
    async (input: { tenantId: string; itemId: string; version: number; note?: string }, ctx: CallContext) => {
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const item = await itemOf(tx, input.tenantId, input.itemId);
        if (!item.ok) return item;
        const i = item.value;
        const found = await versionOf(tx, i.tenantId, i.id, input.version);
        if (!found.ok) return found;
        const v = found.value;
        if (i.status !== 'active' && step !== 'publish') return refuse(tx, ctx, i.tenantId, op, i.id, 'item_archived');
        const may =
          step === 'approve' || step === 'reject' || step === 'publish' ? await mayApprove(tx, person, i.tenantId, i.unitId) : false;
        const no = stepProblem(v, step, person, may, input.note);
        if (no === 'not_allowed') {
          await denied(tx, ctx, i.tenantId, op, i.id, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
        if (no) return refuse(tx, ctx, i.tenantId, op, i.id, no);
        const now = d.now();
        const note = cleanText(input.note);
        const next: LibraryVersion =
          step === 'submit'
            ? { ...v, status: 'submitted', submittedAt: now }
            : step === 'approve'
              ? { ...v, status: 'approved', decidedBy: person, decidedAt: now, decisionNote: note }
              : step === 'reject'
                ? { ...v, status: 'returned', decidedBy: person, decidedAt: now, decisionNote: note }
                : { ...v, status: 'published', publishedBy: person, publishedAt: now };
        if (!(await tx.library.saveVersion(next, v.status))) return err(stale(v.version));
        await audited(tx, ctx, now, i.tenantId, op, i.id, [String(v.version)]);
        const events = await emit(
          tx,
          event(ctx, 'library', eventName, i.id, i.tenantId, {
            itemId: i.id,
            version: v.version,
            ...(i.unitId !== null ? { unitId: i.unitId } : {}),
          }),
        );
        const after = (await tx.library.item(i.tenantId, i.id)) ?? i;
        const saved = (await tx.library.version(i.tenantId, i.id, v.version)) ?? next;
        return ok({ data: { item: itemView(after), version: versionView(saved) }, events });
      });
    };
  bus.handle('library.submit_for_approval', workflow('library.submit_for_approval', 'submit', 'LibraryItemSubmitted'));
  bus.handle('library.approve', workflow('library.approve', 'approve', 'LibraryItemApproved'));
  bus.handle('library.reject', workflow('library.reject', 'reject', 'LibraryItemRejected'));
  bus.handle('library.publish', workflow('library.publish', 'publish', 'LibraryItemPublished'));

  bus.handle('library.archive_item', async (input: { tenantId: string; itemId: string; revision: number }, ctx) => {
    const op = 'library.archive_item';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const item = await itemOf(tx, input.tenantId, input.itemId);
      if (!item.ok) return item;
      const i = item.value;
      if (i.createdBy !== person && !(await mayApprove(tx, person, i.tenantId, i.unitId))) {
        await denied(tx, ctx, i.tenantId, op, i.id, 'not_allowed');
        return err(forbidden(op, 'not_allowed'));
      }
      if (i.status === 'archived') return ok({ data: itemView(i), noop: true });
      if (i.revision !== input.revision) return err(stale(i.revision));
      const now = d.now();
      const next: LibraryItem = { ...i, status: 'archived', updatedAt: now, revision: i.revision + 1 };
      if (!(await tx.library.saveItem(next, i.revision))) return err(stale(i.revision));
      await audited(tx, ctx, now, i.tenantId, op, i.id);
      const events = await emit(tx, event(ctx, 'library', 'LibraryItemArchived', i.id, i.tenantId, { itemId: i.id }));
      return ok({ data: itemView(next), events });
    });
  });

  /**
   * The published lesson plans for a misconception (phase-4 review round 2 S3-R2-06): the outcomes of the exam items whose
   * wrong options the diagnosis maps the person may read tag with it (docs/adr/090), and the plans that teach them — the
   * maps assess.get_diagnosis suggests next work from, read the other way. Bounded: the latest exams, a page of plans.
   */
  const plansFor = async (tx: TenancyTx, tenantId: string, code: string, limit: number): Promise<Record<string, unknown>[]> => {
    const exams = [...(await tx.exams.exams(tenantId, {}))].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LIBRARY_LIMITS.maxSearch);
    const refs = new Map<string, { itemId: string; version: number }>();
    for (const e of exams)
      for (const t of (await tx.examDiagnosis.map(tenantId, e.id))?.distractors ?? [])
        if (t.misconception === code) refs.set(`${t.itemId}@${String(t.version)}`, { itemId: t.itemId, version: t.version });
    if (!refs.size) return [];
    const outcomes = new Set((await tx.exams.itemVersions(tenantId, [...refs.values()])).flatMap(v => v.content.outcomes));
    if (!outcomes.size) return [];
    const plans = await tx.library.items(tenantId, {
      kind: 'lesson_plan',
      published: true,
      archived: false,
      limit: LIBRARY_LIMITS.maxSearch,
    });
    const names = new Map((await tx.school.units(tenantId, { archived: true })).map(u => [u.id, u.name]));
    const out: Record<string, unknown>[] = [];
    for (const it of plans) {
      if (out.length >= limit || it.publishedVersion === null) continue;
      const v = await tx.library.version(tenantId, it.id, it.publishedVersion);
      if (v?.content.kind === 'lesson_plan' && v.content.plan.outcomes.some(o => outcomes.has(o)))
        out.push(itemView(it, it.unitId !== null && names.has(it.unitId) ? { unitName: names.get(it.unitId) } : {}));
    }
    return out;
  };

  bus.handle(
    'library.search',
    async (
      input: {
        tenantId: string;
        unitId?: string;
        classId?: string;
        q?: string;
        kind?: LibraryItem['kind'];
        subject?: string;
        mine?: boolean;
        archived?: boolean;
        misconception?: string;
        cursor?: string;
        limit?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'library.search', input.tenantId, false);
        if (!g.ok) return g;
        if (input.misconception !== undefined)
          return ok({ data: { items: await plansFor(tx, input.tenantId, input.misconception, input.limit ?? 50) } });
        let from: string | null = null;
        let reach: (string | null)[] | undefined;
        if (input.classId !== undefined) {
          const space = await tx.classroom.space(input.classId);
          if (space?.tenantId !== input.tenantId) return err(notFound('class', input.classId));
          from = (await unitForClass(tx, input.tenantId, input.classId))?.id ?? null;
          reach = from !== null ? reachOf(await tx.school.ancestors(input.tenantId, from)) : [null];
        } else if (input.unitId !== undefined) {
          const above = await tx.school.ancestors(input.tenantId, input.unitId);
          if (!above.length) return err(notFound('unit', input.unitId));
          from = input.unitId;
          reach = reachOf(above);
        }
        let after: { updatedAt: number; id: string } | undefined;
        if (input.cursor !== undefined) {
          const [at, id, ...rest] = input.cursor.split('|');
          const updatedAt = Number(at);
          if (!id || rest.length || !Number.isSafeInteger(updatedAt)) return err(libraryRule('source_unknown', { field: 'cursor' }));
          after = { updatedAt, id };
        }
        const limit = input.limit ?? 50;
        const mine = input.mine === true;
        const items = await tx.library.items(input.tenantId, {
          ...(reach ? { unitIds: reach } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.subject !== undefined ? { subject: input.subject } : {}),
          ...(input.q !== undefined ? { q: input.q.trim() } : {}),
          published: !mine,
          archived: mine && input.archived === true,
          ...(mine ? { createdBy: ctx.principal.id } : {}),
          ...(after ? { after } : {}),
          limit: limit + 1,
        });
        const page = items.slice(0, limit);
        const names = new Map((await tx.school.units(input.tenantId, { archived: true })).map(u => [u.id, u.name]));
        const last = page[page.length - 1];
        return ok({
          data: {
            items: page.map(i =>
              itemView(i, {
                ...(i.unitId !== null && names.has(i.unitId) ? { unitName: names.get(i.unitId) } : {}),
                ...(reach ? { inherited: i.unitId !== from } : {}),
              }),
            ),
            ...(items.length > limit && last ? { next: `${String(last.updatedAt)}|${last.id}` } : {}),
          },
        });
      }),
  );

  bus.handle('library.get_item', async (input: { tenantId: string; itemId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'library.get_item', input.tenantId, false);
      if (!g.ok) return g;
      const item = await itemOf(tx, input.tenantId, input.itemId);
      if (!item.ok) return item;
      const i = item.value;
      const [versions, path, may] = await Promise.all([
        tx.library.versions(i.tenantId, i.id),
        pathOf(tx, i.tenantId, i.unitId),
        mayApprove(tx, ctx.principal.id, i.tenantId, i.unitId),
      ]);
      const published = versions.find(v => v.status === 'published');
      return ok({
        data: {
          item: itemView(i, published ? { counts: contentCounts(published.content) } : {}),
          versions: versions.map(v => versionView(v)),
          path,
          mayApprove: may,
        },
      });
    }),
  );

  bus.handle('library.list_reviews', async (input: { tenantId: string; limit?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'library.list_reviews', input.tenantId, false);
      if (!g.ok) return g;
      const me = ctx.principal.id;
      const limit = input.limit ?? 50;
      const waiting = await tx.library.versionsWith(input.tenantId, ['submitted', 'approved'], 500);
      const may = new Map<string | null, boolean>();
      const reviews: Record<string, unknown>[] = [];
      for (const v of waiting) {
        if (reviews.length >= limit) break;
        if (!may.has(v.unitId)) may.set(v.unitId, await mayApprove(tx, me, input.tenantId, v.unitId));
        const approver = may.get(v.unitId) === true;
        const mine = v.status === 'submitted' ? approver && v.madeBy !== me : approver || v.madeBy === me;
        if (!mine) continue;
        const i = await tx.library.item(input.tenantId, v.itemId);
        if (i) reviews.push({ item: itemView(i), version: versionView(v) });
      }
      return ok({ data: { reviews } });
    }),
  );

  bus.handle(
    'library.use_item',
    async (input: { tenantId: string; itemId: string; version?: number; classId: string; dueAt?: string }, ctx) => {
      const op = 'library.use_item';
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const item = await itemOf(tx, input.tenantId, input.itemId);
        if (!item.ok) return item;
        const i = item.value;
        if (i.status !== 'active') return refuse(tx, ctx, i.tenantId, op, i.id, 'item_archived');
        if (i.kind === 'course') return refuse(tx, ctx, i.tenantId, op, i.id, 'use_copy');
        const n = input.version ?? i.publishedVersion;
        if (n === null) return refuse(tx, ctx, i.tenantId, op, i.id, 'not_published');
        const found = await versionOf(tx, i.tenantId, i.id, n);
        if (!found.ok) return found;
        if (found.value.status !== 'published') return refuse(tx, ctx, i.tenantId, op, i.id, 'not_published');
        const space = await ownClass(tx, ctx, g.value, op, i.tenantId, input.classId);
        if (!space.ok) return space;
        const c = found.value.content;
        const now = d.now();
        let made: Record<string, unknown>;
        if (c.kind === 'lesson_plan') {
          if (!(await featureOn(tx, i.tenantId, 'plan'))) return refuse(tx, ctx, i.tenantId, op, i.id, 'plan_switched_off');
          const p = newPlan(i.tenantId, input.classId, c.plan, person, now);
          await tx.plans.createPlan(p);
          made = { planId: p.id };
        } else if (c.kind === 'assignment') {
          if (input.dueAt === undefined) return refuse(tx, ctx, i.tenantId, op, i.id, 'due_required');
          const due = Date.parse(input.dueAt);
          if (!(due > now)) return refuse(tx, ctx, i.tenantId, op, i.id, 'due_in_past');
          made = { assignmentId: (await makeAssignment(tx, i.tenantId, input.classId, c.assignment, due, person)).id };
        } else if (c.kind === 'roadmap') {
          made = { roadmapId: c.roadmap.roadmapId, attached: await attach(tx, i.tenantId, input.classId, c.roadmap, person) };
        } else return refuse(tx, ctx, i.tenantId, op, i.id, 'use_copy');
        await audited(tx, ctx, now, i.tenantId, op, i.id, [input.classId, String(n)]);
        const events = await emit(
          tx,
          event(ctx, 'library', 'LibraryItemUsed', i.id, i.tenantId, { itemId: i.id, version: n, classId: input.classId, ...made }),
        );
        return ok({ data: { itemId: i.id, version: n, classId: input.classId, ...made }, events });
      });
    },
  );

  /* ---------- a course into a new term ---------- */

  interface CopyInput {
    tenantId: string;
    fromClassId?: string;
    fromTermId?: string;
    itemId?: string;
    version?: number;
    toClassId: string;
    toTermId: string;
    /** only these parts of the course (the copy's checklist); absent: all of them */
    parts?: readonly CopyPart[];
  }
  interface CopyPlan {
    readonly source: CopySource;
    readonly course: CourseBody;
    readonly fromTerm: CalendarPeriod | null;
    readonly toTerm: CalendarPeriod;
    readonly timeZone: string;
    readonly moved: readonly { readonly body: AssignmentBody; readonly from: string | null; readonly to: MovedDue }[];
    readonly attached: ReadonlySet<string>;
    readonly copiedBefore: boolean;
  }
  /** everything a copy needs, read and checked: the source's course, the target class's term, each due time moved */
  const planCopy = async (tx: TenancyTx, ctx: CallContext, g: Gate, op: string, input: CopyInput): Promise<Result<CopyPlan>> => {
    const tenantId = g.tenant.id;
    const fromClass = input.fromClassId !== undefined;
    if (fromClass === (input.itemId !== undefined)) return err(libraryRule('source_unknown'));
    if (input.fromClassId === input.toClassId) return refuse(tx, ctx, tenantId, op, input.toClassId, 'same_class');
    const target = await ownClass(tx, ctx, g, op, tenantId, input.toClassId);
    if (!target.ok) return target;
    let source: CopySource;
    let course: CourseBody;
    let fromTerm: CalendarPeriod | null = null;
    if (fromClass) {
      const classId = input.fromClassId as string;
      const c = await ownClass(tx, ctx, g, op, tenantId, classId);
      if (!c.ok) return c;
      const r = await courseOfClass(tx, g.tenant, classId, input.fromTermId);
      if (!r.ok) return refuse(tx, ctx, tenantId, op, classId, (r.error.params['rule'] as LibraryRule | undefined) ?? 'source_unknown');
      course = r.value.course;
      fromTerm = r.value.term;
      source = { kind: 'class', classId, termId: fromTerm?.id ?? null };
    } else {
      const item = await itemOf(tx, tenantId, input.itemId as string);
      if (!item.ok) return item;
      const i = item.value;
      if (i.kind !== 'course') return refuse(tx, ctx, tenantId, op, i.id, 'kind_mismatch');
      if (i.status !== 'active') return refuse(tx, ctx, tenantId, op, i.id, 'item_archived');
      const n = input.version ?? i.publishedVersion;
      if (n === null) return refuse(tx, ctx, tenantId, op, i.id, 'not_published');
      const v = await versionOf(tx, tenantId, i.id, n);
      if (!v.ok) return v;
      if (v.value.status !== 'published' || v.value.content.kind !== 'course') return refuse(tx, ctx, tenantId, op, i.id, 'not_published');
      course = v.value.content.course;
      source = { kind: 'library', itemId: i.id, version: n };
    }
    if (input.parts) {
      const bring = new Set(input.parts);
      course = {
        ...course,
        plans: bring.has('plans') ? course.plans : [],
        roadmaps: bring.has('roadmaps') ? course.roadmaps : [],
        assignments: bring.has('assignments') ? course.assignments : [],
      };
    }
    if (course.plans.length && !(await featureOn(tx, tenantId, 'plan'))) return refuse(tx, ctx, tenantId, op, null, 'plan_switched_off');
    const cal = await calendarOf(tx, g.tenant, input.toClassId);
    const term = findTerm(cal.periods, input.toTermId);
    if (!term.ok) return refuse(tx, ctx, tenantId, op, input.toTermId, term.error.params['rule'] as LibraryRule);
    const toTerm = term.value;
    const fromStart = fromTerm?.startsOn ?? null;
    const moved = course.assignments.map(body => {
      // a due day the source never had (a lone assignment of an old template) falls on the term's last school day
      const due = body.due ?? { day: Number.MAX_SAFE_INTEGER, minute: 23 * 60 + 59 };
      return {
        body,
        from: fromStart !== null && body.due ? addDaysTo(fromStart, body.due.day) : null,
        to: moveDue(due, toTerm, cal.periods, cal.schoolDays, cal.timeZone),
      };
    });
    const [roadmaps, copies] = await Promise.all([tx.classroom.roadmaps(input.toClassId), tx.library.copies(tenantId, input.toClassId)]);
    const key = copySourceKey(source);
    return ok({
      source,
      course,
      fromTerm,
      toTerm,
      timeZone: cal.timeZone,
      moved,
      attached: new Set(roadmaps.map(r => r.roadmapId)),
      copiedBefore: copies.some(c => copySourceKey(c.source) === key && c.toTermId === toTerm.id),
    });
  };

  bus.handle('plan.preview_copy', async (input: CopyInput, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'plan.preview_copy';
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if (!g.ok) return g;
      const p = await planCopy(tx, ctx, g.value, op, input);
      if (!p.ok) return p;
      const c = p.value;
      return ok({
        data: {
          toClassId: input.toClassId,
          toTerm: termView(c.toTerm),
          ...(c.fromTerm ? { fromTerm: termView(c.fromTerm) } : {}),
          timeZone: c.timeZone,
          plans: c.course.plans.map(x => ({ title: x.title, minutes: x.minutes })),
          roadmaps: c.course.roadmaps.map(r => ({ roadmapId: r.roadmapId, title: r.title, attached: c.attached.has(r.roadmapId) })),
          assignments: c.moved.map(m => movedView(m.body.title, m.from, m.to)),
          rubrics: c.course.assignments.filter(a => a.rubric?.length).length,
          never: [...NEVER_COPIED],
          learners: 0,
          copiedBefore: c.copiedBefore,
        },
      });
    }),
  );

  bus.handle('plan.copy_course_to_term', async (input: CopyInput, ctx) => {
    const op = 'plan.copy_course_to_term';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const p = await planCopy(tx, ctx, g.value, op, input);
      if (!p.ok) return p;
      const c = p.value;
      if (c.copiedBefore) return refuse(tx, ctx, input.tenantId, op, input.toClassId, 'already_copied');
      const now = d.now();
      const plans: string[] = [];
      for (const body of c.course.plans) {
        const plan = newPlan(input.tenantId, input.toClassId, body, person, now);
        await tx.plans.createPlan(plan);
        plans.push(plan.id);
      }
      const assignments: string[] = [];
      let rubrics = 0;
      for (const m of c.moved) {
        const a = await makeAssignment(tx, input.tenantId, input.toClassId, m.body, m.to.at, person);
        assignments.push(a.id);
        if (a.rubric) rubrics++;
      }
      const roadmaps: string[] = [];
      for (const r of c.course.roadmaps) if (await attach(tx, input.tenantId, input.toClassId, r, person)) roadmaps.push(r.roadmapId);
      const copy: CourseCopy = {
        id: safeId('cc_', d.newId()),
        tenantId: input.tenantId,
        source: c.source,
        toClassId: input.toClassId,
        toTermId: c.toTerm.id,
        made: { plans, assignments, roadmaps, rubrics },
        copiedBy: person,
        copiedAt: now,
      };
      // a copy made meanwhile by another call: everything of this one is rolled back with the throw
      if (!(await tx.library.addCopy(copy))) throw libraryRule('already_copied');
      await audited(tx, ctx, now, input.tenantId, op, input.toClassId, [copySourceKey(c.source), c.toTerm.id]);
      const events = await emit(
        tx,
        event(ctx, 'plan', 'CourseCopied', copy.id, input.tenantId, {
          copyId: copy.id,
          toClassId: copy.toClassId,
          toTermId: copy.toTermId,
          ...(c.source.kind === 'class' ? { fromClassId: c.source.classId } : { itemId: c.source.itemId, version: c.source.version }),
          plans: plans.length,
          assignments: assignments.length,
          roadmaps: roadmaps.length,
        }),
      );
      return ok({
        data: {
          copyId: copy.id,
          toClassId: copy.toClassId,
          toTermId: copy.toTermId,
          plans,
          assignments,
          roadmaps,
          rubrics,
          moved: c.moved.map(m => movedView(m.body.title, m.from, m.to)),
          never: [...NEVER_COPIED],
          learners: 0,
        },
        events,
      });
    });
  });
}

/** the day n days after a day (a source's due day, for the preview) */
const addDaysTo = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
