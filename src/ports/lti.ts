/**
 * LTI 1.3 Advantage (plan U1-LTI, docs/adr/092).
 *
 *  · LtiStore: a tenant's learning platforms and their deployments, the links of the platforms' users to people and of
 *    their courses to classes, the line items, the launches waiting to be taken, and the outbox of scores. It runs inside
 *    a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 *    src/contracts/authz.ts, cloud/sql/institutions/056_lti.sql) decides: the tenant's managers keep platforms, links and
 *    launches (a launch acts for the manager who registered its platform); a person reads their own launch and link; a
 *    class's teachers read its course link and line items and queue its scores. One question comes from a caller who is
 *    nobody yet — which platform a login names (`findPlatform`, inst.lti_platform_find, security definer).
 *    Memory: src/adapters/memory/lti.ts; Postgres: src/adapters/postgres/lti.ts. Contract: src/ports/contract/lti.contract.ts.
 *  · LtiScoreQueue: the worker's, outside any person's unit of work — the scores that are due, with what sending them
 *    needs, and what became of each try (inst.lti_score_claim, inst.lti_score_finish).
 *  · LtiToolKeys: the tool's own RSA keys (NOEMA_LTI_KEYS, a ring: the first signs, every one is published), which sign
 *    deep-linking responses, client assertions and the login's state, and are served as the tool's JWKS.
 *  · LtiAdvantage: an Abstract Factory of the LTI Advantage services for one platform — its launches (the id_token checked
 *    with its JWKS), its OAuth 2.0 tokens, AGS and NRPS — the anti-corruption layer of src/adapters/lti.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type {
  DueRoster,
  LaunchRule,
  LtiContext,
  LtiContextPatch,
  LtiDeployment,
  LtiLaunch,
  LtiLineItem,
  LtiPlatform,
  LtiPlatformHealth,
  LtiScore,
  LtiUser,
  RosterSyncEntry,
  ScoreStatus,
  ScoreWork,
} from '../contracts/lti.ts';

export interface FoundPlatform {
  readonly platform: LtiPlatform;
  readonly deploymentIds: readonly string[];
}

export interface LtiStore {
  /* ── platforms and deployments (the tenant's managers) ─────────────────────────────────────────────────────────── */
  platforms(tenantId: string): Promise<readonly LtiPlatform[]>;
  platform(tenantId: string, id: string): Promise<LtiPlatform | null>;
  /**
   * Keep a new platform (expected 0) or a change of the one at revision `expected`; false: it moved on (or the person may
   * not). Throws input.constraint rule issuer_taken when another platform has its issuer and client id.
   */
  savePlatform(p: LtiPlatform, expected: number): Promise<boolean>;
  deployments(tenantId: string, platformId: string): Promise<readonly LtiDeployment[]>;
  /** The platform's deployments become exactly these (those gone are removed; the new ones added at `at`). */
  setDeployments(tenantId: string, platformId: string, deploymentIds: readonly string[], at: number): Promise<void>;
  /**
   * Anyone may ask (a login, a launch): the active platform with this issuer and client id (null: none, or the tenant's
   * switch `lti` is off), with its deployment ids. A login may leave the client id out (null): then the issuer's only
   * active platform (null when there are several).
   */
  findPlatform(issuer: string, clientId: string | null): Promise<FoundPlatform | null>;
  /**
   * How the platform is doing (the managers'): people who launched since `since`, courses and their services and class
   * lists, deep-linking requests answered since `picksSince`, line items, and the scores by status.
   */
  health(tenantId: string, platformId: string, since: number, picksSince: number): Promise<LtiPlatformHealth>;

  /* ── links ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
  user(platformId: string, sub: string): Promise<LtiUser | null>;
  /** The platform's users linked to these people (all of the platform's: null). */
  usersOf(tenantId: string, platformId: string, personIds: readonly string[] | null): Promise<readonly LtiUser[]>;
  /** Keep a link (a new one, or its last launch). */
  saveUser(u: LtiUser): Promise<void>;
  context(platformId: string, contextId: string): Promise<LtiContext | null>;
  /** The course a class is linked to (null: none the person may read). */
  contextOfClass(tenantId: string, classId: string): Promise<LtiContext | null>;
  /**
   * Serialise the launches and class-list syncs of one course until the unit of work ends (phase-5 review S1-03): the
   * first launches into a new course make one class, and one person is enrolled once.
   */
  lockContext(platformId: string, contextId: string): Promise<void>;
  /**
   * Link a course to a class when nobody has linked it yet; the course's link as it is kept (another launch's when it won:
   * then its class, not `c.classId`).
   */
  linkContext(c: LtiContext): Promise<LtiContext>;
  /** Change only what the patch names of a course's link (never its roster log); false: no such link the caller may change. */
  updateContext(platformId: string, contextId: string, patch: LtiContextPatch): Promise<boolean>;
  /** Put a sync's entry first in the course's class-list log, the oldest beyond LTI_LIMITS.maxRosterLog dropped. */
  logRoster(platformId: string, contextId: string, entry: RosterSyncEntry, at: number): Promise<void>;

  /* ── line items ────────────────────────────────────────────────────────────────────────────────────────────────── */
  lineItem(tenantId: string, classId: string, assignmentId: string): Promise<LtiLineItem | null>;
  /** A class's line items, oldest first. */
  lineItemsOfClass(tenantId: string, classId: string): Promise<readonly LtiLineItem[]>;
  /** Keep a line item (by id: new or changed). */
  saveLineItem(l: LtiLineItem): Promise<void>;

  /* ── launches ──────────────────────────────────────────────────────────────────────────────────────────────────── */
  /** Keep a verified launch; false when the platform's nonce was used by a launch already (a replay). */
  addLaunch(l: LtiLaunch): Promise<boolean>;
  launch(tenantId: string, id: string): Promise<LtiLaunch | null>;
  /** Keep a changed launch, only while it still has `usedAt` and `answeredAt` as given (compare-and-swap); false: moved on. */
  saveLaunch(l: LtiLaunch, was: { readonly usedAt: number | null; readonly answeredAt: number | null }): Promise<boolean>;

  /* ── the outbox of scores ──────────────────────────────────────────────────────────────────────────────────────── */
  addScores(s: readonly LtiScore[]): Promise<void>;
  /** A line item's scores, newest first. */
  scores(tenantId: string, lineItemId: string): Promise<readonly LtiScore[]>;
  /** A class's scores, newest first. */
  scoresOfClass(tenantId: string, classId: string): Promise<readonly LtiScore[]>;
}

