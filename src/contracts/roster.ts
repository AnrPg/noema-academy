/**
 * Roster import and sources that keep in sync (plan S1-SSO, docs/adr/079), shared by the operations' schemas
 * (catalog/roster.ts), the RosterStore port and its adapters, the roster connectors (src/adapters/roster: the
 * anti-corruption layer of each standard, ADR 021) and the integrations feature.
 *
 *  · A source of a tenant: a school CSV, OneRoster 1.2 as CSV files or over REST, Google Classroom, Microsoft School Data
 *    Sync (read through Microsoft Graph's education API), or a SCIM client. Each connector turns its format into one
 *    canonical Roster: people, classes, enrolments and guardians, keyed by the source's own ids. No vendor format enters
 *    the domain.
 *  · The ExternalIdMap: (tenant, source, kind, external id) → our id, with the fingerprint of what was applied last. A
 *    plan is the difference between a roster and the map, so a second import of the same data plans nothing.
 *  · Preview, then apply: integ.preview_roster_import keeps the roster and its plan as a run; integ.apply_roster_import
 *    applies that run only if the plan is still the same (its digest), so a person always saw what changes before it does.
 *    A source that keeps in sync applies by itself, unless its plan removes more than SYNC_HOLD allows: then it waits for
 *    a person as a preview.
 *  · A person the school took out (their data erased, or their membership ended by hand) goes on the tenant's
 *    suppression list: keyed hashes (HMAC-SHA-256 under the tenant's own salt) of each address and each source's id that
 *    named them, and nothing else. No source brings them back by itself, one connected later included: their add is a
 *    held change in the report until a manager readmits them (integ.readmit_roster_person; phase-4 reviews S1-06,
 *    S1-R2-06). A key no source met for ROSTER_LIMITS.suppressionDays goes.
 */

export const ROSTER_KINDS = ['csv', 'oneroster_csv', 'oneroster_rest', 'google_classroom', 'ms_sds', 'scim'] as const;
export type RosterKind = (typeof ROSTER_KINDS)[number];
/** the kinds read over the network (with a sealed secret), which may keep in sync on a schedule */
export const REMOTE_ROSTER_KINDS: readonly RosterKind[] = ['oneroster_rest', 'google_classroom', 'ms_sds'];

export const ROSTER_SOURCE_ID_PATTERN = '^rsrc_[A-Za-z0-9_-]{6,64}$';
export const ROSTER_RUN_ID_PATTERN = '^rrun_[A-Za-z0-9_-]{6,64}$';
/** a source's own id of a record (OneRoster sourcedId, a Google or Microsoft id, a CSV column); never "|", which joins
 *  two ids into an enrolment's or a guardian link's */
export const EXTERNAL_ID_PATTERN = '^[^\\s\\u0000-\\u001f|]{1,200}$';

export const ROSTER_ROLES = ['learner', 'teacher', 'staff', 'guardian'] as const;
export type RosterRole = (typeof ROSTER_ROLES)[number];

/** A role as OneRoster, Microsoft, Google, SCIM or a school names it (null: none we keep). */
export function roleOf(raw: string): RosterRole | null {
  const r = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, '');
  if (['learner', 'student', 'pupil'].includes(r)) return 'learner';
  if (['teacher', 'aide', 'proctor', 'teachingassistant', 'faculty'].includes(r)) return 'teacher';
  if (['staff', 'administrator', 'sitesadministrator', 'systemadministrator', 'districtadministrator'].includes(r)) return 'staff';
  if (['guardian', 'parent', 'relative'].includes(r)) return 'guardian';
  return null;
}

export const ROSTER_LIMITS = Object.freeze({
  maxPeople: 20_000,
  maxClasses: 2_000,
  maxEnrolments: 100_000,
  /** a CSV (or a OneRoster CSV file) */
  maxCsvBytes: 8 * 1024 * 1024,
  maxName: 120,
  maxSources: 20,
  /** the changes a report lists in one page */
  maxReportPage: 500,
  /** a preview may be applied for this long */
  previewMs: 7 * 24 * 3600_000,
  /** a source keeps in sync every 1 to 168 hours */
  minEveryHours: 1,
  maxEveryHours: 168,
  /** scheduled syncs that may fail in a row before the worker pauses the source (phase-4 review S1-03) */
  maxSyncFailures: 5,
  /**
   * a person on the suppression list stays on it this many days after a source last listed them (045's
   * inst.roster_held; phase-4 review S1-R2-06)
   */
  suppressionDays: 180,
});

