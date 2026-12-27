/**
 * SchoolStore in memory, as cloud/sql/institutions/042_school.sql: the generated row rules (policyOf, with unitMay
 * answered by `mayInUnit` below as inst.person_may_in_unit does), the tree's triggers (one root, the parent active and no
 * class, at most 12 below the root, no move below itself, no archive over active units), the unique indexes (a role given
 * once while it holds, one open term per calendar, a class's unit once) and the exclusion constraint (two active
 * reservations of one resource never overlap). The closure table is worked out from the parents. Its tables live in the
 * memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { isWellbeingAction, policyOf, rowAllowed, UNIT_BUILTIN_ROLES, type RowFacts, type UnitAction } from '../../contracts/authz.ts';
import type { Membership, Tenant } from '../../contracts/tenancy.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import {
  LOGO_BUCKET,
  SCHOOL_LIMITS,
  type Branding,
  type CalendarPeriod,
  type ClassStaff,
  type CustomRole,
  type OrgUnit,
  type Reservation,
  type Resource,
  type SchoolRule,
  type UnitCalendar,
  type UnitRole,
} from '../../contracts/school.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { ResourceQuery, SchoolStore, UnitStep } from '../../ports/school.ts';

const LOGO_VAULT = `vault:${LOGO_BUCKET}/`;

export interface SchoolTables {
  tenants: Map<string, Tenant>;
  /** key: tenant|person */
  members: Map<string, Membership>;
  spaces: Map<string, ClassSpace>;
  enrolments: Enrolment[];
  orgUnits: Map<string, OrgUnit>;
  customRoles: Map<string, CustomRole>;
  unitRoles: UnitRole[];
  /** key: tenant \u0000 unit */
  calendars: Map<string, UnitCalendar>;
  calendarPeriods: CalendarPeriod[];
  branding: Map<string, Branding>;
  resources: Map<string, Resource>;
  reservations: Map<string, Reservation>;
  classStaff: ClassStaff[];
  /** the file garbage (014's inst.file_garbage, the memory submissions' table) */
  garbage: { id: number; bucket: string; path: string; at: number }[];
  garbageSeq: number;
}

export const emptySchoolTables = () => ({
  orgUnits: new Map<string, OrgUnit>(),
  customRoles: new Map<string, CustomRole>(),
  unitRoles: [] as UnitRole[],
  calendars: new Map<string, UnitCalendar>(),
  calendarPeriods: [] as CalendarPeriod[],
  branding: new Map<string, Branding>(),
  resources: new Map<string, Resource>(),
  reservations: new Map<string, Reservation>(),
  classStaff: [] as ClassStaff[],
});

/** A copy of the school's tables (a unit of work's rollback point). */
export const copySchoolTables = (t: ReturnType<typeof emptySchoolTables>) => ({
  orgUnits: new Map(t.orgUnits),
  customRoles: new Map(t.customRoles),
  unitRoles: [...t.unitRoles],
  calendars: new Map(t.calendars),
  calendarPeriods: [...t.calendarPeriods],
  branding: new Map(t.branding),
  resources: new Map(t.resources),
  reservations: new Map(t.reservations),
  classStaff: [...t.classStaff],
});

const calKey = (tenantId: string, unitId: string): string => `${tenantId}\u0000${unitId}`;
const rule = (r: SchoolRule): NoemaError =>
  new NoemaError('input.constraint', 'a rule of the data refuses this change', { params: { rule: r } });
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const overlaps = (r: Reservation, from: number, to: number): boolean => r.startsAt < to && r.endsAt > from;

/** The unit and every unit above it, nearest first (as inst.org_unit_paths where descendant = unit). */
export function ancestorsOf(db: { t: Pick<SchoolTables, 'orgUnits'> }, tenantId: string, unitId: string): UnitStep[] {
  const out: UnitStep[] = [];
  let u = db.t.orgUnits.get(unitId);
  while (u && u.tenantId === tenantId && out.length <= SCHOOL_LIMITS.maxDepth + 1) {
    out.push({ unitId: u.id, depth: out.length });
    u = u.parentId ? db.t.orgUnits.get(u.parentId) : undefined;
  }
  return out;
}

