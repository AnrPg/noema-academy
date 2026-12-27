/**
 * Roster import and sources that keep in sync (plan S1-SSO, docs/adr/079).
 *
 *  · RosterStore: a tenant's roster sources, their runs (a preview and its apply) with the planned changes, the
 *    ExternalIdMap, and the enrolments a source makes (inst.enrolments rows with no invitation). It runs inside a tenancy
 *    unit of work, as the person named there: a tenant's managers keep all of it (TABLE_POLICIES in src/contracts/authz.ts,
 *    cloud/sql/institutions/045_sso_roster.sql). Memory: src/adapters/memory/roster.ts; Postgres:
 *    src/adapters/postgres/roster.ts. Contract: src/ports/contract/roster.contract.ts.
 *  · RosterDue: the worker's question, outside any person's unit of work — which sources are due a sync, and as whom.
 *  · RosterConnector: reads a source into the canonical Roster — the anti-corruption layer of each standard (ADR 021):
 *    src/adapters/roster (a school CSV, OneRoster 1.2 CSV and REST, Google Classroom, Microsoft Graph for School Data
 *    Sync). A failure is a NoemaError: dependency.unavailable (params.rule source_unreachable) or auth.forbidden
 *    (source_refused).
 */
import type { Enrolment } from '../contracts/enrolment.ts';
import type { Role } from '../contracts/tenancy.ts';
import type { ExternalIdEntry, PlannedChange, Roster, RosterRun, RosterSource } from '../contracts/roster.ts';
import type { AsyncResult } from '../kernel/result.ts';

/** What a SCIM change names: external ids of people, addresses (lower case), external ids of classes. */
export interface MapWant {
  readonly people: readonly string[];
  readonly emails: readonly string[];
  readonly classes: readonly string[];
}

/** The active people, classes and enrolments of a source's map. */
export interface MapSize {
  readonly people: number;
  readonly classes: number;
  readonly enrolments: number;
}

/** The line of history an enrolment a source ends keeps (inst.enrolment_changes, docs/adr/077). */
export interface RosterEndHistory {
  /** the change's id (ec_…) */
  readonly changeId: string;
  /** the reason, sealed by the FieldCipher for the context `tenant|changeId|reason` (ROSTER_END_REASON) */
  readonly reasonSealed: string;
  /** the manager the run acts for */
  readonly changedBy: string;
}

export interface RosterStore {
  sources(tenantId: string): Promise<readonly RosterSource[]>;
  source(tenantId: string, id: string): Promise<RosterSource | null>;
  /** Keep a new source (expected 0) or a changed one at revision `expected`; false: moved on or not allowed. */
  saveSource(s: RosterSource, expected: number): Promise<boolean>;

  /** The ExternalIdMap of a source (every entry, removed ones too). */
  map(tenantId: string, sourceId: string): Promise<readonly ExternalIdEntry[]>;
  /**
   * The part of a source's map that one SCIM change can touch (phase-4 reviews S1-09, S1-R2-12), closed so that it plans
   * like a whole roster: the people asked for (by external id, or by the address their entry keeps) with every
   * enrolment and guardian link of theirs, and the classes asked for with every enrolment of theirs; then the classes
   * and the people those enrolments and links name (their entries alone). Removed entries too.
   */
  mapSlice(tenantId: string, sourceId: string, want: MapWant): Promise<readonly ExternalIdEntry[]>;
  /** How many active people, classes and enrolments a source's map holds (the limits of ROSTER_LIMITS). */
  mapSize(tenantId: string, sourceId: string): Promise<MapSize>;
  /**
   * Hold the source until the unit of work ends: another unit of work that holds it waits (a SCIM client's requests that
   * arrive together are planned and applied one after the other, each on the map the last one left: phase-4 review S1-05).
   */
  lockSource(tenantId: string, sourceId: string): Promise<void>;
  /**
   * The person's membership ended by hand (iam.remove_member): every source of the tenant forgets them, and the tenant's
   * suppression list keeps keyed hashes of their ids and addresses instead, so that no source brings them back by
   * itself (phase-4 reviews S1-06, S1-R2-06). A manager of the tenant, once the membership ended; the count of entries
   * that went (0: nothing done).
   */
  suppress(tenantId: string, personId: string, now: number): Promise<number>;
  /**
   * Which of the people a source lists are on the tenant's suppression list (by this source's id for them, or by their
   * address): their external ids. Each one found stays on the list ROSTER_LIMITS.suppressionDays more, and this
   * source's id joins them, so that readmit by it lifts the hold. A manager of the tenant (anyone else: none).
   */
  held(
    tenantId: string,
    sourceId: string,
    people: readonly { readonly externalId: string; readonly email: string | null }[],
    now: number,
  ): Promise<readonly string[]>;
  /** A manager readmits a person the source holds: everything the list keeps of them goes. false: none. */
  readmit(tenantId: string, sourceId: string, externalId: string): Promise<boolean>;
  /** Add or replace entries of the map (by tenant, source, kind and external id). */
  saveEntries(entries: readonly ExternalIdEntry[]): Promise<void>;
  /**
   * The names the tenant's sources give the current learners of a class, for their sign-in cards: a teacher of the class
   * or a manager (no one else: an empty map). Only the given and family name, never the rest of a map entry.
   */
  cardNames(tenantId: string, classId: string): Promise<ReadonlyMap<string, { readonly givenName: string; readonly familyName: string }>>;