export interface LtiRosterDue {
  /**
   * The worker's (inst.lti_roster_due): the courses whose class list follows the platform and whose last sync is older
   * than `every` (or none), of active platforms of tenants whose switch `lti` is on, oldest first.
   */
  due(now: number, every: number, limit: number): Promise<readonly DueRoster[]>;
}

export interface ScoreOutcome {
  readonly status: Exclude<ScoreStatus, 'sending'>;
  readonly at: number;
  /** pending again: when */
  readonly retryAt: number | null;
  readonly httpStatus: number | null;
  readonly error: string | null;
  /** the line item the platform made for it (it had none) */
  readonly lineItemUrl: string | null;
}

export interface LtiScoreQueue {
  /**
   * Claim up to `limit` scores that are due (pending and due, or claimed by a stopped worker 10 minutes ago), of active
   * platforms of tenants whose switch `lti` is on, oldest first, at most `perPlatform` of one platform (S1-12: one
   * platform's backlog does not fill a claim); with `platformId`, only that platform's (S1-R2-08: a platform that answers
   * is claimed again within the run); each try's number goes up by one.
   */
  claim(now: number, limit: number, perPlatform: number, platformId?: string | null): Promise<readonly ScoreWork[]>;
  /** What became of a claimed try; false when the claim is no longer this try's. */
  finish(id: string, attempt: number, o: ScoreOutcome): Promise<boolean>;
  /**
   * Put a claimed score back untried (its platform stopped answering in this run, S1-12): pending, due at `retryAt`, the
   * try not counted; false when the claim is no longer this try's.
   */
  release(id: string, attempt: number, at: number, retryAt: number): Promise<boolean>;
}

/** A public key of the tool, as a JWK (RFC 7517). */
export interface ToolJwk {
  readonly kty: 'RSA';
  readonly kid: string;
  readonly alg: 'RS256';
  readonly use: 'sig';
  readonly n: string;
  readonly e: string;
}

export interface LtiToolKeys {
  /** A JWT of these claims, signed RS256 with the ring's first key (its kid in the header). */
  sign(claims: Readonly<Record<string, unknown>>): Promise<string>;
  /** The claims of a JWT this tool signed with any key of its ring (null: not ours, or altered); exp is the caller's. */
  verify(jwt: string): Promise<Record<string, unknown> | null>;
  /** The public keys, for the tool's JWKS. */
  jwks(): Promise<readonly ToolJwk[]>;
}

/** The id_token of a launch, its signature checked with the platform's JWKS. */
export interface VerifiedIdToken {
  readonly header: Readonly<Record<string, unknown>>;
  readonly claims: Readonly<Record<string, unknown>>;
}

export interface AgsLineItem {
  readonly id: string;
  readonly label: string;
  readonly scoreMaximum: number;
  readonly resourceId: string | null;
}

export interface AgsScore {
  readonly userId: string;
  readonly scoreGiven: number;
  readonly scoreMaximum: number;
  /** ISO 8601 with milliseconds */
  readonly timestamp: string;
}

export interface NrpsMember {
  readonly userId: string;
  readonly roles: readonly string[];
  readonly status: 'Active' | 'Inactive' | 'Deleted';
}

/** One call to a platform's service: what it answered, or why it could not (rule platform_refused / unreachable). */
export interface LtiServices {
  /** Check a launch's id_token: its header and signature against the platform's JWKS (claims are the domain's). */
  verifyIdToken(
    jwt: string,
  ): Promise<{ readonly ok: true; readonly token: VerifiedIdToken } | { readonly ok: false; readonly rule: LaunchRule }>;
  /** AGS: the context's line items of this resource id (or all). */
  lineItems(lineItemsUrl: string, resourceId: string | null): AsyncResult<readonly AgsLineItem[]>;
  /** AGS: make a line item; its URL. */
  createLineItem(lineItemsUrl: string, item: Omit<AgsLineItem, 'id'> & { readonly tag: string }): AsyncResult<AgsLineItem>;
  /** AGS: post a score to a line item; the HTTP status the platform answered. */
  postScore(lineItemUrl: string, score: AgsScore): AsyncResult<number>;
  /** NRPS: the context's members, page after page (Link rel="next"), up to `maxPages`; complete: every page was read. */
  members(
    membershipsUrl: string,
    maxPages: number,
  ): AsyncResult<{ readonly members: readonly NrpsMember[]; readonly complete: boolean; readonly contextId: string | null }>;
}

/** The Abstract Factory: the services of one platform (its keys, tokens and endpoints kept apart from any other's). */
export interface LtiAdvantage {
  forPlatform(p: LtiPlatform): LtiServices;
}
