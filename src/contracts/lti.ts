/**
 * LTI 1.3 Advantage (plan U1-LTI, docs/adr/092), context C20: shared by the operations' schemas (catalog/lti.ts), the
 * LtiStore and LtiScoreQueue ports and their adapters, the LTI anti-corruption layer (src/adapters/lti) and the
 * integrations feature (src/features/integrations/{domain,application}/lti).
 *
 * Noema Academy is an LTI 1.3 **tool**. A tenant registers each learning platform (an LMS: Moodle, Canvas, Blackboard,
 * Brightspace…) that launches it: the platform's issuer and client id, its OIDC authorisation endpoint, its OAuth 2.0
 * token endpoint and its JWKS, and the deployment ids the tenant answers for (LtiPlatform, LtiDeployment). The wire
 * formats are those of 1EdTech LTI Core 1.3, Deep Linking 2.0, Assignment and Grade Services 2.0 and Names and Role
 * Provisioning Services 2.0, with the 1EdTech Security Framework 1.0 (OIDC third-party login, id_token JWTs signed with
 * RS256 and checked with the platform's JWKS, the client-credentials grant with a JWT bearer assertion). None of them
 * enters a domain: src/adapters/lti reads and writes them, and src/features/integrations/domain/lti turns a launch's
 * claims into the canonical LaunchFacts below.
 *
 *  · A launch's person: the platform's user (its `sub`) is linked to one person of the tenant (LtiUser), made the first
 *    time through Supabase Auth's admin API (S1-SSO's AuthAdmin). An address is trusted only on a domain the tenant has
 *    proved (S1-SSO's verified domains): then the account is that address's, as a school's sign-in would make it; any
 *    other launch gets an account of its own at NO_MAIL_DOMAIN, so a platform can never take over an account elsewhere.
 *  · A launch's course (the `context`) is linked to one class of the tenant (LtiContext), made the first time; the
 *    person is enrolled in it with the role the launch's roles map to (teacher or learner, never a manager).
 *  · A line item (LineItem) ties an assignment of a class to the platform's AGS line item; scores go out through an
 *    outbox of their own (LtiScore) that the worker sends, with retry.
 */
import { NO_MAIL_DOMAIN } from './roster.ts';

export { NO_MAIL_DOMAIN };

export const LTI_PLATFORM_ID_PATTERN = '^lp_[A-Za-z0-9_-]{6,64}$';
export const LTI_LAUNCH_ID_PATTERN = '^ll_[A-Za-z0-9_-]{6,64}$';
export const LTI_LINE_ITEM_ID_PATTERN = '^lli_[A-Za-z0-9_-]{6,64}$';
export const LTI_SCORE_ID_PATTERN = '^lsc_[A-Za-z0-9_-]{6,64}$';
/** a deployment id, a context id, a user's sub, a resource link id: the specs allow up to 255 ASCII characters */
export const LTI_ID_PATTERN = '^[\\x21-\\x7e]{1,255}$';

/** Where the tool's endpoints are served on noema-api. */
export const LTI_PREFIX = '/lti/v1';
export const LTI_PATHS = Object.freeze({
  login: `${LTI_PREFIX}/login`,
  launch: `${LTI_PREFIX}/launch`,
  jwks: `${LTI_PREFIX}/jwks`,
  deepLinkReturn: `${LTI_PREFIX}/deep-link-return`,
});