/** The unit and every unit below it, nearest first (as inst.org_unit_paths where ancestor = unit). */
export function descendantsOf(db: { t: Pick<SchoolTables, 'orgUnits'> }, tenantId: string, unitId: string): UnitStep[] {
  const root = db.t.orgUnits.get(unitId);
  if (!root || root.tenantId !== tenantId) return [];
  const out: UnitStep[] = [{ unitId, depth: 0 }];
  for (let i = 0; i < out.length; i++) {
    const at = out[i] as UnitStep;
    for (const u of db.t.orgUnits.values())
      if (u.tenantId === tenantId && u.parentId === at.unitId) out.push({ unitId: u.id, depth: at.depth + 1 });
  }
  return out;
}

/**
 * inst.person_may_in_unit: a manager of the tenant may; anyone else (an active member) when a role given to them in the
 * unit or a unit above it allows the action. Never from a unit below or beside.
 */
export function mayInUnitFor(
  db: { t: Pick<SchoolTables, 'orgUnits' | 'unitRoles' | 'customRoles' | 'members'> },
  person: string,
): (tenant: string, unit: string, action: UnitAction) => boolean {
  return (tenant, unit, action) => {
    const m = db.t.members.get(`${tenant}|${person}`);
    if (!m || m.status !== 'active') return false;
    if (m.roles.includes('owner') || m.roles.includes('admin')) return true;
    const above = new Set(ancestorsOf(db, tenant, unit).map(s => s.unitId));
    return db.t.unitRoles.some(r => {
      if (r.tenantId !== tenant || r.personId !== person || r.revokedAt !== null || !above.has(r.unitId)) return false;
      const builtin = (UNIT_BUILTIN_ROLES as Readonly<Record<string, readonly string[]>>)[r.role];
      if (builtin) return builtin.includes(action);
      const custom = db.t.customRoles.get(r.role);
      return !!custom && custom.tenantId === tenant && custom.actions.includes(action);
    });
  };
}

