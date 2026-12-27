/**
 * SchoolStore over cloud/sql/institutions/042_school.sql (plan S1-HIER, docs/adr/075, 076), in the tenancy transaction:
 * row-level security names the person (rule unitMay = inst.person_may_in_unit), the triggers keep the tree's rules and
 * the closure table, and the exclusion constraint refuses a reservation that overlaps (DO NOTHING: `reserve` answers
 * false, nothing inserted). A trigger's refusal comes out as input.constraint with its rule (./errors.ts NAMED_RULES).
 * Changes are compare-and-swaps on the revision. Statements are parameterised; lists travel as text[].
 */
import type {
  Branding,
  CalendarPeriod,
  ClassStaff,
  CustomRole,
  DomainStatus,
  OrgUnit,
  PeriodKind,
  Reservation,
  Resource,
  ResourceKind,
  TermStatus,
  UnitCalendar,
  UnitKind,
  UnitRole,
} from '../../contracts/school.ts';
import type { ResourceQuery, SchoolStore, UnitStep } from '../../ports/school.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

interface UnitRow {
  id: string;
  tenant_id: string;
  parent_id: string | null;
  kind: UnitKind;
  name: string;
  code: string | null;
  class_id: string | null;
  status: 'active' | 'archived';
  created_by: string;
  created_at: Num;
  archived_at: Num | null;
  updated_at: Num;
  revision: Num;
}
const UNIT = 'id, tenant_id, parent_id, kind, name, code, class_id, status, created_by, created_at, archived_at, updated_at, revision';
const unitOf = (r: UnitRow): OrgUnit =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    parentId: r.parent_id,
    kind: r.kind,
    name: r.name,
    code: r.code,
    classId: r.class_id,
    status: r.status,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    archivedAt: num(r.archived_at),
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface RoleRow {
  id: string;
  tenant_id: string;
  name: string;
  actions: string[];
  created_by: string;
  created_at: Num;
  updated_at: Num;
  revision: Num;
}
const roleOf = (r: RoleRow): CustomRole =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    actions: Object.freeze([...r.actions]),
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface GivenRow {
  id: string;
  tenant_id: string;
  unit_id: string;
  person_id: string;
  role: string;
  granted_by: string;
  granted_at: Num;
  revoked_by: string | null;
  revoked_at: Num | null;
}
const GIVEN = 'id, tenant_id, unit_id, person_id, role, granted_by, granted_at, revoked_by, revoked_at';
const givenOf = (r: GivenRow): UnitRole =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    personId: r.person_id,
    role: r.role,
    grantedBy: r.granted_by,
    grantedAt: Number(r.granted_at),
    revokedBy: r.revoked_by,
    revokedAt: num(r.revoked_at),
  });

interface CalendarRow {
  tenant_id: string;
  unit_id: string;
  school_days: Num[];
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const calendarOf = (r: CalendarRow): UnitCalendar =>
  Object.freeze({
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    schoolDays: Object.freeze(r.school_days.map(Number)),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });
interface PeriodRow {
  id: string;
  tenant_id: string;
  unit_id: string;
  kind: PeriodKind;
  name: string;
  starts_on: unknown;
  ends_on: unknown;
  colour: string;
  status: TermStatus | null;
}
const PERIOD = 'id, tenant_id, unit_id, kind, name, starts_on, ends_on, colour, status';
const periodOf = (r: PeriodRow): CalendarPeriod =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    kind: r.kind,
    name: r.name,
    startsOn: day(r.starts_on),
    endsOn: day(r.ends_on),
    colour: r.colour,
    status: r.status,
  });