/** A key of the tenant's suppression list (045's inst.roster_hmac): an address, lower-case and trimmed, or a source's id. */
export type SuppressionKind = 'e' | 's';
export const suppressionValue = (kind: SuppressionKind, value: string, sourceId = ''): string =>
  kind === 'e' ? value.trim().toLowerCase() : `${sourceId}|${value}`;

/** The domain of the address a person without one gets (a young child): `.invalid` never receives mail (RFC 2606). */
export const NO_MAIL_DOMAIN = 'no-mail.noema.invalid';

/** A sync applies by itself only while it removes at most this share of what the source brought (and at most `max`). */
export const SYNC_HOLD = Object.freeze({ share: 0.1, max: 50 });

export interface RosterPerson {
  readonly externalId: string;
  readonly role: RosterRole;
  readonly givenName: string;
  readonly familyName: string;
  /** null: none (a young child): the account gets an address that never receives mail */
  readonly email: string | null;
  /** the school's year or grade, as the source names it */
  readonly grade: string | null;
}

export interface RosterClass {
  readonly externalId: string;
  readonly title: string;
}

export interface RosterEnrolment {
  readonly classExternalId: string;
  readonly personExternalId: string;
  readonly role: 'learner' | 'teacher';
}

/** a guardian (by the source's id) of a learner */
export interface RosterGuardian {
  readonly guardianExternalId: string;
  readonly learnerExternalId: string;
}

/** A line or record the connector could not read (it is left out; the report names it). */
export interface RosterProblem {
  /** where: "users.csv:14", "row 3", "classes/123" */
  readonly at: string;
  /** what (its words in i18n/inst-sso, inst.sso.roster.problem.<code>) */
  readonly code: string;
  readonly field?: string;
}

export interface Roster {
  readonly people: readonly RosterPerson[];
  readonly classes: readonly RosterClass[];
  readonly enrolments: readonly RosterEnrolment[];
  readonly guardians: readonly RosterGuardian[];
  readonly problems: readonly RosterProblem[];
}

export const MAP_KINDS = ['person', 'class', 'enrolment', 'guardian'] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/** One entry of the ExternalIdMap. */
export interface ExternalIdEntry {
  readonly tenantId: string;
  readonly sourceId: string;
  readonly kind: MapKind;
  readonly externalId: string;
  /** our id: a person, a class, an enrolment; a guardian link's is "<guardian>|<learner>" */
  readonly internalId: string;
  /** the person the entry is about (a person, an enrolment, a guardian link's learner), for erasure; null: a class */
  readonly personId: string | null;
  /** what the source said when it was last applied, by field (the plan's update compares them) */
  readonly values: Readonly<Record<string, string | null>>;
  /** removed: the source no longer has it (its enrolments ended) */
  readonly state: 'active' | 'removed';
  /** the membership (a person) or the class space (a class) was made by this source */
  readonly created: boolean;
  /** the name the source gives it (a person's, a class's), for reports and cards */
  readonly label: string;
  readonly updatedAt: number;
}

/** held: an add of a person the school took out (on the suppression list), and of their enrolments and guardians; it is never
 *  carried out, until a manager readmits the person (phase-4 review S1-06) */
export const CHANGE_ACTIONS = ['add', 'update', 'remove', 'restore', 'held'] as const;
export type ChangeAction = (typeof CHANGE_ACTIONS)[number];

/** One change a plan makes. */
export interface PlannedChange {
  readonly kind: MapKind;
  readonly action: ChangeAction;
  readonly externalId: string;
  /** our id when the map has it */
  readonly internalId: string | null;
  readonly label: string;
  /** what changes, by field (an update) */
  readonly fields?: Readonly<Record<string, { readonly from: string | null; readonly to: string | null }>>;
}

export interface PlanCounts {
  readonly add: number;
  readonly update: number;
  readonly remove: number;
  readonly restore: number;
  /** held changes (S1-06) */
  readonly held: number;
  readonly unchanged: number;
  readonly problems: number;
}

