/**
 * A school's structure (plan S1-HIER, docs/adr/075, 076), shared by the operations' schemas (catalog/school.ts), the
 * SchoolStore port and its adapters, and the org and identity features.
 *
 *  · The unit tree: one root per tenant (kind `school`: the school, centre or university itself), then sections,
 *    departments and other units in any depth, and class units as leaves, each linked to one class space of phase 2
 *    (`classId`). A unit is archived, never deleted; a move keeps its id. The closure table `inst.org_unit_paths` holds
 *    every (ancestor, descendant, depth) pair, so "every unit above Y" and "every unit below X" are one keyed read.
 *  · Roles per unit: a role given to a member in a unit holds in that unit and every unit below it, never above it or
 *    beside it. A role is a built-in one that may be given in a unit (UNIT_BUILTIN_ROLES in authz.ts) or one the tenant
 *    defines (`rl_…`: a name and the unit actions it allows).
 *  · The academic calendar of a unit: its school days of the week and its periods (terms, holidays, exam periods,
 *    events), each with a colour; periods may overlap. A unit's calendar is its own and those of every unit above it.
 *  · Branding: the tenant's logo and accent colour (contrast checked), and its own domain once verified. It never
 *    replaces a person's own character or theme: the app shows the logo and uses the accent for the tenant's chrome.
 *  · Rooms and other resources, with a place on a campus, in a building, on a floor and on a floor plan; reservations
 *    never overlap for one resource (an exclusion constraint in the database).
 */

export const UNIT_ID_PATTERN = '^ou_[A-Za-z0-9_-]{6,64}$';
export const ROLE_ID_PATTERN = '^rl_[A-Za-z0-9_-]{6,64}$';
export const UNIT_ROLE_ID_PATTERN = '^ur_[A-Za-z0-9_-]{6,64}$';
export const PERIOD_ID_PATTERN = '^cp_[A-Za-z0-9_-]{6,64}$';
export const RESOURCE_ID_PATTERN = '^rs_[A-Za-z0-9_-]{6,64}$';
export const RESERVATION_ID_PATTERN = '^rv_[A-Za-z0-9_-]{6,64}$';
/** a colour as #rrggbb */
export const COLOUR_PATTERN = '^#[0-9a-fA-F]{6}$';
/** a calendar day, YYYY-MM-DD */
export const DAY_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

/** The kinds of unit: the root (the school, centre or university itself), sections, departments, other groupings and classes. */
export const UNIT_KINDS = ['school', 'section', 'department', 'other', 'class'] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

export const SCHOOL_LIMITS = Object.freeze({
  maxName: 120,
  maxCode: 32,
  /** the deepest a unit sits below the root */
  maxDepth: 12,
  maxUnits: 5000,
  maxRoleName: 80,
  maxRoles: 100,
  maxPeriods: 200,
  maxPeriodName: 120,
  /** the longest a period lasts, in days */
  maxPeriodDays: 400,
  maxResourceName: 120,
  maxPlace: 80,
  maxCapacity: 10_000,
  /** the longest a reservation lasts */
  maxReservationMs: 24 * 3600_000,
  maxReservationTitle: 200,
  /** the widest window a list of reservations or a search for a free resource spans */
  maxWindowMs: 31 * 24 * 3600_000,
  maxDomain: 253,
  maxLogoRef: 500,
  /** a logo uploaded as a picture (platform.upload_logo, phase-4 review S3-19) */
  maxLogoBytes: 512_000,
  /** uploads of a logo a tenant may have waiting at a time, each a day after its link ends (phase-4 review S1-R2-10) */
  logoUploadsPerDay: 20,
  /** the contrast the accent keeps with white text on it and with the white page (WCAG 2.1 AA, normal text) */
  minContrast: 4.5,
});

/** the pictures a logo may be uploaded as (platform.upload_logo) */
export const LOGO_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** the file store's bucket of uploaded logos; a logo there is the ref `vault:branding/<path>` */
export const LOGO_BUCKET = 'branding';

export interface OrgUnit {
  readonly id: string;
  readonly tenantId: string;
  /** null: the root */
  readonly parentId: string | null;
  readonly kind: UnitKind;
  readonly name: string;
  /** a short code the school uses (null: none) */
  readonly code: string | null;
  /** a class unit's class space (phase 2, class_spaces); null for every other kind */
  readonly classId: string | null;
  readonly status: 'active' | 'archived';
  readonly createdBy: string;
  readonly createdAt: number;
  readonly archivedAt: number | null;
  readonly updatedAt: number;
  readonly revision: number;
}

/** A role a tenant defines: its name and the unit actions it allows (UNIT_ACTIONS of authz.ts). */
export interface CustomRole {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  readonly actions: readonly string[];
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly revision: number;
}

/** A role given to a member in a unit: it holds there and in every unit below. */
export interface UnitRole {
  readonly id: string;
  readonly tenantId: string;
  readonly unitId: string;
  readonly personId: string;
  /** a built-in unit role (admin, teacher, staff) or a custom role's id (rl_…) */
  readonly role: string;
  readonly grantedBy: string;
  readonly grantedAt: number;
  readonly revokedBy: string | null;
  readonly revokedAt: number | null;
}

export const PERIOD_KINDS = ['term', 'holiday', 'exam_period', 'event'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];
export const TERM_STATUSES = ['planned', 'open', 'closed'] as const;
export type TermStatus = (typeof TERM_STATUSES)[number];