/** The claims and values of LTI 1.3 and its services (1EdTech LTI Core 1.3 §5, DL 2.0, AGS 2.0, NRPS 2.0). */
export const LTI = Object.freeze({
  version: '1.3.0',
  claim: {
    messageType: 'https://purl.imsglobal.org/spec/lti/claim/message_type',
    version: 'https://purl.imsglobal.org/spec/lti/claim/version',
    deploymentId: 'https://purl.imsglobal.org/spec/lti/claim/deployment_id',
    targetLinkUri: 'https://purl.imsglobal.org/spec/lti/claim/target_link_uri',
    resourceLink: 'https://purl.imsglobal.org/spec/lti/claim/resource_link',
    roles: 'https://purl.imsglobal.org/spec/lti/claim/roles',
    context: 'https://purl.imsglobal.org/spec/lti/claim/context',
    custom: 'https://purl.imsglobal.org/spec/lti/claim/custom',
    launchPresentation: 'https://purl.imsglobal.org/spec/lti/claim/launch_presentation',
    deepLinkingSettings: 'https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings',
    contentItems: 'https://purl.imsglobal.org/spec/lti-dl/claim/content_items',
    data: 'https://purl.imsglobal.org/spec/lti-dl/claim/data',
    agsEndpoint: 'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint',
    nrpsService: 'https://purl.imsglobal.org/spec/lti-nrps/claim/namesroleservice',
  },
  message: {
    resourceLink: 'LtiResourceLinkRequest',
    deepLinkingRequest: 'LtiDeepLinkingRequest',
    deepLinkingResponse: 'LtiDeepLinkingResponse',
  },
  scope: {
    lineItem: 'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem',
    lineItemRead: 'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem.readonly',
    resultRead: 'https://purl.imsglobal.org/spec/lti-ags/scope/result.readonly',
    score: 'https://purl.imsglobal.org/spec/lti-ags/scope/score',
    members: 'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly',
  },
  media: {
    lineItem: 'application/vnd.ims.lis.v2.lineitem+json',
    lineItems: 'application/vnd.ims.lis.v2.lineitemcontainer+json',
    score: 'application/vnd.ims.lis.v1.score+json',
    members: 'application/vnd.ims.lti-nrps.v2.membershipcontainer+json',
  },
  /** the client assertion type of the JWT bearer grant (RFC 7523) */
  assertionType: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
  /** the custom parameter our deep-linked resource links carry: what they open */
  targetParam: 'noema_target',
  /** the custom parameter of a deep-linked item the teacher asked to open in a new tab (value `window`) */
  openParam: 'noema_open',
});

export const LTI_MESSAGE_TYPES = [LTI.message.resourceLink, LTI.message.deepLinkingRequest] as const;
export type LtiMessageType = (typeof LTI_MESSAGE_TYPES)[number];

/**
 * Why a launch is refused at the wire (the launch page names it, words inst.lti.launch.<rule>): the 1EdTech
 * certification's known bad payloads each have theirs.
 */
export const LAUNCH_RULES = [
  'no_platform',
  'switched_off',
  'state',
  'state_expired',
  'browser',
  'not_jwt',
  'no_kid',
  'unknown_kid',
  'algorithm',
  'signature',
  'issuer',
  'audience',
  'azp',
  'expired',
  'issued_at',
  'nonce',
  'replayed',
  'deployment',
  'message_type',
  'version',
  'resource_link',
  'roles',
  'user',
  'target_link_uri',
  'deep_linking_settings',
  'registrar_gone',
  'too_many_members',
  'role_not_in_class',
  'unavailable',
  // a refusal before the launch is read (phase-5 review 2 S1-R2-02): too many logins of one platform this minute, a
  // body larger than a launch can be
  'busy',
  'too_large',
] as const;
export type LaunchRule = (typeof LAUNCH_RULES)[number];

/** Why an LTI operation is refused (params.rule of input.constraint; words inst.lti.problem.<rule>). */
export const LTI_RULES = [
  'erasing',
  'not_a_person',
  'url',
  'issuer_taken',
  'no_deployments',
  'launch_used',
  'launch_expired',
  'not_deep_linking',
  'not_instructor',
  'already_answered',
  'no_items',
  'not_in_class',
  'no_line_item_service',
  'no_members_service',
  'not_linked',
  'no_grades',
  'keys_unset',
  'registrar_gone',
  'platform_refused',
  'platform_unreachable',
  'no_key',
  // the class list a sync would apply now is not the one previewed (phase-5 review S1-20)
  'plan_changed',
] as const;
export type LtiRule = (typeof LTI_RULES)[number];