interface BrandRow {
  tenant_id: string;
  logo: string | null;
  accent: string | null;
  domain: string | null;
  domain_status: DomainStatus;
  domain_token: string | null;
  domain_verified_at: Num | null;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const BRAND = 'tenant_id, logo, accent, domain, domain_status, domain_token, domain_verified_at, updated_by, updated_at, revision';
const brandOf = (r: BrandRow): Branding =>
  Object.freeze({
    tenantId: r.tenant_id,
    logo: r.logo,
    accent: r.accent,
    domain: r.domain,
    domainStatus: r.domain_status,
    domainToken: r.domain_token,
    domainVerifiedAt: num(r.domain_verified_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ResourceRow {
  id: string;
  tenant_id: string;
  unit_id: string | null;
  kind: ResourceKind;
  name: string;
  capacity: Num | null;
  campus: string | null;
  building: string | null;
  floor: string | null;
  plan: string | null;
  plan_x: Num | null;
  plan_y: Num | null;
  created_by: string;
  created_at: Num;
}
const RESOURCE = 'id, tenant_id, unit_id, kind, name, capacity, campus, building, floor, plan, plan_x, plan_y, created_by, created_at';
const resourceOf = (r: ResourceRow): Resource =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    kind: r.kind,
    name: r.name,
    capacity: num(r.capacity),
    place: Object.freeze({
      campus: r.campus,
      building: r.building,
      floor: r.floor,
      plan: r.plan,
      x: num(r.plan_x),
      y: num(r.plan_y),
    }),
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
  });

interface ReservationRow {
  id: string;
  tenant_id: string;
  resource_id: string;
  starts_at: Num;
  ends_at: Num;
  title: string;
  class_id: string | null;
  reserved_by: string;
  reserved_at: Num;
  status: 'active' | 'cancelled';
  cancelled_by: string | null;
  cancelled_at: Num | null;
}
const RESERVATION =
  'id, tenant_id, resource_id, starts_at, ends_at, title, class_id, reserved_by, reserved_at, status, cancelled_by, cancelled_at';
const reservationOf = (r: ReservationRow): Reservation =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    resourceId: r.resource_id,
    startsAt: Number(r.starts_at),
    endsAt: Number(r.ends_at),
    title: r.title,
    classId: r.class_id,
    reservedBy: r.reserved_by,
    reservedAt: Number(r.reserved_at),
    status: r.status,
    cancelledBy: r.cancelled_by,
    cancelledAt: num(r.cancelled_at),
  });

interface StaffRow {
  tenant_id: string;
  class_id: string;
  person_id: string;
  role: ClassStaff['role'];
  added_by: string;
  added_at: Num;
}
const staffOf = (r: StaffRow): ClassStaff =>
  Object.freeze({
    tenantId: r.tenant_id,
    classId: r.class_id,
    personId: r.person_id,
    role: r.role,
    addedBy: r.added_by,
    addedAt: Number(r.added_at),
  });

/** the filter of a resource query, from parameter $first on */
function resourceFilter(q: ResourceQuery, first: number): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  const next = (v: unknown): string => {
    params.push(v);
    return `$${String(first + params.length - 1)}`;
  };
  if (q.unitIds) {
    const ids = q.unitIds.filter((x): x is string => x !== null);
    const orNull = q.unitIds.includes(null) ? ' or r.unit_id is null' : '';
    parts.push(`(r.unit_id = any(${next(ids)}::text[])${orNull})`);
  }
  if (q.kind) parts.push(`r.kind = ${next(q.kind)}`);
  if (q.campus) parts.push(`r.campus = ${next(q.campus)}`);
  if (q.building) parts.push(`r.building = ${next(q.building)}`);
  if (q.minCapacity !== undefined) parts.push(`coalesce(r.capacity, 0) >= ${next(q.minCapacity)}`);
  return { sql: parts.map(p => ` and ${p}`).join(''), params };
}

