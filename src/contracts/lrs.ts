/**
 * A school's learning record store (plan S1-LRS, docs/adr/097; proposal code Λ3), context C20: shared by the operations'
 * schemas (catalog/lrs.ts), the LrsStore and LrsQueue ports and their adapters, and the feature
 * (src/features/integrations/{domain,application}/lrs).
 *
 *  · One LRS per school: its statements resource (https, a public name), the xAPI version it speaks (1.0.3 or 2.0.0) and
 *    its credentials (the key and secret of HTTP Basic). The credentials are sealed with the server's key before they reach
 *    the database (NOEMA_SECRETS_KEY) and are never shown back; only the worker opens them, to send.
 *  · Data minimisation: the actor is a pseudonym per school by default (an HMAC of the learner's id under a key made for
 *    the school; rotating the key gives every learner a new pseudonym), or the learner's id from the school's own roster
 *    (S1-SSO) when the school asks for it; never a name or an e-mail. The school chooses which kinds of statement go (handed
 *    in, attended, scored; scored is off unless chosen) and on what basis: the school's own task, or only the learners
 *    whose consent to `learning_data` is in force (I1-CONS).
 *  · Out only: the app's learning events become statements in the worker's send queue, tried again on failure, each
 *    recorded (what was sent, when, the LRS's answer); the statement itself is dropped once sent (the record keeps its id,
 *    verb and activity). A manager pauses sending, resumes it, or removes the LRS (its queue is cancelled; the record stays
 *    until the retention category `lrs_statements` takes it).
 */

/** what the school's LRS speaks: the header X-Experience-API-Version */
export const XAPI_VERSIONS = ['1.0.3', '2.0.0'] as const;
export type XapiVersion = (typeof XAPI_VERSIONS)[number];

/** who the actor of a statement is: a pseudonym per school (default), or the learner's id in the school's roster */
export const LRS_ACTORS = ['pseudonym', 'roster_id'] as const;
export type LrsActor = (typeof LRS_ACTORS)[number];

/** the kinds of statement, each from one learning event of the app (LRS_EVENT_KINDS) */
export const LRS_KINDS = ['submitted', 'attended', 'scored'] as const;
export type LrsKind = (typeof LRS_KINDS)[number];
/** sent unless the school chooses otherwise: scores go only when chosen */
export const DEFAULT_LRS_KINDS: readonly LrsKind[] = ['submitted', 'attended'];

/** on what basis statements go: the school's own task, or only the learners whose consent to learning_data is in force */
export const LRS_BASES = ['school', 'consent'] as const;
export type LrsBasis = (typeof LRS_BASES)[number];

export const LRS_STATUSES = ['active', 'paused'] as const;
export type LrsStatus = (typeof LRS_STATUSES)[number];

/** a statement in the send queue: waiting, being sent, sent, failed for good, cancelled (the LRS removed or paused long) */
export const LRS_STATEMENT_STATUSES = ['pending', 'sending', 'sent', 'failed', 'cancelled'] as const;
export type LrsStatementStatus = (typeof LRS_STATEMENT_STATUSES)[number];

/** what each kind's statement is about */
export const LRS_OBJECTS = ['assignment', 'lesson', 'grade'] as const;
export type LrsObject = (typeof LRS_OBJECTS)[number];

/** The app's events that become statements, and the kind each gives (the worker's subscriber reads only these). */
export const LRS_EVENT_KINDS: Readonly<Record<string, LrsKind>> = Object.freeze({
  'noema.assign.SubmissionReceived.v1': 'submitted',
  'noema.class.AttendanceRecorded.v1': 'attended',
  'noema.grade.GradeRecorded.v1': 'scored',
});
export const LRS_EVENT_TYPES: readonly string[] = Object.freeze(Object.keys(LRS_EVENT_KINDS));

/** The xAPI verbs (ADL's vocabulary and Activity Streams), with their English display. */
export const LRS_VERBS: Readonly<Record<LrsKind, { readonly id: string; readonly display: string }>> = Object.freeze({
  submitted: { id: 'http://activitystrea.ms/schema/1.0/submit', display: 'submitted' },
  attended: { id: 'http://adlnet.gov/expapi/verbs/attended', display: 'attended' },
  scored: { id: 'http://adlnet.gov/expapi/verbs/scored', display: 'scored' },
});
/** The activity types of the objects and of the class a statement is grouped in. */
export const LRS_ACTIVITY_TYPES: Readonly<Record<LrsObject | 'class', string>> = Object.freeze({
  assignment: 'http://adlnet.gov/expapi/activities/assessment',
  lesson: 'http://adlnet.gov/expapi/activities/meeting',
  grade: 'http://adlnet.gov/expapi/activities/assessment',
  class: 'http://adlnet.gov/expapi/activities/course',
});

/** The tries of a statement that failed for a reason that may pass: then failed for good. */
export const LRS_MAX_ATTEMPTS = 8;
/** How long after each failed try the next one comes (ms): 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h. */
export const LRS_RETRY_MS: readonly number[] = Object.freeze([60_000, 300_000, 1_800_000, 7_200_000, 21_600_000, 43_200_000, 86_400_000]);

export const LRS_LIMITS = Object.freeze({
  maxEndpoint: 500,
  maxKey: 200,
  maxSecret: 500,
  maxHomePage: 200,
  /** statements in one POST to the LRS */
  batch: 50,
  /** the rows of the record one call reads */
  maxList: 200,
  /** statements put back in the queue by one retry */
  maxRetry: 5000,
});

export const LRS_STATEMENT_ID_PATTERN = '^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