export const LTI_LIMITS = Object.freeze({
  /** a platform's health names at most this many classes with refused or waiting grades */
  healthClasses: 5,
  /** a login's state (and the browser's cookie) lasts this long */
  stateMs: 600_000,
  /** a launch the app has not taken by then is over */
  launchMs: 600_000,
  /** a deep-linking request may be answered for this long */
  deepLinkMs: 3_600_000,
  /** the id_token's clock skew, and how old its iat may be */
  leewayMs: 60_000,
  maxIdTokenAgeMs: 600_000,
  /** a deep-linking response or a client assertion is valid this long */
  responseMs: 300_000,
  /** the platform's JWKS is kept this long, and read again at most this often on an unknown kid */
  jwksCacheMs: 600_000,
  jwksRetryMs: 30_000,
  maxIdTokenBytes: 64 * 1024,
  /** the body of a form a stranger posts (the login, the launch, the deep-linking return): an id_token and its state */
  maxFormBytes: 80 * 1024,
  /**
   * The logins of one platform a minute, per API process (phase-5 review 2 S1-R2-02): counted per registered platform,
   * never per address (a campus is one address behind its NAT, and a lecture hall clicks the link at once), high enough
   * for a hall of 1,500 within the minute; a login past it gets the localized launch page `busy` (429).
   */
  loginsPerPlatformMinute: 3000,
  maxUrl: 2000,
  maxDeployments: 50,
  maxPlatforms: 20,
  maxItems: 20,
  maxTitle: 200,
  /** NRPS pages read in one query (each the platform's own size) */
  maxMemberPages: 20,
  maxMembers: 5000,
  /** a score is tried this often before it fails for good; waits between tries (ms) */
  maxAttempts: 8,
  retryMs: [60_000, 300_000, 900_000, 3_600_000, 3_600_000 * 3, 3_600_000 * 6, 3_600_000 * 12],
  /**
   * The worker's sending (phase-5 review S1-12): a platform's scores are claimed this many at a time (a score takes up to
   * four calls of 15 s, so a share ends well inside the 10 minutes after which a claim is taken again), sent this many
   * at a time per platform, this many platforms at a time; a platform that does not answer stops its run (its other
   * scores go back untried, due again in a minute). A platform that answers is claimed again, share after share, until
   * the run has gone on scoreRunMs (phase-5 review 2 S1-R2-08: one share a minute held a university's one LMS to 600
   * grades an hour); a share claimed by then still ends long before the next run's claim could take it again.
   */
  scoresPerPlatform: 10,
  scoreConcurrency: 2,
  platformConcurrency: 8,
  scoreRunMs: 45_000,
  /** a token of the platform is used until this long before it ends */
  tokenMarginMs: 60_000,
  /** what a score is worth by default when the assignment has no points */
  defaultScoreMaximum: 100,
  /** a course's class list: the syncs it remembers, how often the worker syncs it, and how soon a launch syncs it again */
  maxRosterLog: 20,
  rosterEveryMs: 86_400_000,
  rosterAtLaunchMs: 3_600_000,
  /** the health of a platform counts the people who launched in this long */
  healthWindowMs: 7 * 86_400_000,
});

export const PLATFORM_STATUSES = ['active', 'disabled'] as const;
export type PlatformStatus = (typeof PLATFORM_STATUSES)[number];