export function pgSchoolStore(tx: SqlClient): SchoolStore {
  const steps = async (sql: string, params: unknown[]): Promise<UnitStep[]> =>
    (await tx.query<{ unit_id: string; depth: Num }>(sql, params)).map(r => ({ unitId: r.unit_id, depth: Number(r.depth) }));
  const periodsOf = async (tenantId: string, unitIds: readonly string[]): Promise<CalendarPeriod[]> =>
    (
      await tx.query<PeriodRow>(
        `select ${PERIOD} from inst.calendar_periods where tenant_id = $1 and unit_id = any($2::text[]) order by starts_on, id`,
        [tenantId, unitIds],
      )
    ).map(periodOf);
  return {
    async createUnit(u) {
      await tx.query(`insert into inst.org_units (${UNIT}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`, [
        u.id,
        u.tenantId,
        u.parentId,
        u.kind,
        u.name,
        u.code,
        u.classId,
        u.status,
        u.createdBy,
        u.createdAt,
        u.archivedAt,
        u.updatedAt,
        u.revision,
      ]);
    },
    async unit(tenantId, id) {
      const rows = await tx.query<UnitRow>(`select ${UNIT} from inst.org_units where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? unitOf(rows[0]) : null;
    },
    async units(tenantId, options) {
      const rows = await tx.query<UnitRow>(
        `select ${UNIT} from inst.org_units where tenant_id = $1 and ($2 or status = 'active') order by name, id`,
        [tenantId, options.archived],
      );
      return rows.map(unitOf);
    },
    ancestors: (tenantId, unitId) =>
      steps('select ancestor_id as unit_id, depth from inst.org_unit_paths where tenant_id = $1 and descendant_id = $2 order by depth', [
        tenantId,
        unitId,
      ]),
    descendants: (tenantId, unitId) =>
      steps(
        'select descendant_id as unit_id, depth from inst.org_unit_paths where tenant_id = $1 and ancestor_id = $2 order by depth, descendant_id',
        [tenantId, unitId],
      ),
    async unitOfClass(tenantId, classId) {
      const rows = await tx.query<UnitRow>(`select ${UNIT} from inst.org_units where tenant_id = $1 and class_id = $2`, [
        tenantId,
        classId,
      ]);
      return rows[0] ? unitOf(rows[0]) : null;
    },
    async saveUnit(u, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.org_units set parent_id = $3, name = $4, code = $5, status = $6, archived_at = $7, updated_at = $8, revision = $9
          where tenant_id = $1 and id = $2 and revision = $10 returning id`,
        [u.tenantId, u.id, u.parentId, u.name, u.code, u.status, u.archivedAt, u.updatedAt, u.revision, expected],
      );
      return rows.length === 1;
    },

    async saveRole(r, expected) {
      if (expected === 0) {
        const rows = await tx.query<{ id: string }>(
          `insert into inst.role_definitions (id, tenant_id, name, actions, created_by, created_at, updated_at, revision)
           values ($1, $2, $3, $4::text[], $5, $6, $7, $8) on conflict (id) do nothing returning id`,
          [r.id, r.tenantId, r.name, r.actions, r.createdBy, r.createdAt, r.updatedAt, r.revision],
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ id: string }>(
        `update inst.role_definitions set name = $3, actions = $4::text[], updated_at = $5, revision = $6
          where tenant_id = $1 and id = $2 and revision = $7 returning id`,
        [r.tenantId, r.id, r.name, r.actions, r.updatedAt, r.revision, expected],
      );
      return rows.length === 1;
    },
    async role(tenantId, id) {
      const rows = await tx.query<RoleRow>('select * from inst.role_definitions where tenant_id = $1 and id = $2', [tenantId, id]);
      return rows[0] ? roleOf(rows[0]) : null;
    },
    async roles(tenantId) {
      return (await tx.query<RoleRow>('select * from inst.role_definitions where tenant_id = $1 order by name, id', [tenantId])).map(
        roleOf,
      );
    },
    async assignRole(r) {
      const rows = await tx.query<GivenRow>(
        `insert into inst.unit_roles (${GIVEN}) values ($1, $2, $3, $4, $5, $6, $7, null, null)
         on conflict (tenant_id, unit_id, person_id, role) where revoked_at is null do nothing returning ${GIVEN}`,
        [r.id, r.tenantId, r.unitId, r.personId, r.role, r.grantedBy, r.grantedAt],
      );
      if (rows[0]) return { added: true, role: givenOf(rows[0]) };
      const live = await tx.query<GivenRow>(
        `select ${GIVEN} from inst.unit_roles where tenant_id = $1 and unit_id = $2 and person_id = $3 and role = $4 and revoked_at is null`,
        [r.tenantId, r.unitId, r.personId, r.role],
      );
      if (!live[0]) throw new Error('the role in force is not visible');
      return { added: false, role: givenOf(live[0]) };
    },
    async unitRole(tenantId, id) {
      const rows = await tx.query<GivenRow>(`select ${GIVEN} from inst.unit_roles where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? givenOf(rows[0]) : null;
    },
    async revokeRole(tenantId, id, by, at) {
      const rows = await tx.query<GivenRow>(
        `update inst.unit_roles set revoked_by = $3, revoked_at = $4 where tenant_id = $1 and id = $2 and revoked_at is null returning ${GIVEN}`,
        [tenantId, id, by, at],
      );
      return rows[0] ? givenOf(rows[0]) : null;
    },
    async unitRoles(tenantId, q) {
      const rows = await tx.query<GivenRow>(
        `select ${GIVEN} from inst.unit_roles where tenant_id = $1 and revoked_at is null
            and ($2::text[] is null or unit_id = any($2::text[])) and ($3::text is null or person_id = $3)
          order by granted_at, id`,
        [tenantId, q.unitIds ?? null, q.personId ?? null],
      );
      return rows.map(givenOf);
    },
    async learnerInUnit(tenantId, unitId, personId) {
      const rows = await tx.query<{ yes: boolean }>(
        `select exists (
           select 1 from inst.org_unit_paths p join inst.org_units u on u.tenant_id = p.tenant_id and u.id = p.descendant_id
             join inst.enrolments e on e.tenant_id = u.tenant_id and e.class_id = u.class_id
            where p.tenant_id = $1 and p.ancestor_id = $2 and e.person_id = $3 and e.until_ms is null) as yes`,
        [tenantId, unitId, personId],
      );
      return rows[0]?.yes === true;
    },

    async calendar(tenantId, unitId) {
      const rows = await tx.query<CalendarRow>('select * from inst.calendars where tenant_id = $1 and unit_id = $2', [tenantId, unitId]);
      return rows[0] ? { calendar: calendarOf(rows[0]), periods: await periodsOf(tenantId, [unitId]) } : null;
    },
    async calendars(tenantId, unitIds) {
      const rows = await tx.query<CalendarRow>('select * from inst.calendars where tenant_id = $1 and unit_id = any($2::text[])', [
        tenantId,
        unitIds,
      ]);
      const periods = await periodsOf(
        tenantId,
        rows.map(r => r.unit_id),
      );
      return rows.map(r => ({ calendar: calendarOf(r), periods: periods.filter(p => p.unitId === r.unit_id) }));
    },
    async saveCalendar(c, periods, expected) {
      const values = [c.tenantId, c.unitId, c.schoolDays, c.updatedBy, c.updatedAt, c.revision];
      const saved =
        expected === 0
          ? await tx.query<{ unit_id: string }>(
              `insert into inst.calendars (tenant_id, unit_id, school_days, updated_by, updated_at, revision)
               values ($1, $2, $3::smallint[], $4, $5, $6) on conflict (tenant_id, unit_id) do nothing returning unit_id`,
              values,
            )
          : await tx.query<{ unit_id: string }>(
              `update inst.calendars set school_days = $3::smallint[], updated_by = $4, updated_at = $5, revision = $6
                where tenant_id = $1 and unit_id = $2 and revision = $7 returning unit_id`,
              [...values, expected],
            );
      if (saved.length !== 1) return false;
      await tx.query('delete from inst.calendar_periods where tenant_id = $1 and unit_id = $2', [c.tenantId, c.unitId]);
      for (const p of periods)
        await tx.query(`insert into inst.calendar_periods (${PERIOD}) values ($1, $2, $3, $4, $5, $6::date, $7::date, $8, $9)`, [
          p.id,
          p.tenantId,
          p.unitId,
          p.kind,
          p.name,
          p.startsOn,
          p.endsOn,
          p.colour,
          p.status,
        ]);
      return true;
    },
    async setTermStatus(tenantId, periodId, from, to) {
      const rows = await tx.query<{ id: string }>(
        `update inst.calendar_periods set status = $4 where tenant_id = $1 and id = $2 and kind = 'term' and status = $3 returning id`,
        [tenantId, periodId, from, to],
      );
      return rows.length === 1;
    },
    async period(tenantId, id) {
      const rows = await tx.query<PeriodRow>(`select ${PERIOD} from inst.calendar_periods where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? periodOf(rows[0]) : null;
    },

    async branding(tenantId) {
      const rows = await tx.query<BrandRow>(`select ${BRAND} from inst.branding where tenant_id = $1`, [tenantId]);
      return rows[0] ? brandOf(rows[0]) : null;
    },
    async saveBranding(b, expected) {
      const values = [
        b.tenantId,
        b.logo,
        b.accent,
        b.domain,
        b.domainStatus,
        b.domainToken,
        b.domainVerifiedAt,
        b.updatedBy,
        b.updatedAt,
        b.revision,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ tenant_id: string }>(
              `insert into inst.branding (${BRAND}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
               on conflict (tenant_id) do nothing returning tenant_id`,
              values,
            )
          : await tx.query<{ tenant_id: string }>(
              `update inst.branding set logo = $2, accent = $3, domain = $4, domain_status = $5, domain_token = $6,
                      domain_verified_at = $7, updated_by = $8, updated_at = $9, revision = $10
                where tenant_id = $1 and revision = $11 returning tenant_id`,
              [...values, expected],
            );
      return rows.length === 1;
    },
    async logoUploaded(tenantId, path, until) {
      const rows = await tx.query<{ ok: boolean }>('select inst.logo_uploaded($1, $2, $3) as ok', [tenantId, path, until]);
      return rows[0]?.ok === true;
    },
    async domainTaken(tenantId, domain) {
      const rows = await tx.query<{ taken: boolean }>('select inst.domain_taken($1, $2) as taken', [tenantId, domain]);
      return rows[0]?.taken === true;
    },

    async addResource(r) {
      await tx.query(`insert into inst.resources (${RESOURCE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`, [
        r.id,
        r.tenantId,
        r.unitId,
        r.kind,
        r.name,
        r.capacity,
        r.place.campus,
        r.place.building,
        r.place.floor,
        r.place.plan,
        r.place.x,
        r.place.y,
        r.createdBy,
        r.createdAt,
      ]);
    },
    async resource(tenantId, id) {
      const rows = await tx.query<ResourceRow>(`select ${RESOURCE} from inst.resources where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? resourceOf(rows[0]) : null;
    },
    async resources(tenantId, q) {
      const f = resourceFilter(q, 2);
      const rows = await tx.query<ResourceRow>(
        `select ${RESOURCE} from inst.resources r where r.tenant_id = $1${f.sql} order by r.name, r.id`,
        [tenantId, ...f.params],
      );
      return rows.map(resourceOf);
    },
    async reserve(r) {
      // the exclusion constraint answers an overlap with "nothing inserted" (DO NOTHING takes exclusion constraints)
      const rows = await tx.query<{ id: string }>(
        `insert into inst.reservations (${RESERVATION}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', null, null)
         on conflict do nothing returning id`,
        [r.id, r.tenantId, r.resourceId, r.startsAt, r.endsAt, r.title, r.classId, r.reservedBy, r.reservedAt],
      );
      return rows.length === 1;
    },
    async reservation(tenantId, id) {
      const rows = await tx.query<ReservationRow>(`select ${RESERVATION} from inst.reservations where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? reservationOf(rows[0]) : null;
    },
    async reservations(tenantId, resourceIds, from, to) {
      const rows = await tx.query<ReservationRow>(
        `select ${RESERVATION} from inst.reservations
          where tenant_id = $1 and resource_id = any($2::text[]) and status = 'active' and starts_at < $4 and ends_at > $3
          order by starts_at, id`,
        [tenantId, resourceIds, from, to],
      );
      return rows.map(reservationOf);
    },
    async freeResources(tenantId, q, from, to) {
      const f = resourceFilter(q, 4);
      const rows = await tx.query<ResourceRow>(
        `select ${RESOURCE} from inst.resources r where r.tenant_id = $1${f.sql}
            and not exists (select 1 from inst.reservations v where v.resource_id = r.id and v.status = 'active'
                              and v.starts_at < $3 and v.ends_at > $2)
          order by r.name, r.id`,
        [tenantId, from, to, ...f.params],
      );
      return rows.map(resourceOf);
    },
    async cancelReservation(tenantId, id, by, at) {
      const rows = await tx.query<ReservationRow>(
        `update inst.reservations set status = 'cancelled', cancelled_by = $3, cancelled_at = $4
          where tenant_id = $1 and id = $2 and status = 'active' returning ${RESERVATION}`,
        [tenantId, id, by, at],
      );
      return rows[0] ? reservationOf(rows[0]) : null;
    },

    async addClassStaff(s) {
      const rows = await tx.query<StaffRow>(
        `insert into inst.class_staff (tenant_id, class_id, person_id, role, added_by, added_at) values ($1, $2, $3, $4, $5, $6)
         on conflict (tenant_id, class_id, person_id) do nothing returning tenant_id, class_id, person_id, role, added_by, added_at`,
        [s.tenantId, s.classId, s.personId, s.role, s.addedBy, s.addedAt],
      );
      if (rows[0]) return { added: true, staff: staffOf(rows[0]) };
      const was = await tx.query<StaffRow>(
        'select tenant_id, class_id, person_id, role, added_by, added_at from inst.class_staff where tenant_id = $1 and class_id = $2 and person_id = $3',
        [s.tenantId, s.classId, s.personId],
      );
      if (!was[0]) throw new Error('the place is not visible');
      return { added: false, staff: staffOf(was[0]) };
    },
    async classStaff(tenantId, classId) {
      const rows = await tx.query<StaffRow>(
        `select tenant_id, class_id, person_id, role, added_by, added_at from inst.class_staff
          where tenant_id = $1 and class_id = $2 order by added_at, person_id`,
        [tenantId, classId],
      );
      return rows.map(staffOf);
    },
    async classStaffIn(tenantId, classIds) {
      if (!classIds.length) return [];
      const rows = await tx.query<StaffRow>(
        `select tenant_id, class_id, person_id, role, added_by, added_at from inst.class_staff
          where tenant_id = $1 and class_id = any($2::text[]) order by class_id collate "C", added_at, person_id`,
        [tenantId, [...classIds]],
      );
      return rows.map(staffOf);
    },
  };
}
