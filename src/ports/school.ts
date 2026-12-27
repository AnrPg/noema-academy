/**
 * SchoolStore (plan S1-HIER, docs/adr/075, 076): a tenant's unit tree, the roles given in its units and the roles it
 * defines, the calendars of its units, its branding, its rooms and their reservations, and the co-teachers and
 * assistants of its classes. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there;
 * row-level security (TABLE_POLICIES in src/contracts/authz.ts) and the triggers of cloud/sql/institutions/042_school.sql
 * decide: every member reads the tree, the calendars, the branding and the rooms; a change is a manager's or allowed by a
 * role given in the unit or a unit above it (inst.person_may_in_unit). A write the rules refuse throws; a rule of the
 * tree, the calendar or the staff (SCHOOL_RULES) throws a NoemaError input.constraint with that rule.
 * Memory: src/adapters/memory/school.ts; Postgres: src/adapters/postgres/school.ts. Contract:
 * src/ports/contract/school.contract.ts.
 */
import type {
  Branding,
  CalendarPeriod,
  ClassStaff,
  CustomRole,
  OrgUnit,
  Reservation,
  Resource,
  ResourceKind,
  TermStatus,
  UnitCalendar,
  UnitRole,
} from '../contracts/school.ts';

/** A unit above another, and how many steps up (0: the unit itself). */
export interface UnitStep {
  readonly unitId: string;
  readonly depth: number;
}

export interface ResourceQuery {
  /** only the resources these units keep (with null: also those of the whole tenant) */
  readonly unitIds?: readonly (string | null)[];
  readonly kind?: ResourceKind;
  readonly campus?: string;
  readonly building?: string;
  readonly minCapacity?: number;
}

export interface SchoolStore {
  /* ── the unit tree ───────────────────────────────────────────────────────────────────────────────────────────── */
  /** Keep a new unit (and its paths). Throws input.constraint for a rule of the tree (no_units, parent_archived, …). */
  createUnit(u: OrgUnit): Promise<void>;
  /** A unit of a tenant the person belongs to, or null. */
  unit(tenantId: string, id: string): Promise<OrgUnit | null>;
  /** The tenant's units, archived ones only when asked, by name. */
  units(tenantId: string, options: { readonly archived: boolean }): Promise<readonly OrgUnit[]>;
  /** The unit and every unit above it, nearest first (empty: no such unit). */
  ancestors(tenantId: string, unitId: string): Promise<readonly UnitStep[]>;
  /** The unit and every unit below it, nearest first (empty: no such unit). */
  descendants(tenantId: string, unitId: string): Promise<readonly UnitStep[]>;
  /** The class unit of a class, or null. */
  unitOfClass(tenantId: string, classId: string): Promise<OrgUnit | null>;
  /**
   * Save a changed unit (name, code, parent, status) if its stored revision is still `expected`; false when it moved on
   * or the person may not change it. Throws input.constraint for a rule of the tree (cycle, too_deep, has_active_children).
   */
  saveUnit(u: OrgUnit, expected: number): Promise<boolean>;

  /* ── roles ───────────────────────────────────────────────────────────────────────────────────────────────────── */
  /** Keep a new role of the tenant (expected 0) or a changed one at revision `expected`; false: moved on or not allowed. */
  saveRole(r: CustomRole, expected: number): Promise<boolean>;
  role(tenantId: string, id: string): Promise<CustomRole | null>;
  roles(tenantId: string): Promise<readonly CustomRole[]>;
  /** Give a role in a unit. `added` false: it was given already, and `role` is the one in force. */
  assignRole(r: UnitRole): Promise<{ readonly added: boolean; readonly role: UnitRole }>;
  /** A given role the person may see (in force or ended), or null. */
  unitRole(tenantId: string, id: string): Promise<UnitRole | null>;
  /** End a role in force; null: none the person may end (or ended already). */
  revokeRole(tenantId: string, id: string, by: string, at: number): Promise<UnitRole | null>;
  /** The roles in force that the person may see: in these units (absent: all), of this person (absent: everyone's). */
  unitRoles(tenantId: string, q: { readonly unitIds?: readonly string[]; readonly personId?: string }): Promise<readonly UnitRole[]>;
  /** Whether the person has an enrolment in force in a class whose unit sits in the subtree of `unitId`. */
  learnerInUnit(tenantId: string, unitId: string, personId: string): Promise<boolean>;