/** A learning platform a tenant registered (LtiPlatform). */
export interface LtiPlatform {
  readonly id: string;
  readonly tenantId: string;
  /** the platform's issuer (`iss` of its id_tokens) */
  readonly issuer: string;
  /** our client id at the platform (`aud` of its id_tokens; `iss` and `sub` of our messages to it) */
  readonly clientId: string;
  /** the platform's OIDC authorisation endpoint (the login's redirect) */
  readonly authLoginUrl: string;
  /** the platform's OAuth 2.0 token endpoint (AGS and NRPS) */
  readonly authTokenUrl: string;
  /** the platform's public keys */
  readonly jwksUrl: string;
  /** the `aud` of our client assertions when the platform names one (null: its token endpoint) */
  readonly tokenAudience: string | null;
  /** the manager the launches act for (the tool's work in the tenant: links, classes, enrolments) */
  readonly registeredBy: string;
  readonly status: PlatformStatus;
  readonly revision: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** A deployment of the tool in a platform that the tenant answers for (LtiDeployment). */
export interface LtiDeployment {
  readonly tenantId: string;
  readonly platformId: string;
  readonly deploymentId: string;
  readonly createdAt: number;
}

/** A platform's user linked to a person of the tenant. */
export interface LtiUser {
  readonly tenantId: string;
  readonly platformId: string;
  readonly sub: string;
  readonly personId: string;
  readonly createdAt: number;
  readonly lastLaunchAt: number;
}

export const ROSTER_TRIGGERS = ['manual', 'auto', 'launch'] as const;
export type RosterTrigger = (typeof ROSTER_TRIGGERS)[number];

/** One sync of a course's class list (integ.lti_apply_members): what changed, or why it could not run. */
export interface RosterSyncEntry {
  readonly at: number;
  readonly trigger: RosterTrigger;
  readonly joined: number;
  readonly left: number;
  readonly same: number;
  /** members of the course on the platform who have not launched yet (no person here) */
  readonly waiting: number;
  /** why it did not run (an LTI rule or an error code); null: it ran */
  readonly error: string | null;
}

/** A platform's course (context) linked to a class, with its service endpoints as the last launch gave them. */
export interface LtiContext {
  readonly tenantId: string;
  readonly platformId: string;
  readonly contextId: string;
  readonly classId: string;
  /** NRPS: the context's membership URL (null: the platform offers none) */
  readonly membershipsUrl: string | null;
  /** AGS: the context's line items URL (null: none) */
  readonly lineItemsUrl: string | null;
  /** AGS scopes the platform grants in this context */
  readonly agsScopes: readonly string[];
  /** the class list follows the platform's by itself (nightly, and at a launch) */
  readonly rosterSync: boolean;
  /** the last syncs of the class list, newest first (at most LTI_LIMITS.maxRosterLog) */
  readonly rosterLog: readonly RosterSyncEntry[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** What a launch or an office changes of a course's link; each field left out stays as it is (review S1-03). */
/** What changes of a course's link: a field left out stays; a service given as null (or no scopes) is cleared (S1-R2-14). */
export interface LtiContextPatch {
  readonly classId?: string;
  readonly membershipsUrl?: string | null;
  readonly lineItemsUrl?: string | null;
  readonly agsScopes?: readonly string[];
  readonly rosterSync?: boolean;
  readonly updatedAt: number;
}

/** How a platform is doing, from what Noema keeps (integ.list_lti_platforms). */
export interface LtiPlatformHealth {
  /** people who launched since the window's start, and the last launch */
  readonly people: number;
  readonly lastLaunchAt: number | null;
  /** courses linked; of them, with a gradebook service and with a class-list service */
  readonly courses: number;
  readonly gradeCourses: number;
  readonly rosterCourses: number;
  /** courses whose class list follows the platform, and the last sync of any */
  readonly rosterSyncing: number;
  readonly lastRosterAt: number | null;
  readonly lastRosterError: string | null;
  /** deep-linking requests answered in the last day, gradebook columns */
  readonly picks: number;
  readonly lineItems: number;
  /** the scores by status; the oldest waiting one (its creation), the last sent */
  readonly pending: number;
  readonly failed: number;
  readonly sent: number;
  readonly oldestPendingAt: number | null;
  readonly lastSentAt: number | null;
  /** the classes with refused or waiting grades, most refused first (at most LTI_LIMITS.healthClasses; review 2 S2-R2-16) */
  readonly gradeClasses: readonly { readonly classId: string; readonly failed: number; readonly pending: number }[];
}

/** A course whose class list is due a sync by the worker, with the manager it acts as. */
export interface DueRoster {
  readonly tenantId: string;
  readonly classId: string;
  readonly registeredBy: string;
}

/** An assignment of a class tied to the platform's line item (LineItem). */
export interface LtiLineItem {
  readonly id: string;
  readonly tenantId: string;
  readonly platformId: string;
  readonly classId: string;
  readonly contextId: string;
  readonly assignmentId: string;
  /** the platform's line item URL (null: not made yet; the worker makes it through the context's line items URL) */
  readonly lineItemUrl: string | null;
  readonly label: string;
  readonly scoreMaximum: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Where a launch takes the person in the app. */
export type LaunchTarget =
  | { readonly kind: 'class'; readonly classId: string }
  | { readonly kind: 'assignment'; readonly classId: string; readonly assignmentId: string }
  | { readonly kind: 'home' };

/** The canonical facts of a launch, as the anti-corruption layer reads them from a verified id_token. */
export interface LaunchFacts {
  /** the platform's issuer and our client id there, as the id_token named them */
  readonly issuer: string;
  readonly clientId: string;
  readonly messageType: LtiMessageType;
  readonly deploymentId: string;
  readonly sub: string;
  /** what the platform's roles map to in the class: never a manager */
  readonly role: 'teacher' | 'learner';
  readonly roles: readonly string[];
  readonly name: string | null;
  readonly email: string | null;
  readonly locale: string | null;
  readonly context: { readonly id: string; readonly title: string } | null;
  readonly resourceLinkId: string | null;
  readonly targetLinkUri: string;
  /** what our own deep-linked item asked to open (`custom.noema_target`): `class` or `assignment:<id>` */
  readonly target: string | null;
  readonly ags: { readonly lineItemsUrl: string | null; readonly lineItemUrl: string | null; readonly scopes: readonly string[] } | null;
  readonly nrps: { readonly membershipsUrl: string } | null;
  readonly deepLinking: {
    readonly returnUrl: string;
    readonly acceptTypes: readonly string[];
    readonly acceptMultiple: boolean;
    readonly data: string | null;
  } | null;
  /** where the platform asks to go back to (launch_presentation.return_url) */
  readonly returnUrl: string | null;
  /**
   * where the launch shows (our deep-linked item's custom.noema_open, else launch_presentation.document_target): a new tab
   * (window) or inside the platform's page (iframe); null: the platform did not say. Absent in a launch kept before it.
   */
  readonly presentation?: 'window' | 'iframe' | null;
}

/** A verified launch the app takes once (integ.lti_launch). */
export interface LtiLaunch {
  readonly id: string;
  readonly tenantId: string;
  readonly platformId: string;
  /** the id_token's nonce: a second launch with it is a replay */
  readonly nonce: string;
  /** the person the platform's user is linked to (null until linked) */
  readonly personId: string | null;
  readonly facts: LaunchFacts;
  readonly createdAt: number;
  readonly expiresAt: number;
  /** when integ.lti_launch took it (null: not yet) */
  readonly usedAt: number | null;
  /** the class it went to (when it had a context) */
  readonly classId: string | null;
  /** when a deep-linking response was signed for it */
  readonly answeredAt: number | null;
}

export const SCORE_STATUSES = ['pending', 'sending', 'sent', 'failed'] as const;
export type ScoreStatus = (typeof SCORE_STATUSES)[number];

/** A score waiting for, or sent to, a platform (the outbox of grades). */
export interface LtiScore {
  readonly id: string;
  readonly tenantId: string;
  readonly platformId: string;
  readonly lineItemId: string;
  readonly classId: string;
  readonly learnerId: string;
  /** the platform's user id of the learner */
  readonly userSub: string;
  /** the score as a fraction in basis points (0–10 000), from the gradebook */
  readonly score: number;
  /** the grade entry it came from */
  readonly entryId: string;
  readonly status: ScoreStatus;
  readonly attempts: number;
  readonly nextAt: number;
  readonly httpStatus: number | null;
  readonly error: string | null;
  readonly requestedBy: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** A score the worker claimed, with what sending it needs. */
export interface ScoreWork {
  readonly score: LtiScore;
  readonly platform: LtiPlatform;
  readonly lineItem: LtiLineItem;
  /** the context's line items URL (to make the line item when it is not made yet) */
  readonly lineItemsUrl: string | null;
}

/**
 * The role a launch's roles give in the class (LTI Core 1.3 §5.3.7, A.2; phase-5 review S1-02), the least privileged
 * reading when they conflict:
 *  · Learner of the context (or any of its sub-roles) learns, whatever else the roles say;
 *  · Instructor of the context and its sub-roles (TeachingAssistant among them, also as the short name) teach;
 *  · Mentor (a parent, a guardian, an advisor: Canvas's Observer), ContentDeveloper and Administrator of the context have
 *    no role in a class: null, and the launch is refused (`role_not_in_class`) — a guardian follows a child through the
 *    tenant's own guardian relation, never as the class's staff;
 *  · an unknown, an institution or a system role, or none at all, learns (the certification's valid launches).
 * Short names ("Instructor") count as their context role. Nobody becomes a manager.
 */
export function roleOfLti(roles: readonly string[]): 'teacher' | 'learner' | null {
  const principals = new Set<string>();
  for (const raw of roles) {
    const r = raw.trim();
    const membership = /^http:\/\/purl\.imsglobal\.org\/vocab\/lis\/v2\/membership(?:\/(\w+))?#(\w+)$/.exec(r);
    // a sub-role counts as its principal role (membership/Instructor#TeachingAssistant is an Instructor)
    if (membership) principals.add(membership[1] ?? membership[2] ?? '');
    else if (/^\w+$/.test(r)) principals.add(r);
  }
  if (principals.has('TeachingAssistant')) principals.add('Instructor');
  if (principals.has('Learner')) return 'learner';
  if (principals.has('Instructor')) return 'teacher';
  if (principals.has('Mentor') || principals.has('ContentDeveloper') || principals.has('Administrator')) return null;
  return 'learner';
}
