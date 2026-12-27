/**
 * A school's structure on the operation bus (plan S1-HIER, docs/adr/075, 076): the unit tree (org.get_tree, get_unit,
 * create_unit, move_unit, archive_unit), the academic calendar (org.get_calendar, define_calendar, open_term,
 * close_term), branding and the tenant's own domain (platform.get_branding, set_branding, verify_domain), rooms and
 * reservations (org.add_resource, list_resources, find_free_resource, list_reservations, reserve_resource,
 * cancel_reservation) and a class's co-teachers and assistants (class.add_coteacher, add_assistant, list_staff). Every
 * call runs as the signed-in person in one unit of work, so row-level security applies and a change commits with its
 * event (ADR 013) and its audit entry.
 *
 *  · Who: authorize() with the action of OPERATION_ACTIONS, in the unit the change is about — a new unit's parent, the
 *    unit itself (and a move's new parent too), the calendar's unit, the room's unit, the class's unit — so a role given
 *    there or above allows it, a role given below or beside never does. A tenant the caller does not belong to answers
 *    as not found. A refusal is audited.
 *  · The tenant's switch `school` (docs/adr/016): off, every one of these is refused with the reason switched_off; the
 *    data stays.
 *  · Nobody writes in their own name while their data in the tenant is being erased (rule erasing).
 *  · A refusal by a rule of the tree, the calendar, the branding or the rooms is input.constraint with params.rule (one
 *    of SCHOOL_RULES; its words in i18n/inst-school, inst.school.problem.<rule>).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';
import {
  DEFAULT_SCHOOL_DAYS,
  LOGO_BUCKET,
  SCHOOL_LIMITS,
  domainRecordName,
  domainRecordValue,
  type Branding,
  type CalendarPeriod,
  type ClassStaff,
  type ClassStaffRole,
  type CustomRole,
  type OrgUnit,
  type Reservation,
  type Resource,
  type ResourceKind,
  type ResourcePlace,
  type SchoolRule,
  type UnitCalendar,
  type UnitKind,
  type UnitRole,
} from '../../../contracts/school.ts';
import type { Action } from '../../../contracts/authz.ts';
import type { Tenant } from '../../../contracts/tenancy.ts';
import type { DnsTxt } from '../../../ports/dns.ts';
import type { ResourceQuery } from '../../../ports/school.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check, unitRoleActions } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { featureOn, switchedOff } from './features.ts';
import { archiveProblem, cleanName, moveProblem, placementProblem, treeOrder } from '../domain/tree.ts';
import {
  addDays,
  cleanSchoolDays,
  dayStatus,
  daysBetween,
  isDay,
  localDay,
  periodProblem,
  suggestColour,
  type PeriodInput,
} from '../domain/calendar.ts';
import type { FileStore } from '../../../ports/files.ts';
import { accentContrast, accentPasses, cleanDomain, darkerAccent, domainToken, logoOk } from '../domain/branding.ts';

export interface SchoolDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** random bytes (a domain's token, a period's suggested colour) */
  readonly random: (n: number) => Uint8Array;
  /** the DNS the domain's record is looked up in */
  readonly dns: DnsTxt;
  /** the file store an uploaded logo goes to (platform.upload_logo; null or absent: no upload, an https address only) */
  readonly files?: FileStore | null;
}

const iso = (t: number): string => new Date(t).toISOString();
const LOGO_REF = `vault:${LOGO_BUCKET}/`;
/** the store path of this tenant's uploaded logo (null: not one: an https address, another vault file, another tenant's) */
const uploadedLogo = (tenantId: string, logo: string | null): string | null => {
  if (!logo?.startsWith(LOGO_REF)) return null;
  const path = logo.slice(LOGO_REF.length);
  return path.startsWith(tenantId + '/') && !path.includes('..') ? path : null;
};
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const schoolRule = (r: SchoolRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
/** the longest span of days org.get_calendar lists */
const MAX_DAYS = 62;

export const unitView = (u: OrgUnit, depth?: number): Record<string, unknown> => ({
  id: u.id,
  tenantId: u.tenantId,
  ...(u.parentId !== null ? { parentId: u.parentId } : {}),
  kind: u.kind,
  name: u.name,
  ...(u.code !== null ? { code: u.code } : {}),
  ...(u.classId !== null ? { classId: u.classId } : {}),
  status: u.status,
  ...(depth !== undefined ? { depth } : {}),
  createdAt: iso(u.createdAt),
  ...(u.archivedAt !== null ? { archivedAt: iso(u.archivedAt) } : {}),
  revision: u.revision,
});

export const unitRoleView = (r: UnitRole, custom: ReadonlyMap<string, CustomRole>): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  unitId: r.unitId,
  personId: r.personId,
  role: r.role,
  roleName: custom.get(r.role)?.name ?? r.role,
  actions: unitRoleActions(r.role, custom),
  grantedBy: r.grantedBy,
  grantedAt: iso(r.grantedAt),
  ...(r.revokedAt !== null ? { revokedAt: iso(r.revokedAt) } : {}),
});

const periodView = (p: CalendarPeriod, unitId: string): Record<string, unknown> => ({
  id: p.id,
  unitId: p.unitId,
  kind: p.kind,
  name: p.name,
  startsOn: p.startsOn,
  endsOn: p.endsOn,
  colour: p.colour,
  ...(p.status !== null ? { status: p.status } : {}),
  inherited: p.unitId !== unitId,
});