  /* ── calendars ───────────────────────────────────────────────────────────────────────────────────────────────── */
  /** A unit's calendar and its periods (null: never defined). */
  calendar(
    tenantId: string,
    unitId: string,
  ): Promise<{ readonly calendar: UnitCalendar; readonly periods: readonly CalendarPeriod[] } | null>;
  /** The calendars of these units with their periods (the ones defined). */
  calendars(
    tenantId: string,
    unitIds: readonly string[],
  ): Promise<readonly { readonly calendar: UnitCalendar; readonly periods: readonly CalendarPeriod[] }[]>;
  /**
   * Replace a unit's calendar and all its periods, if its revision is still `expected` (0: none yet); false: moved on
   * or not allowed. At most one term of a calendar is open (a unique index; the caller checks first).
   */
  saveCalendar(c: UnitCalendar, periods: readonly CalendarPeriod[], expected: number): Promise<boolean>;
  /** Move a term from `from` to `to`; false: not that state, or not allowed (the caller checks no other term is open). */
  setTermStatus(tenantId: string, periodId: string, from: TermStatus, to: TermStatus): Promise<boolean>;
  period(tenantId: string, id: string): Promise<CalendarPeriod | null>;

  /* ── branding ────────────────────────────────────────────────────────────────────────────────────────────────── */
  branding(tenantId: string): Promise<Branding | null>;
  /** Save at revision `expected` (0: none yet); false: moved on or not allowed. */
  saveBranding(b: Branding, expected: number): Promise<boolean>;
  /**
   * An uploaded logo's file goes on the file garbage for a day after its upload's link ends (`until`), removed then unless
   * the branding shows it (phase-4 review S1-R2-10). A manager; false: not one, or the tenant has
   * SCHOOL_LIMITS.logoUploadsPerDay uploads waiting already.
   */
  logoUploaded(tenantId: string, path: string, until: number): Promise<boolean>;
  /** Whether another tenant has verified this domain (inst.domain_taken: the answer only, never which tenant). */
  domainTaken(tenantId: string, domain: string): Promise<boolean>;

  /* ── rooms and reservations ──────────────────────────────────────────────────────────────────────────────────── */
  addResource(r: Resource): Promise<void>;
  resource(tenantId: string, id: string): Promise<Resource | null>;
  resources(tenantId: string, q: ResourceQuery): Promise<readonly Resource[]>;
  /** Keep a reservation; false when it overlaps an active one of the same resource (the exclusion constraint). */
  reserve(r: Reservation): Promise<boolean>;
  reservation(tenantId: string, id: string): Promise<Reservation | null>;
  /** The active reservations of these resources that overlap [from, to), by start. */
  reservations(tenantId: string, resourceIds: readonly string[], from: number, to: number): Promise<readonly Reservation[]>;
  /** The resources matching `q` with no active reservation overlapping [from, to), by name. */
  freeResources(tenantId: string, q: ResourceQuery, from: number, to: number): Promise<readonly Resource[]>;
  /** Cancel an active reservation; null: none the person may cancel. */
  cancelReservation(tenantId: string, id: string, by: string, at: number): Promise<Reservation | null>;

  /* ── a class's staff ─────────────────────────────────────────────────────────────────────────────────────────── */
  /** Add a co-teacher or an assistant; `added` false: they were there already (`staff` is the place they hold). */
  addClassStaff(s: ClassStaff): Promise<{ readonly added: boolean; readonly staff: ClassStaff }>;
  classStaff(tenantId: string, classId: string): Promise<readonly ClassStaff[]>;
  /** The staff of several classes in one read (the school's reports, review S2-R2-10), by class, then as `classStaff`. */
  classStaffIn(tenantId: string, classIds: readonly string[]): Promise<readonly ClassStaff[]>;
}
