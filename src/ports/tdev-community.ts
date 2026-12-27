/**
 * CommunityStore (plan TD1-SIM, code Τ5, docs/adr/100): a teacher's study entries, progress records (derived, with their
 * history) and badges; peer observations; practice groups. It runs inside a tenancy unit of work (src/ports/tenancy.ts),
 * as the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts,
 * cloud/sql/institutions/062_tdev_community.sql) decides:
 *  · study entries, progress records, the progress head and badges are the person's alone (no manager, nobody else);
 *  · an observation is read only by the person observed and the observer; the observed asks, the observer answers once;
 *  · practice groups and their members are read by the tenant's teaching staff (owner, admin, teacher); a person joins and
 *    leaves only themselves.
 * Nothing is deleted but by erasure, except a membership of a group (leaving it).
 */
import type {
  Colleague,
  GroupMember,
  Observation,
  PracticeGroup,
  ProgressHead,
  ProgressRecord,
  SourceStamp,
  StudyEntry,
  TeacherBadge,
} from '../contracts/tdev-community.ts';

export interface CommunityStore {
  // ── progress ──
  /** Keep a study entry (refused unless it is the person's own). */
  addStudy(e: StudyEntry): Promise<void>;
  /** The person's study entries in the tenant, oldest first. */
  studies(tenantId: string): Promise<readonly StudyEntry[]>;
  /**
   * How many source rows the person has and when each kind last changed: their runs (any status, by update), their study
   * entries, and (`plans`) their own published lesson plans (by publication); null for plans when not asked.
   */
  progressStamp(tenantId: string, plans: boolean): Promise<SourceStamp>;
  /**
   * Hold the person's progress fold in the tenant until the transaction ends, so two folds at once (the training home asks
   * for the rehearsal and the progress side by side) do not both append the same changed records; read the head again
   * after it (docs/adr/100).
   */
  lockProgress(tenantId: string): Promise<void>;
  /** The person's head (null: never folded). */
  progressHead(tenantId: string): Promise<ProgressHead | null>;
  /** Write the person's head (one per person and tenant: replaces it). */
  saveProgressHead(h: ProgressHead): Promise<void>;
  /** Keep new records (never changed; the latest per unit is the current one). */
  addProgressRecords(rs: readonly ProgressRecord[]): Promise<void>;
  /** The person's current records: the latest per unit (by computedAt, then id). */
  progressRecords(tenantId: string): Promise<readonly ProgressRecord[]>;
  /** One unit's records, the newest first (its history). */
  progressHistory(tenantId: string, unit: string, limit: number): Promise<readonly ProgressRecord[]>;
  /** Keep a badge (refused unless the person's own; one per unit and criteria version: a second throws). */
  addBadge(b: TeacherBadge): Promise<void>;
  /** The person's badges in the tenant, oldest first. */
  badges(tenantId: string): Promise<readonly TeacherBadge[]>;

  // ── peer observation ──
  /** Keep a request (the person is the one observed; status requested, revision 1). */
  addObservation(o: Observation): Promise<void>;
  /** An observation the person is in (null: none, or not theirs). */
  observation(id: string): Promise<Observation | null>;
  /**
   * The observer's answer (declined or submitted) from the revision read; false when it moved on or the person is not its
   * observer. Only the status, notes, comment, time and revision change.
   */
  answerObservation(o: Observation, expectedRevision: number): Promise<boolean>;
  /** The observations the person is in (asked by them or of them), newest first. */
  observations(tenantId: string, limit: number): Promise<readonly Observation[]>;
  /**
   * The tenant's teaching staff among these people (active owners, admins, teachers), with their display names; answered
   * only to a member of the teaching staff (otherwise empty).
   */
  colleagues(tenantId: string, personIds: readonly string[]): Promise<readonly Colleague[]>;
  /**
   * The tenant's teaching staff whose display name holds `q` (any case), but the person, by name then id, at most `limit`;
   * answered only to a member of the teaching staff (otherwise empty).
   */
  findColleagues(tenantId: string, q: string, limit: number): Promise<readonly Colleague[]>;

  // ── practice groups ──
  /** The tenant's groups, by subject. */
  groups(tenantId: string): Promise<readonly PracticeGroup[]>;
  /**
   * Keep a new group (created by the person); false when its subject has one already (two people starting the same
   * subject's group at once: the second joins the first's; review R1-11).
   */
  addGroup(g: PracticeGroup): Promise<boolean>;
  /** Join a group (the person themselves); false when already in it. */
  join(m: GroupMember): Promise<boolean>;
  /** Leave a group; false when not in it. */
  leave(tenantId: string, groupId: string): Promise<boolean>;
  /** The members of the tenant's groups (of one group, when given), oldest first. */
  members(tenantId: string, groupId?: string): Promise<readonly GroupMember[]>;
}