const brandingView = (b: Branding): Record<string, unknown> => ({
  tenantId: b.tenantId,
  ...(b.logo !== null ? { logo: b.logo } : {}),
  ...(b.accent !== null ? { accent: b.accent, contrast: accentContrast(b.accent) } : {}),
  ...(b.domain !== null ? { domain: b.domain } : {}),
  domainStatus: b.domainStatus,
  ...(b.domain !== null && b.domainToken !== null
    ? { record: { type: 'TXT', name: domainRecordName(b.domain), value: domainRecordValue(b.domainToken) } }
    : {}),
  ...(b.domainVerifiedAt !== null ? { domainVerifiedAt: iso(b.domainVerifiedAt) } : {}),
  keepsOwnTheme: true,
  revision: b.revision,
});

const placeView = (p: ResourcePlace): Record<string, unknown> => ({
  ...(p.campus !== null ? { campus: p.campus } : {}),
  ...(p.building !== null ? { building: p.building } : {}),
  ...(p.floor !== null ? { floor: p.floor } : {}),
  ...(p.plan !== null ? { plan: p.plan } : {}),
  ...(p.x !== null ? { x: p.x } : {}),
  ...(p.y !== null ? { y: p.y } : {}),
});
const resourceView = (r: Resource): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  ...(r.unitId !== null ? { unitId: r.unitId } : {}),
  kind: r.kind,
  name: r.name,
  ...(r.capacity !== null ? { capacity: r.capacity } : {}),
  place: placeView(r.place),
  createdAt: iso(r.createdAt),
});
const reservationView = (r: Reservation): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  resourceId: r.resourceId,
  from: iso(r.startsAt),
  to: iso(r.endsAt),
  title: r.title,
  ...(r.classId !== null ? { classId: r.classId } : {}),
  reservedBy: r.reservedBy,
  reservedAt: iso(r.reservedAt),
  status: r.status,
  ...(r.cancelledAt !== null ? { cancelledAt: iso(r.cancelledAt) } : {}),
});

/** The tenant's time zone: its saved settings', else its country's default. */
async function timeZoneOf(tx: TenancyTx, tenant: Tenant): Promise<string> {
  const s = await tx.org.settings(tenant.id);
  return (s ?? defaultOrgSettings(tenant.id, tenant.country)).timeZone;
}

/**
 * What a unit's calendar is: the periods of its own calendar and of every unit above it, the school days of the nearest
 * calendar that sets them, its own calendar's revision. Other features read a day through `calendarDay`.
 */
export async function effectiveCalendar(
  tx: TenancyTx,
  tenantId: string,
  unitId: string,
): Promise<{ periods: CalendarPeriod[]; schoolDays: readonly number[]; revision: number; own: UnitCalendar | null }> {
  const above = await tx.school.ancestors(tenantId, unitId);
  const cals = await tx.school.calendars(
    tenantId,
    above.map(a => a.unitId),
  );
  const depth = new Map(above.map(a => [a.unitId, a.depth]));
  const nearest = [...cals].sort((a, b) => (depth.get(a.calendar.unitId) ?? 0) - (depth.get(b.calendar.unitId) ?? 0))[0];
  const own = cals.find(c => c.calendar.unitId === unitId)?.calendar ?? null;
  return {
    periods: cals.flatMap(c => c.periods).sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id)),
    schoolDays: nearest?.calendar.schoolDays ?? DEFAULT_SCHOOL_DAYS,
    revision: own?.revision ?? 0,
    own,
  };
}

/** Whether a day is a school day, in a term, a holiday, in an exam period, for a unit (the question other features ask). */
export async function calendarDay(tx: TenancyTx, tenantId: string, unitId: string, day: string): Promise<ReturnType<typeof dayStatus>> {
  const c = await effectiveCalendar(tx, tenantId, unitId);
  return dayStatus(day, c.periods, c.schoolDays);
}