export interface RosterPlan {
  readonly changes: readonly PlannedChange[];
  readonly counts: PlanCounts;
  /** SHA-256 of the changes: apply refuses when the plan it would make now differs */
  readonly digest: string;
}

export const RUN_STATUSES = ['previewed', 'held', 'applied', 'discarded', 'failed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const RUN_TRIGGERS = ['upload', 'sync', 'scim'] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

/** One preview (and its apply) of a source. */
export interface RosterRun {
  readonly id: string;
  readonly tenantId: string;
  readonly sourceId: string;
  readonly trigger: RunTrigger;
  readonly status: RunStatus;
  /** the roster it was planned from (dropped once applied or discarded: the changes stay) */
  readonly roster: Roster | null;
  readonly digest: string;
  readonly counts: PlanCounts;
  readonly problems: readonly RosterProblem[];
  /** why it is held (a sync that removes too much) */
  readonly heldFor: string | null;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly appliedBy: string | null;
  readonly appliedAt: number | null;
}

/** How a source reaches its data (never a secret: a client secret or token is sealed apart). */
export type SourceSettings =
  | { readonly kind: 'csv' }
  | { readonly kind: 'oneroster_csv' }
  | { readonly kind: 'oneroster_rest'; readonly baseUrl: string; readonly tokenUrl: string; readonly clientId: string }
  | { readonly kind: 'google_classroom'; readonly domain: string | null }
  | { readonly kind: 'ms_sds'; readonly directoryTenant: string; readonly clientId: string }
  | { readonly kind: 'scim'; readonly connectionId: string };

export interface RosterSource {
  readonly id: string;
  readonly tenantId: string;
  readonly kind: RosterKind;
  readonly name: string;
  readonly settings: SourceSettings;
  /** the sealed secret of a remote source (a client secret, or a service account's key) */
  readonly secretSealed: string | null;
  /** the unit new class units go under (null: no class units are made) */
  readonly parentUnitId: string | null;
  /** keep in sync every this many hours (null: on request only) */
  readonly everyHours: number | null;
  /** apply a sync by itself (else every sync waits as a preview) */
  readonly autoApply: boolean;
  readonly status: 'active' | 'paused';
  /** the manager whose rights a sync uses */
  readonly connectedBy: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly lastSyncAt: number | null;
  readonly lastRunId: string | null;
  /** the last sync's failure (a code), null when it went through */
  readonly lastError: string | null;
  readonly revision: number;
  /** scheduled syncs that failed in a row (0 after one that went through, or a manager's change); each doubles the wait
   *  before the next try (rosterWaitMs), and at ROSTER_LIMITS.maxSyncFailures the worker pauses the source (phase-4 review
   *  S1-03, S1-R2-04) */
  readonly failures: number;
  /** the last try, whether it went through or not (lastSyncAt: the last that went through; S1-R2-04) */
  readonly lastTriedAt: number | null;
  /** who paused it: a manager, or the worker after maxSyncFailures failures in a row (null while active; S1-R2-04) */
  readonly pausedBy: 'manager' | 'failures' | null;
}

/** How long a scheduled source waits after its last try: its period, doubled for each failure in a row, at most a day
 *  (never less than its period; inst.roster_wait_ms; phase-4 review S1-R2-04). */
export const rosterWaitMs = (everyHours: number, failures: number): number =>
  Math.max(everyHours * 3_600_000, Math.min(everyHours * 3_600_000 * 2 ** Math.min(failures, 10), 86_400_000));

/** What a source's managers are told it needs (notification roster.attention; S1-R2-04). */
export const ROSTER_ATTENTION = ['failing', 'paused', 'manager_left'] as const;
export type RosterAttention = (typeof ROSTER_ATTENTION)[number];

/** The refusals by a rule of the roster (error params.rule; words: i18n/inst-sso, inst.sso.problem.<rule>). */
export const ROSTER_RULES = [
  'plan_changed',
  'run_closed',
  'run_expired',
  'too_large',
  'too_many_members',
  'too_many_sources',
  'no_dpa',
  'source_paused',
  'source_kind',
  'source_unreachable',
  'source_refused',
  'secret_missing',
  'unit_unknown',
  'membership_ended',
  'erasing',
] as const;
export type RosterRule = (typeof ROSTER_RULES)[number];