  /** Keep a run (a new one, or its new state); with `changes`, its planned changes replace those kept. */
  saveRun(r: RosterRun, changes?: readonly PlannedChange[]): Promise<void>;
  run(tenantId: string, id: string): Promise<RosterRun | null>;
  /** A source's runs, newest first. */
  runs(tenantId: string, sourceId: string, limit: number): Promise<readonly RosterRun[]>;
  /** A page of a run's changes, in plan order. */
  changes(tenantId: string, runId: string, offset: number, limit: number): Promise<readonly PlannedChange[]>;

  /** An enrolment a source makes (no invitation); refused unless a manager of the tenant. */
  enrol(e: Enrolment): Promise<void>;
  /**
   * End an enrolment in force — one a source made, or one of a person whose membership the source ends — at `at` (state
   * withdrawn), and keep its line of history with it (S1-ENR: every change
   * of an enrolment has a reason and a row of inst.enrolment_changes): action withdraw, from the state it was in, by
   * `history.changedBy` with the sealed reason. false: none in force (nothing kept).
   */
  endEnrolment(tenantId: string, id: string, at: number, history: RosterEndHistory): Promise<boolean>;
  /**
   * Bring back an ended membership with these roles (a source brings back a person it removed); a manager of the tenant.
   * false: no ended membership of the person.
   */
  activateMembership(tenantId: string, personId: string, roles: readonly Role[], now: number): Promise<boolean>;
}

export interface DueSource {
  readonly tenantId: string;
  readonly sourceId: string;
  /** the manager whose rights the sync uses */
  readonly connectedBy: string;
}

export interface RosterDue {
  /**
   * The active sources whose next sync is due (a schedule: the later of the last sync and the last try, plus rosterWaitMs),
   * soonest first: only those of a tenant whose switch `sso` is on and whose manager (connectedBy) is still an active
   * manager, not being erased. A scheduled source whose manager left is marked `manager_left`, once, and the tenant's
   * managers are told (roster.attention; phase-4 review S1-R2-04).
   */
  due(now: number, limit: number): Promise<readonly DueSource[]>;
  /**
   * A scheduled sync failed: the source's last try is now with this reason (its last sync stays), one more failure in a
   * row; at ROSTER_LIMITS.maxSyncFailures it is paused by its failures. The managers are told at the first failure in a
   * row and at the pause (phase-4 review S1-03, S1-R2-04).
   */
  failed(tenantId: string, sourceId: string, now: number, error: string): Promise<void>;
}

export interface ConnectorInput {
  /** a school CSV (kind csv) */
  readonly csv?: string;
  /** OneRoster CSV files by name (orgs.csv, users.csv, classes.csv, enrollments.csv …; kind oneroster_csv) */
  readonly files?: Readonly<Record<string, string>>;
  /** the source's opened secret (remote kinds) */
  readonly secret: string | null;
}

export interface RosterConnector {
  read(source: RosterSource, input: ConnectorInput): AsyncResult<Roster>;
}