export function handleSchoolOperations(bus: OperationBus, d: SchoolDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/org',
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
  const denied = (tx: TenancyTx, ctx: CallContext, at: number, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, at);
  const random01 = (): number => (d.random(1)[0] ?? 0) / 256;

  /**
   * The gate of every operation here: the caller belongs to the tenant (else not found), the school feature is on (else
   * switched_off), and authorize() allows `action` in the unit (absent: tenant-wide). A writer is not being erased.
   */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    action: Action,
    unitId?: string,
    write = false,
  ): Promise<Result<Tenant>> => {
    const now = d.now();
    const person = ctx.principal.id;
    const member = await check(tx, person, 'tenant.read', { tenantId }, { now }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    const tenant = member.value.tenant as Tenant;
    if (!(await featureOn(tx, tenantId, 'school'))) {
      await denied(tx, ctx, now, tenantId, op, unitId ?? null, 'switched_off');
      return err(switchedOff(op));
    }
    if (action !== 'tenant.read') {
      const allowed = await check(tx, person, action, { tenantId, ...(unitId ? { unitId } : {}) }, { now }, 'unit', ctx.correlationId);
      if (!allowed.ok) return allowed;
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, now, tenantId, op, unitId ?? null, 'erasing');
      return err(schoolRule('erasing'));
    }
    return ok(tenant);
  };
  /** a refusal by a rule: audited, then answered */
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    r: SchoolRule,
    extra = {},
  ) => {
    await denied(tx, ctx, d.now(), tenantId, op, target, r);
    return err(schoolRule(r, extra));
  };
  const customRoles = async (tx: TenancyTx, tenantId: string) => new Map((await tx.school.roles(tenantId)).map(r => [r.id, r]));
  const rootOf = async (tx: TenancyTx, tenantId: string): Promise<OrgUnit | null> =>
    (await tx.school.units(tenantId, { archived: false })).find(u => u.parentId === null) ?? null;

  // ── the unit tree ──────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle('org.get_tree', async (input: { tenantId: string; archived?: boolean }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'org.get_tree', input.tenantId, 'tenant.read');
      if (!g.ok) return g;
      const units = await tx.school.units(input.tenantId, { archived: input.archived === true });
      const root = units.find(u => u.parentId === null);
      return ok({
        data: {
          tenantId: input.tenantId,
          ...(root ? { rootId: root.id } : {}),
          units: treeOrder(units).map(x => unitView(x.unit, x.depth)),
        },
      });
    }),
  );

  bus.handle('org.get_unit', async (input: { tenantId: string; unitId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'org.get_unit', input.tenantId, 'tenant.read');
      if (!g.ok) return g;
      const unit = await tx.school.unit(input.tenantId, input.unitId);
      if (!unit) return err(notFound('unit', input.unitId));
      const above = await tx.school.ancestors(input.tenantId, unit.id);
      const path = (await Promise.all([...above].reverse().map(a => tx.school.unit(input.tenantId, a.unitId)))).filter(
        (u): u is OrgUnit => u !== null,
      );
      const children = (await tx.school.units(input.tenantId, { archived: false })).filter(u => u.parentId === unit.id);
      const custom = await customRoles(tx, input.tenantId);
      const roles = await tx.school.unitRoles(input.tenantId, { unitIds: above.map(a => a.unitId) });
      return ok({
        data: {
          unit: unitView(unit, above.length - 1),
          path: path.map(u => ({ id: u.id, name: u.name, kind: u.kind })),
          children: children.map(u => unitView(u, above.length)),
          roles: roles.filter(r => r.unitId === unit.id).map(r => unitRoleView(r, custom)),
          inherited: roles.filter(r => r.unitId !== unit.id).map(r => unitRoleView(r, custom)),
        },
      });
    }),
  );

  bus.handle(
    'org.create_unit',
    async (input: { tenantId: string; parentId?: string; kind: UnitKind; name: string; code?: string; classId?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const op = 'org.create_unit';
        // the root is a manager's (tenant-wide); any other unit is checked at its parent
        const g = await gate(tx, ctx, op, input.tenantId, 'unit.manage', input.parentId, true);
        if (!g.ok) return g;
        if (g.value.structure !== 'units') return refuse(tx, ctx, input.tenantId, op, null, 'no_units');
        const parent = input.parentId !== undefined ? await tx.school.unit(input.tenantId, input.parentId) : null;
        if (input.parentId !== undefined && !parent) return err(notFound('unit', input.parentId));
        const all = await tx.school.units(input.tenantId, { archived: true });
        const parentDepth = parent ? (await tx.school.ancestors(input.tenantId, parent.id)).length - 1 : 0;
        const no = placementProblem({
          kind: input.kind,
          parent,
          hasRoot: all.some(u => u.parentId === null),
          parentDepth,
          classId: input.classId ?? null,
          units: all.length,
        });
        if (no) return refuse(tx, ctx, input.tenantId, op, input.parentId ?? null, no);
        if (input.classId !== undefined) {
          const c = await tx.classroom.space(input.classId);
          if (!c || c.tenantId !== input.tenantId) return refuse(tx, ctx, input.tenantId, op, input.classId, 'class_unknown');
          if (await tx.school.unitOfClass(input.tenantId, input.classId))
            return refuse(tx, ctx, input.tenantId, op, input.classId, 'class_linked');
        }
        const u: OrgUnit = {
          id: safeId('ou_', d.newId()),
          tenantId: input.tenantId,
          parentId: parent?.id ?? null,
          kind: input.kind,
          name: cleanName(input.name),
          code: input.code !== undefined ? cleanName(input.code) : null,
          classId: input.classId ?? null,
          status: 'active',
          createdBy: person,
          createdAt: now,
          archivedAt: null,
          updatedAt: now,
          revision: 1,
        };
        await tx.school.createUnit(u);
        await audited(tx, ctx, now, u.tenantId, op, u.id, [u.kind]);
        const events = await emit(
          tx,
          event(ctx, 'noema.org.OrgUnitCreated.v1', u.id, u.tenantId, {
            tenantId: u.tenantId,
            unitId: u.id,
            parentId: u.parentId,
            kind: u.kind,
            ...(u.classId ? { classId: u.classId } : {}),
          }),
        );
        return ok({ data: unitView(u, parent ? parentDepth + 1 : 0), events });
      });
    },
  );

  bus.handle('org.move_unit', async (input: { tenantId: string; unitId: string; parentId: string; revision: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const op = 'org.move_unit';
      // the caller manages the unit where it is, and where it goes
      const g = await gate(tx, ctx, op, input.tenantId, 'unit.manage', input.unitId, true);
      if (!g.ok) return g;
      const [u, to] = await Promise.all([tx.school.unit(input.tenantId, input.unitId), tx.school.unit(input.tenantId, input.parentId)]);
      if (!u) return err(notFound('unit', input.unitId));
      if (!to) return err(notFound('unit', input.parentId));
      const there = await check(tx, person, 'unit.manage', { tenantId: input.tenantId, unitId: to.id }, { now }, 'unit', ctx.correlationId);
      if (!there.ok) return there;
      if (u.revision !== input.revision) return err(stale(u.revision));
      const [toAbove, below] = await Promise.all([tx.school.ancestors(input.tenantId, to.id), tx.school.descendants(input.tenantId, u.id)]);
      const no = moveProblem(
        u,
        to,
        toAbove.map(a => a.unitId),
        toAbove.length - 1,
        Math.max(0, ...below.map(b => b.depth)),
      );
      if (no) return refuse(tx, ctx, input.tenantId, op, u.id, no);
      if (u.parentId === to.id) return ok({ data: unitView(u, toAbove.length), noop: true });
      const next: OrgUnit = { ...u, parentId: to.id, updatedAt: now, revision: u.revision + 1 };
      if (!(await tx.school.saveUnit(next, u.revision))) return err(stale(u.revision));
      await audited(tx, ctx, now, u.tenantId, op, u.id);
      const events = await emit(
        tx,
        event(ctx, 'noema.org.OrgUnitMoved.v1', u.id, u.tenantId, { tenantId: u.tenantId, unitId: u.id, from: u.parentId, to: to.id }),
      );
      return ok({ data: unitView(next, toAbove.length), events });
    });
  });

  bus.handle('org.archive_unit', async (input: { tenantId: string; unitId: string; revision: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const op = 'org.archive_unit';
      const g = await gate(tx, ctx, op, input.tenantId, 'unit.manage', input.unitId, true);
      if (!g.ok) return g;
      const u = await tx.school.unit(input.tenantId, input.unitId);
      if (!u) return err(notFound('unit', input.unitId));
      if (u.revision !== input.revision) return err(stale(u.revision));
      const active = (await tx.school.units(input.tenantId, { archived: false })).filter(c => c.parentId === u.id).length;
      const no = archiveProblem(u, active);
      if (no) return refuse(tx, ctx, input.tenantId, op, u.id, no);
      const next: OrgUnit = { ...u, status: 'archived', archivedAt: now, updatedAt: now, revision: u.revision + 1 };
      if (!(await tx.school.saveUnit(next, u.revision))) return err(stale(u.revision));
      await audited(tx, ctx, now, u.tenantId, op, u.id);
      const events = await emit(tx, event(ctx, 'noema.org.OrgUnitArchived.v1', u.id, u.tenantId, { tenantId: u.tenantId, unitId: u.id }));
      return ok({ data: unitView(next), events });
    });
  });

  // ── the academic calendar ──────────────────────────────────────────────────────────────────────────────────────────
  /** a unit's calendar as org.get_calendar and org.define_calendar answer it */
  const calendarOf = async (tx: TenancyTx, tenant: Tenant, unitId: string, range?: { from: string; to: string }) => {
    const c = await effectiveCalendar(tx, tenant.id, unitId);
    const tz = await timeZoneOf(tx, tenant);
    const today = localDay(d.now(), tz);
    // the open term nearest the unit (its own first, then above)
    const above = await tx.school.ancestors(tenant.id, unitId);
    const depth = new Map(above.map(a => [a.unitId, a.depth]));
    const open = c.periods.filter(p => p.status === 'open').sort((a, b) => (depth.get(a.unitId) ?? 0) - (depth.get(b.unitId) ?? 0))[0];
    const days: ReturnType<typeof dayStatus>[] = [];
    if (range) for (let x = range.from; x <= range.to; x = addDays(x, 1)) days.push(dayStatus(x, c.periods, c.schoolDays));
    return {
      tenantId: tenant.id,
      unitId,
      timeZone: tz,
      today,
      schoolDays: [...c.schoolDays],
      revision: c.revision,
      periods: c.periods.map(p => periodView(p, unitId)),
      ...(open ? { currentTerm: open.id } : {}),
      ...(range ? { days } : {}),
    };
  };

  bus.handle('org.get_calendar', async (input: { tenantId: string; unitId?: string; from?: string; to?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'org.get_calendar';
      const g = await gate(tx, ctx, op, input.tenantId, 'tenant.read');
      if (!g.ok) return g;
      const unit = input.unitId !== undefined ? await tx.school.unit(input.tenantId, input.unitId) : await rootOf(tx, input.tenantId);
      if (!unit) return input.unitId !== undefined ? err(notFound('unit', input.unitId)) : err(schoolRule('no_root'));
      let range: { from: string; to: string } | undefined;
      if (input.from !== undefined || input.to !== undefined) {
        const from = input.from ?? input.to ?? '';
        const to = input.to ?? from;
        if (!isDay(from) || !isDay(to) || to < from || daysBetween(from, to) >= MAX_DAYS)
          return err(schoolRule('period_dates', { maxDays: MAX_DAYS }));
        range = { from, to };
      }
      return ok({ data: await calendarOf(tx, g.value, unit.id, range) });
    }),
  );

  bus.handle(
    'org.define_calendar',
    async (input: { tenantId: string; unitId: string; revision: number; schoolDays?: number[]; periods: PeriodInput[] }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const op = 'org.define_calendar';
        const g = await gate(tx, ctx, op, input.tenantId, 'calendar.manage', input.unitId, true);
        if (!g.ok) return g;
        const unit = await tx.school.unit(input.tenantId, input.unitId);
        if (!unit) return err(notFound('unit', input.unitId));
        if (unit.status !== 'active') return refuse(tx, ctx, input.tenantId, op, unit.id, 'unit_archived');
        const was = await tx.school.calendar(input.tenantId, unit.id);
        const revision = was?.calendar.revision ?? 0;
        if (revision !== input.revision) return err(stale(revision));
        const schoolDays = cleanSchoolDays(input.schoolDays ?? was?.calendar.schoolDays ?? DEFAULT_SCHOOL_DAYS);
        if (!schoolDays) return refuse(tx, ctx, input.tenantId, op, unit.id, 'school_days');
        const old = new Map((was?.periods ?? []).map(p => [p.id, p]));
        const used: string[] = input.periods.flatMap(p => (p.colour ? [p.colour.toLowerCase()] : []));
        const periods: CalendarPeriod[] = [];
        for (const [k, p] of input.periods.entries()) {
          const no = periodProblem(p);
          if (no) return refuse(tx, ctx, input.tenantId, op, unit.id, no, { index: k });
          const before = p.id !== undefined ? old.get(p.id) : undefined;
          if (p.id !== undefined && !before) return err(notFound('period', p.id));
          if (before?.status === 'open' && p.kind !== 'term') return refuse(tx, ctx, input.tenantId, op, before.id, 'term_removed_open');
          const colour = p.colour?.toLowerCase() ?? suggestColour(used, random01);
          if (!p.colour) used.push(colour);
          periods.push({
            id: before?.id ?? safeId('cp_', d.newId()),
            tenantId: input.tenantId,
            unitId: unit.id,
            kind: p.kind,
            name: cleanName(p.name),
            startsOn: p.startsOn,
            endsOn: p.endsOn,
            colour,
            status: p.kind === 'term' ? (before?.kind === 'term' ? before.status : 'planned') : null,
          });
        }
        const kept = new Set(periods.map(p => p.id));
        const dropped = [...old.values()].find(p => p.status === 'open' && !kept.has(p.id));
        if (dropped) return refuse(tx, ctx, input.tenantId, op, dropped.id, 'term_removed_open');
        const cal: UnitCalendar = {
          tenantId: input.tenantId,
          unitId: unit.id,
          schoolDays,
          updatedBy: person,
          updatedAt: now,
          revision: revision + 1,
        };
        if (!(await tx.school.saveCalendar(cal, periods, revision))) return err(stale(revision));
        await audited(tx, ctx, now, input.tenantId, op, unit.id);
        const events = await emit(
          tx,
          event(ctx, 'noema.org.CalendarDefined.v1', unit.id, input.tenantId, {
            tenantId: input.tenantId,
            unitId: unit.id,
            revision: cal.revision,
            periods: periods.length,
          }),
        );
        return ok({ data: await calendarOf(tx, g.value, unit.id), events });
      });
    },
  );

  const termStep = (op: 'org.open_term' | 'org.close_term') => {
    bus.handle(op, async (input: { tenantId: string; periodId: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const member = await gate(tx, ctx, op, input.tenantId, 'tenant.read');
        if (!member.ok) return member;
        const p = await tx.school.period(input.tenantId, input.periodId);
        if (!p) return err(notFound('period', input.periodId));
        const g = await gate(tx, ctx, op, input.tenantId, 'calendar.manage', p.unitId, true);
        if (!g.ok) return g;
        if (p.kind !== 'term') return refuse(tx, ctx, input.tenantId, op, p.id, 'not_a_term');
        const opening = op === 'org.open_term';
        if (opening && p.status !== 'planned') return refuse(tx, ctx, input.tenantId, op, p.id, 'term_not_planned');
        if (!opening && p.status !== 'open') return refuse(tx, ctx, input.tenantId, op, p.id, 'term_not_open');
        if (opening) {
          const cal = await tx.school.calendar(input.tenantId, p.unitId);
          const other = cal?.periods.find(x => x.status === 'open' && x.id !== p.id);
          if (other) return refuse(tx, ctx, input.tenantId, op, p.id, 'term_open_elsewhere', { periodId: other.id });
        }
        const to = opening ? 'open' : 'closed';
        if (!(await tx.school.setTermStatus(input.tenantId, p.id, opening ? 'planned' : 'open', to))) return err(stale(0));
        await audited(tx, ctx, now, input.tenantId, op, p.id);
        const events = await emit(
          tx,
          event(ctx, `noema.org.${opening ? 'TermOpened' : 'TermClosed'}.v1`, p.id, input.tenantId, {
            tenantId: input.tenantId,
            unitId: p.unitId,
            periodId: p.id,
          }),
        );
        return ok({ data: periodView({ ...p, status: to }, p.unitId), events });
      });
    });
  };
  termStep('org.open_term');
  termStep('org.close_term');

  // ── branding and the tenant's own domain ───────────────────────────────────────────────────────────────────────────
  const noBranding = (tenantId: string, person: string, now: number): Branding => ({
    tenantId,
    logo: null,
    accent: null,
    domain: null,
    domainStatus: 'none',
    domainToken: null,
    domainVerifiedAt: null,
    updatedBy: person,
    updatedAt: now,
    revision: 0,
  });

  bus.handle('platform.get_branding', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'platform.get_branding', input.tenantId, 'tenant.read');
      if (!g.ok) return g;
      const b = (await tx.school.branding(input.tenantId)) ?? noBranding(input.tenantId, ctx.principal.id, 0);
      const up = uploadedLogo(input.tenantId, b.logo);
      const logoUrl = !b.logo
        ? null
        : up === null
          ? /^https:/.test(b.logo)
            ? b.logo
            : null
          : d.files
            ? await d.files.signDownload(LOGO_BUCKET, up, 86_400)
            : null;
      return ok({ data: { ...brandingView(b), ...(logoUrl ? { logoUrl } : {}) } });
    }),
  );

  bus.handle(
    'platform.set_branding',
    async (
      input: {
        tenantId: string;
        revision: number;
        logo?: string;
        accent?: string;
        domain?: string;
        clear?: ('logo' | 'accent' | 'domain')[];
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const op = 'platform.set_branding';
        const g = await gate(tx, ctx, op, input.tenantId, 'tenant.update', undefined, true);
        if (!g.ok) return g;
        const was = (await tx.school.branding(input.tenantId)) ?? noBranding(input.tenantId, person, now);
        if (was.revision !== input.revision) return err(stale(was.revision));
        const clear = new Set(input.clear ?? []);
        if (input.logo !== undefined && !logoOk(input.logo)) return refuse(tx, ctx, input.tenantId, op, null, 'logo');
        // an uploaded logo (platform.upload_logo): this tenant's, and arrived in the store
        if (input.logo !== undefined && input.logo.startsWith(`${LOGO_REF}${input.tenantId}/`)) {
          const path = uploadedLogo(input.tenantId, input.logo);
          if (path === null || !d.files || !(await d.files.info(LOGO_BUCKET, path)))
            return refuse(tx, ctx, input.tenantId, op, null, 'logo');
        }
        let accent = clear.has('accent') ? null : was.accent;
        if (input.accent !== undefined) {
          const a = input.accent.toLowerCase();
          if (!accentPasses(a))
            return refuse(tx, ctx, input.tenantId, op, null, 'contrast', {
              ratio: accentContrast(a).withWhiteText,
              min: SCHOOL_LIMITS.minContrast,
              suggestion: darkerAccent(a),
            });
          accent = a;
        }
        let next: Branding = { ...was, logo: clear.has('logo') ? null : (input.logo ?? was.logo), accent };
        if (clear.has('domain')) next = { ...next, domain: null, domainStatus: 'none', domainToken: null, domainVerifiedAt: null };
        if (input.domain !== undefined) {
          const dom = cleanDomain(input.domain);
          if (!dom) return refuse(tx, ctx, input.tenantId, op, null, 'domain');
          if (dom !== was.domain)
            next = { ...next, domain: dom, domainStatus: 'pending', domainToken: domainToken(d.random(24)), domainVerifiedAt: null };
        }
        const fields = (['logo', 'accent', 'domain'] as const).filter(f => next[f] !== was[f]);
        if (!fields.length) return ok({ data: brandingView(was), noop: true });
        next = { ...next, updatedBy: person, updatedAt: now, revision: was.revision + 1 };
        if (!(await tx.school.saveBranding(next, was.revision))) return err(stale(was.revision));
        await audited(tx, ctx, now, input.tenantId, op, input.tenantId, fields);
        const events = await emit(
          tx,
          event(ctx, 'noema.platform.BrandingChanged.v1', input.tenantId, input.tenantId, {
            tenantId: input.tenantId,
            revision: next.revision,
            fields,
          }),
        );
        return ok({ data: brandingView(next), events });
      });
    },
  );

  // phase-4 review S3-19: a logo uploaded as a picture, beside an https address
  bus.handle('platform.upload_logo', async (input: { tenantId: string; mime: string; size: number }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const op = 'platform.upload_logo';
      const g = await gate(tx, ctx, op, input.tenantId, 'tenant.update', undefined, true);
      if (!g.ok) return g;
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[input.mime];
      if (!d.files || !ext || input.size > SCHOOL_LIMITS.maxLogoBytes) return refuse(tx, ctx, input.tenantId, op, null, 'logo');
      const now = d.now();
      const path = `${input.tenantId}/${safeId('logo_', d.newId())}.${ext}`;
      const upload = await d.files.signUpload(LOGO_BUCKET, path, now);
      // its file goes unless the branding shows it; at most SCHOOL_LIMITS.logoUploadsPerDay wait (phase-4 review S1-R2-10)
      if (!(await tx.school.logoUploaded(input.tenantId, path, upload.expiresAt)))
        return refuse(tx, ctx, input.tenantId, op, null, 'too_many_uploads', { max: SCHOOL_LIMITS.logoUploadsPerDay });
      await audited(tx, ctx, now, input.tenantId, op, input.tenantId);
      const events = await emit(
        tx,
        event(ctx, 'noema.platform.LogoUploadStarted.v1', input.tenantId, input.tenantId, {
          tenantId: input.tenantId,
          logo: LOGO_REF + path,
        }),
      );
      return ok({
        data: {
          logo: LOGO_REF + path,
          upload: { ...upload, expiresAt: iso(upload.expiresAt) },
        },
        events,
      });
    });
  });

  bus.handle('platform.verify_domain', async (input: { tenantId: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const op = 'platform.verify_domain';
      const g = await gate(tx, ctx, op, input.tenantId, 'tenant.update', undefined, true);
      if (!g.ok) return g;
      const b = await tx.school.branding(input.tenantId);
      if (!b?.domain || !b.domainToken) return refuse(tx, ctx, input.tenantId, op, null, 'no_domain');
      if (b.domainStatus === 'verified') return ok({ data: brandingView(b), noop: true });
      if (await tx.school.domainTaken(input.tenantId, b.domain)) return refuse(tx, ctx, input.tenantId, op, null, 'domain_taken');
      const records = await d.dns.txt(domainRecordName(b.domain));
      if (!records.includes(domainRecordValue(b.domainToken)))
        return refuse(tx, ctx, input.tenantId, op, null, 'domain_unverified', { record: domainRecordName(b.domain) });
      const now = d.now();
      const next: Branding = {
        ...b,
        domainStatus: 'verified',
        domainVerifiedAt: now,
        updatedBy: person,
        updatedAt: now,
        revision: b.revision + 1,
      };
      if (!(await tx.school.saveBranding(next, b.revision))) return err(stale(b.revision));
      await audited(tx, ctx, now, input.tenantId, op, input.tenantId);
      const events = await emit(
        tx,
        event(ctx, 'noema.platform.DomainVerified.v1', input.tenantId, input.tenantId, {
          tenantId: input.tenantId,
          revision: next.revision,
        }),
      );
      return ok({ data: brandingView(next), events });
    });
  });

  // ── rooms and reservations ─────────────────────────────────────────────────────────────────────────────────────────
  const spanOf = (from: string, to: string, max: number): { from: number; to: number } | null => {
    const a = Date.parse(from);
    const b = Date.parse(to);
    return Number.isFinite(a) && Number.isFinite(b) && b > a && b - a <= max ? { from: a, to: b } : null;
  };

  bus.handle(
    'org.add_resource',
    async (
      input: {
        tenantId: string;
        unitId?: string;
        kind: ResourceKind;
        name: string;
        capacity?: number;
        place?: { campus?: string; building?: string; floor?: string; plan?: string; x?: number; y?: number };
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const op = 'org.add_resource';
        const g = await gate(tx, ctx, op, input.tenantId, 'resource.manage', input.unitId, true);
        if (!g.ok) return g;
        if (input.unitId !== undefined) {
          const u = await tx.school.unit(input.tenantId, input.unitId);
          if (!u) return err(notFound('unit', input.unitId));
          if (u.status !== 'active') return refuse(tx, ctx, input.tenantId, op, u.id, 'unit_archived');
        }
        const pl = input.place ?? {};
        if ((pl.x === undefined) !== (pl.y === undefined) || (pl.x !== undefined && pl.plan === undefined))
          return refuse(tx, ctx, input.tenantId, op, null, 'place');
        const r: Resource = {
          id: safeId('rs_', d.newId()),
          tenantId: input.tenantId,
          unitId: input.unitId ?? null,
          kind: input.kind,
          name: cleanName(input.name),
          capacity: input.capacity ?? null,
          place: {
            campus: pl.campus !== undefined ? cleanName(pl.campus) : null,
            building: pl.building !== undefined ? cleanName(pl.building) : null,
            floor: pl.floor !== undefined ? cleanName(pl.floor) : null,
            plan: pl.plan ?? null,
            x: pl.x ?? null,
            y: pl.y ?? null,
          },
          createdBy: person,
          createdAt: now,
        };
        await tx.school.addResource(r);
        await audited(tx, ctx, now, r.tenantId, op, r.id);
        const events = await emit(
          tx,
          event(ctx, 'noema.org.ResourceAdded.v1', r.id, r.tenantId, {
            tenantId: r.tenantId,
            resourceId: r.id,
            unitId: r.unitId,
            kind: r.kind,
          }),
        );
        return ok({ data: resourceView(r), events });
      });
    },
  );

  const queryOf = (input: {
    unitId?: string;
    kind?: ResourceKind;
    campus?: string;
    building?: string;
    minCapacity?: number;
  }): ResourceQuery => ({
    ...(input.unitId !== undefined ? { unitIds: [input.unitId, null] } : {}),
    ...(input.kind !== undefined ? { kind: input.kind } : {}),
    ...(input.campus !== undefined ? { campus: cleanName(input.campus) } : {}),
    ...(input.building !== undefined ? { building: cleanName(input.building) } : {}),
    ...(input.minCapacity !== undefined ? { minCapacity: input.minCapacity } : {}),
  });

  bus.handle(
    'org.list_resources',
    async (input: { tenantId: string; unitId?: string; kind?: ResourceKind; campus?: string; building?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'org.list_resources', input.tenantId, 'tenant.read');
        if (!g.ok) return g;
        const list = await tx.school.resources(input.tenantId, queryOf(input));
        const plans = new Map<string, Record<string, string>>();
        for (const r of list)
          if (r.place.plan !== null)
            plans.set([r.place.campus, r.place.building, r.place.floor, r.place.plan].join('\u0000'), {
              ...(r.place.campus !== null ? { campus: r.place.campus } : {}),
              ...(r.place.building !== null ? { building: r.place.building } : {}),
              ...(r.place.floor !== null ? { floor: r.place.floor } : {}),
              plan: r.place.plan,
            });
        return ok({ data: { resources: list.map(resourceView), plans: [...plans.values()] } });
      }),
  );

  bus.handle(
    'org.find_free_resource',
    async (
      input: {
        tenantId: string;
        from: string;
        to: string;
        unitId?: string;
        kind?: ResourceKind;
        campus?: string;
        building?: string;
        minCapacity?: number;
      },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'org.find_free_resource', input.tenantId, 'tenant.read');
        if (!g.ok) return g;
        const span = spanOf(input.from, input.to, SCHOOL_LIMITS.maxWindowMs);
        if (!span) return err(schoolRule('reservation_span'));
        const free = await tx.school.freeResources(input.tenantId, queryOf(input), span.from, span.to);
        return ok({ data: { resources: free.map(resourceView) } });
      }),
  );

  bus.handle('org.list_reservations', async (input: { tenantId: string; resourceIds: string[]; from: string; to: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'org.list_reservations', input.tenantId, 'tenant.read');
      if (!g.ok) return g;
      const span = spanOf(input.from, input.to, SCHOOL_LIMITS.maxWindowMs);
      if (!span) return err(schoolRule('reservation_span'));
      const list = await tx.school.reservations(input.tenantId, [...new Set(input.resourceIds)], span.from, span.to);
      return ok({ data: { reservations: list.map(reservationView) } });
    }),
  );

  bus.handle(
    'org.reserve_resource',
    async (input: { tenantId: string; resourceId: string; from: string; to: string; title: string; classId?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const op = 'org.reserve_resource';
        const member = await gate(tx, ctx, op, input.tenantId, 'tenant.read');
        if (!member.ok) return member;
        const res = await tx.school.resource(input.tenantId, input.resourceId);
        if (!res) return err(notFound('resource', input.resourceId));
        const g = await gate(tx, ctx, op, input.tenantId, 'resource.reserve', res.unitId ?? undefined, true);
        if (!g.ok) return g;
        const span = spanOf(input.from, input.to, SCHOOL_LIMITS.maxReservationMs);
        if (!span) return refuse(tx, ctx, input.tenantId, op, res.id, 'reservation_span');
        if (span.from < now) return refuse(tx, ctx, input.tenantId, op, res.id, 'reservation_past');
        if (input.classId !== undefined) {
          const c = await tx.classroom.space(input.classId);
          if (!c || c.tenantId !== input.tenantId) return err(notFound('class', input.classId));
        }
        const r: Reservation = {
          id: safeId('rv_', d.newId()),
          tenantId: input.tenantId,
          resourceId: res.id,
          startsAt: span.from,
          endsAt: span.to,
          title: cleanName(input.title),
          classId: input.classId ?? null,
          reservedBy: person,
          reservedAt: now,
          status: 'active',
          cancelledBy: null,
          cancelledAt: null,
        };
        if (!(await tx.school.reserve(r))) {
          const clash = (await tx.school.reservations(input.tenantId, [res.id], span.from, span.to))[0];
          return refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            res.id,
            'double_booking',
            clash ? { reservationId: clash.id, from: iso(clash.startsAt), to: iso(clash.endsAt) } : {},
          );
        }
        await audited(tx, ctx, now, r.tenantId, op, r.id);
        const events = await emit(
          tx,
          event(ctx, 'noema.org.ResourceReserved.v1', r.id, r.tenantId, {
            tenantId: r.tenantId,
            resourceId: r.resourceId,
            reservationId: r.id,
          }),
        );
        return ok({ data: reservationView(r), events });
      });
    },
  );

  bus.handle('org.cancel_reservation', async (input: { tenantId: string; reservationId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const op = 'org.cancel_reservation';
      const member = await gate(tx, ctx, op, input.tenantId, 'tenant.read', undefined, true);
      if (!member.ok) return member;
      const r = await tx.school.reservation(input.tenantId, input.reservationId);
      if (!r) return err(notFound('reservation', input.reservationId));
      if (r.status === 'cancelled') return ok({ data: reservationView(r), noop: true });
      if (r.reservedBy !== person) {
        const res = await tx.school.resource(input.tenantId, r.resourceId);
        const g = await gate(tx, ctx, op, input.tenantId, 'resource.manage', res?.unitId ?? undefined);
        if (!g.ok) return g;
      }
      const next = await tx.school.cancelReservation(input.tenantId, r.id, person, now);
      if (!next) return err(notFound('reservation', r.id));
      await audited(tx, ctx, now, r.tenantId, op, r.id);
      const events = await emit(
        tx,
        event(ctx, 'noema.org.ReservationCancelled.v1', r.id, r.tenantId, {
          tenantId: r.tenantId,
          resourceId: r.resourceId,
          reservationId: r.id,
        }),
      );
      return ok({ data: reservationView(next), events });
    });
  });

  // ── a class's staff ────────────────────────────────────────────────────────────────────────────────────────────────
  const staffView = (s: Pick<ClassStaff, 'personId' | 'role' | 'addedAt'>): Record<string, unknown> => ({
    personId: s.personId,
    role: s.role,
    since: iso(s.addedAt),
  });
  const addStaff = (op: 'class.add_coteacher' | 'class.add_assistant', role: ClassStaffRole, type: string) => {
    bus.handle(op, async (input: { tenantId: string; classId: string; personId: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const member = await gate(tx, ctx, op, input.tenantId, 'tenant.read', undefined, true);
        if (!member.ok) return member;
        // its teachers add staff; otherwise a manager, or a role in the class's unit that allows class.staff (which reaches
        // the class through its unit, even one the person does not see as a member)
        const seen = await tx.classroom.space(input.classId);
        const unit = await tx.school.unitOfClass(input.tenantId, input.classId);
        if ((!seen || seen.tenantId !== input.tenantId) && !unit) return err(notFound('class', input.classId));
        const teaches = seen?.tenantId === input.tenantId && (await tx.classroom.standing(input.tenantId, seen.id)).teacher;
        if (!teaches) {
          const g = await gate(tx, ctx, op, input.tenantId, 'class.staff', unit?.id);
          if (!g.ok) return g;
        }
        const c = { id: input.classId };
        const target = await tx.tenancy.member(input.tenantId, input.personId);
        const fits = role === 'coteacher' ? ['teacher', 'admin', 'owner'] : ['teacher', 'staff', 'admin', 'owner'];
        if (target && (target.status !== 'active' || !target.roles.some(r => fits.includes(r))))
          return refuse(tx, ctx, input.tenantId, op, c.id, 'staff_not_member');
        const kept = await tx.school.addClassStaff({
          tenantId: input.tenantId,
          classId: c.id,
          personId: input.personId,
          role,
          addedBy: person,
          addedAt: now,
        });
        if (!kept.added) {
          if (kept.staff.role !== role) return refuse(tx, ctx, input.tenantId, op, c.id, 'staff_role', { role: kept.staff.role });
          return ok({ data: staffView(kept.staff), noop: true });
        }
        await audited(tx, ctx, now, input.tenantId, op, c.id);
        const events = await emit(
          tx,
          event(ctx, type, c.id, input.tenantId, { tenantId: input.tenantId, classId: c.id, personId: input.personId }),
        );
        return ok({ data: staffView(kept.staff), events });
      });
    });
  };
  addStaff('class.add_coteacher', 'coteacher', 'noema.class.CoteacherAdded.v1');
  addStaff('class.add_assistant', 'assistant', 'noema.class.AssistantAdded.v1');

  bus.handle('class.list_staff', async (input: { tenantId: string; classId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'class.list_staff', input.tenantId, 'tenant.read');
      if (!g.ok) return g;
      const c = await tx.classroom.space(input.classId);
      if (!c || c.tenantId !== input.tenantId) return err(notFound('class', input.classId));
      const [members, staff] = await Promise.all([tx.classroom.members(c.id), tx.school.classStaff(input.tenantId, c.id)]);
      const out: Record<string, unknown>[] = [{ personId: c.createdBy, role: 'maker', since: iso(c.createdAt) }];
      const seen = new Set([c.createdBy]);
      for (const e of members)
        if (e.role === 'teacher' && e.until === null && !seen.has(e.personId)) {
          seen.add(e.personId);
          out.push({ personId: e.personId, role: 'teacher', since: iso(e.from) });
        }
      for (const s of [...staff].sort((a, b) => (a.role === b.role ? 0 : a.role === 'coteacher' ? -1 : 1)))
        if (!seen.has(s.personId)) {
          seen.add(s.personId);
          out.push(staffView(s));
        }
      return ok({ data: { classId: c.id, staff: out } });
    }),
  );
}