export function schoolFor(db: { t: SchoolTables }, f: RowFacts): SchoolStore {
  const P = {
    unit: policyOf('org_units'),
    role: policyOf('role_definitions'),
    given: policyOf('unit_roles'),
    cal: policyOf('calendars'),
    period: policyOf('calendar_periods'),
    brand: policyOf('branding'),
    res: policyOf('resources'),
    rsv: policyOf('reservations'),
    staff: policyOf('class_staff'),
  };
  const unitRow = (u: OrgUnit) => ({ id: u.id, tenant_id: u.tenantId, parent_id: u.parentId, created_by: u.createdBy });
  const roleRow = (r: CustomRole) => ({ tenant_id: r.tenantId, created_by: r.createdBy });
  const givenRow = (r: UnitRole) => ({
    tenant_id: r.tenantId,
    unit_id: r.unitId,
    person_id: r.personId,
    granted_by: r.grantedBy,
    revoked_by: r.revokedBy,
    revoked_at: r.revokedAt,
  });
  const calRow = (c: Pick<UnitCalendar, 'tenantId' | 'unitId' | 'updatedBy'>) => ({
    tenant_id: c.tenantId,
    unit_id: c.unitId,
    updated_by: c.updatedBy,
  });
  const periodRow = (p: Pick<CalendarPeriod, 'tenantId' | 'unitId'>) => ({ tenant_id: p.tenantId, unit_id: p.unitId });
  const brandRow = (b: Branding) => ({ tenant_id: b.tenantId, updated_by: b.updatedBy });
  const resRow = (r: Resource) => ({ tenant_id: r.tenantId, unit_id: r.unitId, created_by: r.createdBy });
  const rsvRow = (r: Reservation) => ({
    tenant_id: r.tenantId,
    unit_id: db.t.resources.get(r.resourceId)?.unitId ?? null,
    reserved_by: r.reservedBy,
    status: r.status,
    cancelled_by: r.cancelledBy,
  });
  const staffUnit = (s: Pick<ClassStaff, 'tenantId' | 'classId'>): string | null =>
    [...db.t.orgUnits.values()].find(u => u.tenantId === s.tenantId && u.classId === s.classId)?.id ?? null;
  const staffRow = (s: ClassStaff) => ({
    tenant_id: s.tenantId,
    class_id: s.classId,
    person_id: s.personId,
    added_by: s.addedBy,
    unit_id: staffUnit(s),
  });
  const sees =
    <T>(rule: Parameters<typeof rowAllowed>[0], row: (x: T) => Record<string, unknown>) =>
    (x: T | undefined): x is T =>
      !!x && rowAllowed(rule, row(x), f);
  const seeUnit = sees(P.unit.select, unitRow);
  const seeRole = sees(P.role.select, roleRow);
  const seeGiven = sees(P.given.select, givenRow);
  const seeCal = sees(P.cal.select, calRow);
  const seeRes = sees(P.res.select, resRow);
  const seeRsv = sees(P.rsv.select, rsvRow);
  const member = (tenantId: string): boolean => f.holds(tenantId);
  const byName = <T extends { name: string; id: string }>(a: T, b: T): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  const matches = (r: Resource, q: ResourceQuery): boolean =>
    (!q.unitIds || q.unitIds.includes(r.unitId)) &&
    (!q.kind || r.kind === q.kind) &&
    (!q.campus || r.place.campus === q.campus) &&
    (!q.building || r.place.building === q.building) &&
    (q.minCapacity === undefined || (r.capacity ?? 0) >= q.minCapacity);
  const periodsOf = (tenantId: string, unitId: string): CalendarPeriod[] =>
    db.t.calendarPeriods
      .filter(p => p.tenantId === tenantId && p.unitId === unitId)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id));

  /** the tree's checks (inst.org_unit_check) */
  const checkTree = (u: OrgUnit, was: OrgUnit | null): void => {
    if (!was && db.t.tenants.get(u.tenantId)?.structure !== 'units') throw rule('no_units');
    if (u.parentId === null) {
      if (!was && [...db.t.orgUnits.values()].some(x => x.tenantId === u.tenantId && x.parentId === null)) throw rule('root_exists');
    } else if (!was || was.parentId !== u.parentId) {
      const p = db.t.orgUnits.get(u.parentId);
      if (!p || p.tenantId !== u.tenantId || p.status !== 'active') throw rule('parent_archived');
      if (p.kind === 'class') throw rule('parent_class');
      if (was && ancestorsOf(db, u.tenantId, u.parentId).some(s => s.unitId === u.id)) throw rule('cycle');
      const below = was ? Math.max(...descendantsOf(db, u.tenantId, u.id).map(s => s.depth)) : 0;
      if (ancestorsOf(db, u.tenantId, u.parentId).length + below > SCHOOL_LIMITS.maxDepth) throw rule('too_deep');
    }
    if (
      was?.status === 'active' &&
      u.status === 'archived' &&
      [...db.t.orgUnits.values()].some(c => c.tenantId === u.tenantId && c.parentId === u.id && c.status === 'active')
    )
      throw rule('has_active_children');
    if (u.classId !== null && [...db.t.orgUnits.values()].some(x => x.id !== u.id && x.tenantId === u.tenantId && x.classId === u.classId))
      throw new NoemaError('input.constraint', 'it exists already', { params: { rule: 'unique' } });
  };

  return {
    createUnit(u) {
      if (!rowAllowed(P.unit.insert, unitRow(u), f)) return refused('this unit');
      if (db.t.orgUnits.has(u.id)) return Promise.reject(new Error('duplicate unit id'));
      checkTree(u, null);
      db.t.orgUnits.set(u.id, Object.freeze({ ...u }));
      return Promise.resolve();
    },
    unit(tenantId, id) {
      const u = db.t.orgUnits.get(id);
      return Promise.resolve(u && u.tenantId === tenantId && seeUnit(u) ? u : null);
    },
    units(tenantId, options) {
      return Promise.resolve(
        [...db.t.orgUnits.values()]
          .filter(u => u.tenantId === tenantId && seeUnit(u) && (options.archived || u.status === 'active'))
          .sort(byName),
      );
    },
    ancestors(tenantId, unitId) {
      return Promise.resolve(member(tenantId) ? ancestorsOf(db, tenantId, unitId) : []);
    },
    descendants(tenantId, unitId) {
      return Promise.resolve(member(tenantId) ? descendantsOf(db, tenantId, unitId) : []);
    },
    unitOfClass(tenantId, classId) {
      const u = [...db.t.orgUnits.values()].find(x => x.tenantId === tenantId && x.classId === classId);
      return Promise.resolve(seeUnit(u) ? u : null);
    },
    saveUnit(u, expected) {
      const was = db.t.orgUnits.get(u.id);
      if (!was || was.tenantId !== u.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.unit.update || !rowAllowed(P.unit.update, unitRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(P.unit.updateCheck ?? P.unit.update, unitRow(u), f)) return refused('this change of a unit');
      checkTree(u, was);
      db.t.orgUnits.set(u.id, Object.freeze({ ...u }));
      return Promise.resolve(true);
    },

    saveRole(r, expected) {
      const was = db.t.customRoles.get(r.id);
      const taken = [...db.t.customRoles.values()].some(
        x => x.tenantId === r.tenantId && x.id !== r.id && x.name.toLowerCase() === r.name.toLowerCase(),
      );
      if (expected === 0) {
        if (!rowAllowed(P.role.insert, roleRow(r), f)) return refused('this role');
        if (was) return Promise.resolve(false);
      } else if (
        !was ||
        was.tenantId !== r.tenantId ||
        was.revision !== expected ||
        !P.role.update ||
        !rowAllowed(P.role.update, roleRow(was), f)
      )
        return Promise.resolve(false);
      if (taken) throw new NoemaError('input.constraint', 'it exists already', { params: { rule: 'unique' } });
      // a defined role never allows a wellbeing action (060's trigger role_definitions_not_wellbeing)
      if (r.actions.some(isWellbeingAction))
        throw new NoemaError('input.constraint', 'a defined role never allows a wellbeing action', { params: { rule: 'wellbeing_roles' } });
      db.t.customRoles.set(r.id, Object.freeze({ ...r, actions: Object.freeze([...r.actions]) }));
      return Promise.resolve(true);
    },
    role(tenantId, id) {
      const r = db.t.customRoles.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && seeRole(r) ? r : null);
    },
    roles(tenantId) {
      return Promise.resolve([...db.t.customRoles.values()].filter(r => r.tenantId === tenantId && seeRole(r)).sort(byName));
    },
    assignRole(r) {
      if (!rowAllowed(P.given.insert, givenRow(r), f)) return refused('giving this role');
      const unit = db.t.orgUnits.get(r.unitId);
      if (!unit || unit.tenantId !== r.tenantId) return Promise.reject(new Error('no such unit'));
      const m = db.t.members.get(`${r.tenantId}|${r.personId}`);
      if (!m || m.status !== 'active') throw rule('role_not_member');
      if (r.role.startsWith('rl_') && db.t.customRoles.get(r.role)?.tenantId !== r.tenantId) throw rule('role_unknown');
      // nobody gives themselves a wellbeing role (inst.unit_role_not_self_wellbeing, phase-4 review S1-01)
      if ((r.role === 'counsellor' || r.role === 'wellbeing_reviewer') && r.personId === r.grantedBy) throw rule('wellbeing_self');
      const live = db.t.unitRoles.find(
        x => x.tenantId === r.tenantId && x.unitId === r.unitId && x.personId === r.personId && x.role === r.role && x.revokedAt === null,
      );
      if (live) return Promise.resolve({ added: false, role: live });
      const kept = Object.freeze({ ...r });
      db.t.unitRoles.push(kept);
      return Promise.resolve({ added: true, role: kept });
    },
    unitRole(tenantId, id) {
      const r = db.t.unitRoles.find(x => x.id === id && x.tenantId === tenantId);
      return Promise.resolve(seeGiven(r) ? r : null);
    },
    revokeRole(tenantId, id, by, at) {
      const k = db.t.unitRoles.findIndex(x => x.id === id && x.tenantId === tenantId);
      const was = db.t.unitRoles[k];
      if (!was || !P.given.update || !rowAllowed(P.given.update, givenRow(was), f)) return Promise.resolve(null);
      const next: UnitRole = Object.freeze({ ...was, revokedBy: by, revokedAt: at });
      if (!rowAllowed(P.given.updateCheck ?? P.given.update, givenRow(next), f)) return refused('ending this role');
      db.t.unitRoles[k] = next;
      return Promise.resolve(next);
    },
    unitRoles(tenantId, q) {
      return Promise.resolve(
        db.t.unitRoles.filter(
          r =>
            r.tenantId === tenantId &&
            r.revokedAt === null &&
            (!q.unitIds || q.unitIds.includes(r.unitId)) &&
            (q.personId === undefined || r.personId === q.personId) &&
            seeGiven(r),
        ),
      );
    },
    learnerInUnit(tenantId, unitId, personId) {
      if (!member(tenantId)) return Promise.resolve(false);
      const below = new Set(descendantsOf(db, tenantId, unitId).map(s => s.unitId));
      const classes = new Set(
        [...db.t.orgUnits.values()].filter(u => u.tenantId === tenantId && u.classId && below.has(u.id)).map(u => u.classId),
      );
      return Promise.resolve(
        db.t.enrolments.some(e => e.tenantId === tenantId && e.personId === personId && e.until === null && classes.has(e.classId)),
      );
    },

    calendar(tenantId, unitId) {
      const c = db.t.calendars.get(calKey(tenantId, unitId));
      return Promise.resolve(seeCal(c) ? { calendar: c, periods: periodsOf(tenantId, unitId) } : null);
    },
    calendars(tenantId, unitIds) {
      const out = unitIds
        .map(u => db.t.calendars.get(calKey(tenantId, u)))
        .filter((c): c is UnitCalendar => seeCal(c))
        .map(c => ({ calendar: c, periods: periodsOf(tenantId, c.unitId) }));
      return Promise.resolve(out);
    },
    saveCalendar(c, periods, expected) {
      const was = db.t.calendars.get(calKey(c.tenantId, c.unitId));
      if (expected === 0) {
        if (!rowAllowed(P.cal.insert, calRow(c), f)) return refused('this calendar');
        if (was) return Promise.resolve(false);
        const unit = db.t.orgUnits.get(c.unitId);
        if (!unit || unit.tenantId !== c.tenantId) return Promise.reject(new Error('no such unit'));
      } else {
        if (!was || was.revision !== expected || !P.cal.update || !rowAllowed(P.cal.update, calRow(was), f)) return Promise.resolve(false);
        if (!rowAllowed(P.cal.updateCheck ?? P.cal.update, calRow(c), f)) return refused('this calendar');
      }
      if (periods.some(p => p.tenantId !== c.tenantId || p.unitId !== c.unitId || !rowAllowed(P.period.insert, periodRow(p), f)))
        return refused('these periods');
      if (periods.filter(p => p.status === 'open').length > 1)
        throw new NoemaError('input.constraint', 'it exists already', { params: { rule: 'unique' } });
      db.t.calendars.set(calKey(c.tenantId, c.unitId), Object.freeze({ ...c, schoolDays: Object.freeze([...c.schoolDays]) }));
      db.t.calendarPeriods = [
        ...db.t.calendarPeriods.filter(p => !(p.tenantId === c.tenantId && p.unitId === c.unitId)),
        ...periods.map(p => Object.freeze({ ...p })),
      ];
      return Promise.resolve(true);
    },
    setTermStatus(tenantId, periodId, from, to) {
      const k = db.t.calendarPeriods.findIndex(p => p.id === periodId && p.tenantId === tenantId);
      const p = db.t.calendarPeriods[k];
      if (!p || p.kind !== 'term' || p.status !== from || !P.period.update || !rowAllowed(P.period.update, periodRow(p), f))
        return Promise.resolve(false);
      if (to === 'open' && db.t.calendarPeriods.some(x => x.tenantId === tenantId && x.unitId === p.unitId && x.status === 'open'))
        throw new NoemaError('input.constraint', 'it exists already', { params: { rule: 'unique' } });
      db.t.calendarPeriods[k] = Object.freeze({ ...p, status: to });
      return Promise.resolve(true);
    },
    period(tenantId, id) {
      const p = db.t.calendarPeriods.find(x => x.id === id && x.tenantId === tenantId);
      return Promise.resolve(p && rowAllowed(P.period.select, periodRow(p), f) ? p : null);
    },

    branding(tenantId) {
      const b = db.t.branding.get(tenantId);
      return Promise.resolve(b && rowAllowed(P.brand.select, brandRow(b), f) ? b : null);
    },
    saveBranding(b, expected) {
      const was = db.t.branding.get(b.tenantId);
      if (expected === 0) {
        if (!rowAllowed(P.brand.insert, brandRow(b), f)) return refused('this branding');
        if (was) return Promise.resolve(false);
      } else {
        if (!was || was.revision !== expected || !P.brand.update || !rowAllowed(P.brand.update, brandRow(was), f))
          return Promise.resolve(false);
        if (!rowAllowed(P.brand.updateCheck ?? P.brand.update, brandRow(b), f)) return refused('this branding');
      }
      if (
        b.domainStatus === 'verified' &&
        [...db.t.branding.values()].some(x => x.tenantId !== b.tenantId && x.domain === b.domain && x.domainStatus === 'verified')
      )
        throw new NoemaError('input.constraint', 'it exists already', { params: { rule: 'unique' } });
      // a logo the branding stops showing waits for the worker (069's inst.branding_logo_gone, S1-R2-10)
      if (was?.logo?.startsWith(LOGO_VAULT) && was.logo !== b.logo)
        db.t.garbage.push({ id: ++db.t.garbageSeq, bucket: LOGO_BUCKET, path: was.logo.slice(LOGO_VAULT.length), at: Date.now() });
      db.t.branding.set(b.tenantId, Object.freeze({ ...b }));
      return Promise.resolve(true);
    },
    logoUploaded(tenantId, path, until) {
      if (
        !f.holds(tenantId, ['owner', 'admin']) ||
        !path.startsWith(`${tenantId}/`) ||
        !/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(png|jpg|webp)$/.test(path)
      )
        return Promise.resolve(false);
      const now = Date.now();
      const waiting = db.t.garbage.filter(g => g.bucket === LOGO_BUCKET && g.path.startsWith(`${tenantId}/`) && g.at > now).length;
      if (waiting >= SCHOOL_LIMITS.logoUploadsPerDay) return Promise.resolve(false);
      db.t.garbage.push({ id: ++db.t.garbageSeq, bucket: LOGO_BUCKET, path, at: until + 86_400_000 });
      return Promise.resolve(true);
    },
    domainTaken(tenantId, domain) {
      if (!f.holds(tenantId, ['owner', 'admin'])) return Promise.resolve(false);
      const d = domain.toLowerCase();
      return Promise.resolve(
        [...db.t.branding.values()].some(x => x.tenantId !== tenantId && x.domain === d && x.domainStatus === 'verified'),
      );
    },

    addResource(r) {
      if (!rowAllowed(P.res.insert, resRow(r), f)) return refused('this resource');
      if (r.unitId !== null && db.t.orgUnits.get(r.unitId)?.tenantId !== r.tenantId) return Promise.reject(new Error('no such unit'));
      db.t.resources.set(r.id, Object.freeze({ ...r, place: Object.freeze({ ...r.place }) }));
      return Promise.resolve();
    },
    resource(tenantId, id) {
      const r = db.t.resources.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && seeRes(r) ? r : null);
    },
    resources(tenantId, q) {
      return Promise.resolve([...db.t.resources.values()].filter(r => r.tenantId === tenantId && seeRes(r) && matches(r, q)).sort(byName));
    },
    reserve(r) {
      if (!rowAllowed(P.rsv.insert, rsvRow(r), f)) return refused('this reservation');
      const res = db.t.resources.get(r.resourceId);
      if (!res || res.tenantId !== r.tenantId) return Promise.reject(new Error('no such resource'));
      if (
        [...db.t.reservations.values()].some(
          x => x.resourceId === r.resourceId && x.status === 'active' && overlaps(x, r.startsAt, r.endsAt),
        )
      )
        return Promise.resolve(false);
      db.t.reservations.set(r.id, Object.freeze({ ...r }));
      return Promise.resolve(true);
    },
    reservation(tenantId, id) {
      const r = db.t.reservations.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && seeRsv(r) ? r : null);
    },
    reservations(tenantId, resourceIds, from, to) {
      const ids = new Set(resourceIds);
      return Promise.resolve(
        [...db.t.reservations.values()]
          .filter(r => r.tenantId === tenantId && ids.has(r.resourceId) && r.status === 'active' && overlaps(r, from, to) && seeRsv(r))
          .sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id)),
      );
    },
    freeResources(tenantId, q, from, to) {
      const busy = new Set(
        [...db.t.reservations.values()]
          .filter(r => r.tenantId === tenantId && r.status === 'active' && overlaps(r, from, to))
          .map(r => r.resourceId),
      );
      return Promise.resolve(
        [...db.t.resources.values()].filter(r => r.tenantId === tenantId && seeRes(r) && matches(r, q) && !busy.has(r.id)).sort(byName),
      );
    },
    cancelReservation(tenantId, id, by, at) {
      const was = db.t.reservations.get(id);
      if (!was || was.tenantId !== tenantId || !P.rsv.update || !rowAllowed(P.rsv.update, rsvRow(was), f)) return Promise.resolve(null);
      const next: Reservation = Object.freeze({ ...was, status: 'cancelled', cancelledBy: by, cancelledAt: at });
      if (!rowAllowed(P.rsv.updateCheck ?? P.rsv.update, rsvRow(next), f)) return refused('cancelling this reservation');
      db.t.reservations.set(id, next);
      return Promise.resolve(next);
    },

    addClassStaff(s) {
      if (!rowAllowed(P.staff.insert, staffRow(s), f)) return refused('adding to this class');
      const m = db.t.members.get(`${s.tenantId}|${s.personId}`);
      const fits = s.role === 'coteacher' ? ['teacher', 'admin', 'owner'] : ['teacher', 'staff', 'admin', 'owner'];
      if (!m || m.status !== 'active' || !m.roles.some(r => fits.includes(r))) throw rule('staff_not_member');
      const was = db.t.classStaff.find(x => x.tenantId === s.tenantId && x.classId === s.classId && x.personId === s.personId);
      if (was) return Promise.resolve({ added: false, staff: was });
      const kept = Object.freeze({ ...s });
      db.t.classStaff.push(kept);
      return Promise.resolve({ added: true, staff: kept });
    },
    classStaff(tenantId, classId) {
      return Promise.resolve(
        db.t.classStaff
          .filter(s => s.tenantId === tenantId && s.classId === classId && rowAllowed(P.staff.select, staffRow(s), f))
          .sort((a, b) => a.addedAt - b.addedAt || a.personId.localeCompare(b.personId)),
      );
    },
    classStaffIn(tenantId, classIds) {
      const want = new Set(classIds);
      return Promise.resolve(
        db.t.classStaff
          .filter(s => s.tenantId === tenantId && want.has(s.classId) && rowAllowed(P.staff.select, staffRow(s), f))
          .sort((a, b) => a.classId.localeCompare(b.classId) || a.addedAt - b.addedAt || a.personId.localeCompare(b.personId)),
      );
    },
  };
}