export interface CalendarPeriod {
  readonly id: string;
  readonly tenantId: string;
  /** the unit whose calendar it is */
  readonly unitId: string;
  readonly kind: PeriodKind;
  readonly name: string;
  /** the first and the last day, both included, in the tenant's time zone */
  readonly startsOn: string;
  readonly endsOn: string;
  readonly colour: string;
  /** a term's state (null for every other kind) */
  readonly status: TermStatus | null;
}

export interface UnitCalendar {
  readonly tenantId: string;
  readonly unitId: string;
  /** the ISO weekdays lessons are held on (1 Monday … 7 Sunday) */
  readonly schoolDays: readonly number[];
  readonly updatedBy: string;
  readonly updatedAt: number;
  /** grows by one on every save (0: never defined) */
  readonly revision: number;
}

/** The school days of a calendar nobody defined: Monday to Friday. */
export const DEFAULT_SCHOOL_DAYS: readonly number[] = Object.freeze([1, 2, 3, 4, 5]);

/**
 * The colours a new period is given when the person picks none: a random one of these, preferring those the calendar
 * does not use yet. Each is dark enough for white text and light enough to tell from the others.
 */
export const PERIOD_PALETTE: readonly string[] = Object.freeze([
  '#1f6feb',
  '#8250df',
  '#bf3989',
  '#cf222e',
  '#bc4c00',
  '#9a6700',
  '#1a7f37',
  '#0e7c86',
  '#57606a',
  '#6639ba',
  '#953800',
  '#116329',
]);

export const DOMAIN_STATUSES = ['none', 'pending', 'verified'] as const;
export type DomainStatus = (typeof DOMAIN_STATUSES)[number];

export interface Branding {
  readonly tenantId: string;
  /** the logo: a file of the tenant's vault or an https URL (null: none) */
  readonly logo: string | null;
  /** #rrggbb (null: the app's own) */
  readonly accent: string | null;
  readonly domain: string | null;
  readonly domainStatus: DomainStatus;
  /** what the TXT record must say (null: no domain) */
  readonly domainToken: string | null;
  readonly domainVerifiedAt: number | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** The DNS name the verification record sits under, and its text. */
export const domainRecordName = (domain: string): string => `_noema-verify.${domain}`;
export const domainRecordValue = (token: string): string => `noema-verify=${token}`;

export const RESOURCE_KINDS = ['room', 'lab', 'hall', 'equipment', 'other'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

/** Where a resource is: its campus, building and floor, and its point on that floor's plan (0–1 from the top left). */
export interface ResourcePlace {
  readonly campus: string | null;
  readonly building: string | null;
  readonly floor: string | null;
  /** the floor plan's picture: a file of the tenant's vault or an https URL */
  readonly plan: string | null;
  readonly x: number | null;
  readonly y: number | null;
}

export interface Resource {
  readonly id: string;
  readonly tenantId: string;
  /** the unit that keeps it (null: the whole tenant) */
  readonly unitId: string | null;
  readonly kind: ResourceKind;
  readonly name: string;
  readonly capacity: number | null;
  readonly place: ResourcePlace;
  readonly createdBy: string;
  readonly createdAt: number;
}

export interface Reservation {
  readonly id: string;
  readonly tenantId: string;
  readonly resourceId: string;
  /** epoch ms, [startsAt, endsAt) */
  readonly startsAt: number;
  readonly endsAt: number;
  readonly title: string;
  /** the class it is for (null: none) */
  readonly classId: string | null;
  readonly reservedBy: string;
  readonly reservedAt: number;
  readonly status: 'active' | 'cancelled';
  readonly cancelledBy: string | null;
  readonly cancelledAt: number | null;
}

export const CLASS_STAFF_ROLES = ['coteacher', 'assistant'] as const;
export type ClassStaffRole = (typeof CLASS_STAFF_ROLES)[number];

/**
 * A co-teacher or an assistant of a class. A co-teacher counts as one of its teachers (inst.person_in_class with
 * teacher), an assistant as one of its members: they see the class and help, they do not grade.
 */
export interface ClassStaff {
  readonly tenantId: string;
  readonly classId: string;
  readonly personId: string;
  readonly role: ClassStaffRole;
  readonly addedBy: string;
  readonly addedAt: number;
}

/**
 * Why a change of the school's structure is refused (input.constraint, params.rule): each has its words in
 * i18n/inst-school (inst.school.problem.<rule>).
 */
export const SCHOOL_RULES = [
  'no_units',
  'root_exists',
  'no_root',
  'root_kind',
  'parent_archived',
  'parent_class',
  'class_needs_class',
  'class_linked',
  'class_unknown',
  'too_deep',
  'too_many_units',
  'cycle',
  'move_root',
  'archive_root',
  'has_active_children',
  'unit_archived',
  'role_unknown',
  'role_not_member',
  'role_actions',
  'role_name_taken',
  // a tenant's own role may not allow the wellbeing actions: only the counsellor and the wellbeing alert reviewer (docs/adr/097)
  'wellbeing_roles',
  // nobody gives themselves a wellbeing role (phase-4 review S1-01)
  'wellbeing_self',
  'period_dates',
  'period_too_long',
  'period_colour',
  'school_days',
  'term_open_elsewhere',
  'term_not_planned',
  'term_not_open',
  'term_removed_open',
  'not_a_term',
  'contrast',
  'logo',
  'too_many_uploads',
  'domain',
  'domain_taken',
  'no_domain',
  'domain_unverified',
  'place',
  'reservation_span',
  'reservation_past',
  'double_booking',
  'staff_role',
  'staff_not_member',
  'erasing',
] as const;
export type SchoolRule = (typeof SCHOOL_RULES)[number];