/** A school's LRS, as the managers read it (the credentials and the pseudonym key never). */
export interface LrsConfig {
  readonly tenantId: string;
  /** the LRS's xAPI base (its statements resource is `<endpoint>/statements`) */
  readonly endpoint: string;
  readonly version: XapiVersion;
  readonly actor: LrsActor;
  /** the account homePage of the actor, and the base of the activities' ids */
  readonly homePage: string;
  readonly kinds: readonly LrsKind[];
  readonly basis: LrsBasis;
  readonly status: LrsStatus;
  /** the first characters of the key, to recognise it (never the secret) */
  readonly keyHint: string;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
  /** the worker's last word: the last statements accepted, the last failure and its reason */
  readonly lastSentAt: number | null;
  readonly lastError: string | null;
  readonly lastErrorAt: number | null;
}

/** What a manager writes: the sealed credentials and pseudonym key go with it (the store never gives them back). */
export interface LrsSecrets {
  /** "key:secret", sealed (null: it stays as it is) */
  readonly credentials: string | null;
  /** 32 random bytes as hex, sealed (null: it stays as it is) */
  readonly pseudonymKey: string | null;
}

/** One statement in the send queue and the record of what was sent. */
export interface LrsStatement {
  /** the statement's id (a UUID made from what it says: the same event gives the same id, an LRS keeps it once) */
  readonly id: string;
  readonly tenantId: string;
  readonly eventId: string;
  readonly learnerId: string;
  readonly classId: string | null;
  readonly kind: LrsKind;
  readonly object: LrsObject;
  readonly objectId: string;
  /** scored: the score in basis points of the full mark */
  readonly score: number | null;
  /** when it happened */
  readonly occurredAt: number;
  readonly status: LrsStatementStatus;
  readonly attempts: number;
  readonly dueAt: number;
  readonly sentAt: number | null;
  readonly lastStatus: number | null;
  readonly lastError: string | null;
  readonly createdAt: number;
}

/** The counts of the record, for the screen's card. */
export interface LrsCounts {
  readonly pending: number;
  readonly sent: number;
  readonly failed: number;
  readonly cancelled: number;
}

/** What the worker claims: the statements due of one school, with what it needs to send them. */
export interface LrsBatch {
  readonly tenantId: string;
  readonly endpoint: string;
  readonly version: XapiVersion;
  readonly actor: LrsActor;
  readonly homePage: string;
  /** sealed (LrsSecrets) */
  readonly credentials: string;
  readonly pseudonymKey: string;
  readonly statements: readonly (LrsStatement & { readonly rosterId: string | null })[];
}

/** One statement of an xAPI export (integ.export_xapi): what the queue would say of a learning fact, with its learner's roster id. */
export interface LrsExportFact {
  /** the id the queue gives the same statement (inst.lrs_statement_id): an LRS that has it keeps it once */
  readonly id: string;
  readonly learnerId: string;
  readonly classId: string | null;
  readonly kind: LrsKind;
  readonly object: LrsObject;
  readonly objectId: string;
  readonly score: number | null;
  readonly occurredAt: number;
  /** the learner's id in the school's roster (null: none) */
  readonly rosterId: string | null;
}

/**
 * What an xAPI export of a class reads (LrsStore.exportSource, a manager's): the school's actor and homePage, its pseudonym
 * key still sealed (opened by the API only to make the pseudonyms; the credentials are never read), and the facts.
 */
export interface LrsExportSource {
  readonly actor: LrsActor;
  readonly homePage: string;
  readonly pseudonymKey: string;
  /** in order of when they happened, at most the limit asked for */
  readonly facts: readonly LrsExportFact[];
}

/** A statement as xAPI has it (the part this app writes). */
export interface XapiStatement {
  readonly id: string;
  readonly actor: { readonly objectType: 'Agent'; readonly account: { readonly homePage: string; readonly name: string } };
  readonly verb: { readonly id: string; readonly display: Readonly<Record<string, string>> };
  readonly object: {
    readonly objectType: 'Activity';
    readonly id: string;
    readonly definition: { readonly type: string };
  };
  readonly result?: { readonly score: { readonly scaled: number } };
  readonly context?: {
    readonly platform: string;
    readonly contextActivities?: {
      readonly grouping: readonly {
        readonly objectType: 'Activity';
        readonly id: string;
        readonly definition: { readonly type: string };
      }[];
    };
  };
  readonly timestamp: string;
}

/**
 * Why an LRS call is refused (input.constraint, params.rule): each has its words in i18n/inst-lrs (inst.lrs.problem.<rule>).
 */
export const LRS_RULES = ['endpoint', 'home_page', 'no_secrets', 'credentials_needed', 'not_configured', 'erasing'] as const;
export type LrsRule = (typeof LRS_RULES)[number];

/**
 * A statement's id from the hex of a hash (at least 32 digits): a UUID of version 8 (RFC 9562, made by the application), so
 * the same statement always has the same id (an LRS that has it already keeps it once).
 */
export function uuidOfHash(hex: string): string {
  const h = hex
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '')
    .padEnd(32, '0');
  const variant = ((parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The key a statement's id is the hash of: tenant, kind, object, learner (and a handed-in version). */
export const statementKey = (s: Pick<LrsStatement, 'tenantId' | 'kind' | 'objectId' | 'learnerId'>, version = 1): string =>
  `${s.tenantId}|${s.kind}|${s.objectId}|${s.learnerId}|${String(version)}`;

/** The default homePage of a school's actors and activities. */
export const defaultHomePage = (tenantId: string): string => `https://noema-academy.com/xapi/${tenantId}`;
