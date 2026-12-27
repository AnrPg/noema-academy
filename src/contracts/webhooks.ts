/**
 * Webhooks (plan P0-HOOK, docs/adr/034; Standard Webhooks, https://www.standardwebhooks.com): a tenant's managers
 * subscribe an endpoint of theirs to kinds of the tenant's events; the worker sends each one signed, tries again when
 * the endpoint is busy or down, and sends it again on request with the same id. Shared by the operations' schemas, the
 * WebhookStore port and its adapters, and the integrations feature.
 *
 *  · Only events that carry ids only and are not about a learner's learning can leave (WEBHOOK_EVENTS): what a tenant
 *    sees of a learner's learning goes through a share contract (ADR 024), never through a webhook.
 *  · Default-deny (phase-4 review S1-02): an event leaves only when a reviewer marked its catalogue entry `webhook: true`;
 *    a new event never does until then. The contexts and kinds below are never marked (webhooks.test.ts checks it).
 *  · A marked event declares every field of its data in its catalogue schema (`additionalProperties: false`); only those
 *    fields leave (webhookEvent), the memory outbox refuses an event that carries another, and a field that names a person
 *    is allowed only where WEBHOOK_PERSON_FIELDS says why (phase-4 review S1-R2-01).
 *  · The body is Standard Webhooks' `{ type, timestamp, data }`, with the CloudEvent as data; `webhook-id` is the event's
 *    id, so a replay is recognisable as the same message.
 */
import { EVENT_CATALOG } from './events/cloudevents.ts';

export const WEBHOOK_ID_PATTERN = '^wh_[A-Za-z0-9_-]{6,64}$';
export const WEBHOOK_DELIVERY_ID_PATTERN = '^wd_[A-Za-z0-9_-]{6,80}$';
/** contexts of a learner's learning (C13 learning log, C14 evidence, C15 the learner's model), of a person's rights
 *  (C21: consent records, erasure and export requests, which name the person exercising them), of a teacher's own
 *  practice (C18 teacher development: rehearsals, runs, diagnoses, theirs alone, docs/adr/062, 063: a manager would learn
 *  when, how often and how far a named teacher practised, phase-3 review S1-04) and of the agents (C16: wellbeing alerts
 *  and their history, early warnings, proposals; docs/adr/091, 097, phase-4 review S1-02): never by webhook */
export const WEBHOOK_CLOSED_CONTEXTS: ReadonlySet<string> = new Set(['C13', 'C14', 'C15', 'C16', 'C18', 'C21']);
/** events of open contexts that never leave: a person's own business, and what names a learner or a child with their needs,
 *  their presence, their answers or their marks (phase-4 review S1-02) */
export const WEBHOOK_NEVER: ReadonlySet<string> = new Set([
  'NotificationPreferencesSet',
  'NotificationsRead',
  'NotificationDispatched',
  'PushSubscribed',
  'PushUnsubscribed',
  // a teacher's prediction for their class is theirs alone (docs/adr/064); the class names its teachers (S1-04)
  'ClassPredictionRecorded',
  // the learners an exam's accommodations apply to (special needs, GDPR art. 9); an excused absence (often medical)
  'AccommodationApplied',
  'AbsenceExcused',
  // a child's sign-in and their picture cards
  'ChildSignedIn',
  'ChildCredentialsIssued',
  'ChildCredentialReset',
  // a learner's appeal, their answers, marks and diagnosis, their oral, their anonymous evaluation
  'AppealFiled',
  'LiveAnswerSubmitted',
  'CriterionMarked',
  'OralStarted',
  'ExamDiagnosisApproved',
  'EvaluationSubmitted',
  // who read a conversation, who booked an office hour, a learner's record changed, a learner's own what-if
  'ConversationRead',
  'SlotBooked',
  'StudentRecordUpdated',
  'WhatIfScenarioSaved',
  // a named learner's own adjustments: an extension, their own version, an excusal (special needs or medical, as
  // AccommodationApplied) (phase-4 review S1-R2-01)
  'AssignmentVariantSet',
  'ExtensionGranted',
  // a minor and their family: a guardian asked for consent, a guardian linked, a relation (guardian_of, teacher_of) that
  // names the learner (S1-R2-01)
  'GuardianConsentRequested',
  'GuardianLinked',
  'RelationAdded',
  'RelationRemoved',
  // a person's own rights request and a learner's own portfolio export, as C21's (S1-R2-01)
  'LearningExportRequested',
  'PortfolioExportRequested',
  // a named learner opening a tool, the outcome of a learner's appeal, a learner's transcript (S1-R2-01)
  'LtiLaunched',
  'AppealResolved',
  'AppealUnderReview',
  'TranscriptIssued',
  // a report about one learner's learning, to the family or the client (C9, C12; S1-R2-01)
  'ProgressReportCreated',
  'ProgressReportUpdated',
  'ReportTextDrafted',
  'ProgressReportReviewed',
  'ProgressReportPublished',
  'ReportPreviewed',
  'ReportSent',
]);
/** The fields of a marked event's data that name a person, and why each may leave (phase-4 review S1-R2-01, docs/adr/034):
 *  `roster` — the school's own roster, the facts a student information system keeps (who is enrolled where, admitted,
 *  graduated, a member, a role); `staff` — a member of staff named in their own work; `client` — a tutor's client in their
 *  own books. Any other field that names a person keeps the event closed (webhooks.test.ts checks every marked schema). */
export const WEBHOOK_PERSON_FIELDS: Readonly<Record<string, { readonly field: string; readonly why: 'roster' | 'staff' | 'client' }>> =
  Object.freeze({
    EnrolmentActivated: { field: 'personId', why: 'roster' },
    EnrolmentArchived: { field: 'personId', why: 'roster' },
    EnrolmentChanged: { field: 'personId', why: 'roster' },
    EnrolmentDropped: { field: 'personId', why: 'roster' },
    EnrolmentSuspended: { field: 'personId', why: 'roster' },
    EnrolmentTransferred: { field: 'personId', why: 'roster' },
    EnrolmentWithdrawn: { field: 'personId', why: 'roster' },
    StudentGraduated: { field: 'personId', why: 'roster' },
    ProgrammeAdmitted: { field: 'personId', why: 'roster' },
    InvitationAccepted: { field: 'personId', why: 'roster' },
    MembershipChanged: { field: 'personId', why: 'roster' },
    RoleAssigned: { field: 'personId', why: 'roster' },
    RoleRevoked: { field: 'personId', why: 'roster' },
    AssistantAdded: { field: 'personId', why: 'staff' },
    CoteacherAdded: { field: 'personId', why: 'staff' },
    OfficeHoursPublished: { field: 'staffId', why: 'staff' },
    ProfilePublished: { field: 'personId', why: 'staff' },
    TutorAvailabilitySet: { field: 'tutorId', why: 'staff' },
    BookingConfirmed: { field: 'clientId', why: 'client' },
    ChargeRecorded: { field: 'clientId', why: 'client' },
    ClientAdded: { field: 'clientId', why: 'client' },
    ClientNoteAdded: { field: 'clientId', why: 'client' },
    PaymentPending: { field: 'clientId', why: 'client' },
    PaymentRecorded: { field: 'clientId', why: 'client' },
    RefundRecorded: { field: 'clientId', why: 'client' },
  });
/** A field name that names a person (checked against WEBHOOK_PERSON_FIELDS). */
export const PERSON_FIELD_RE =
  /(person|learner|student|child|ward|minor|guardian|staff|tutor|client|member|marker|author|teacher|user)(Id|Ids)?$/i;
/** The names of the events a webhook may subscribe to: those a reviewer marked (`webhook: true`). */
export const WEBHOOK_EVENTS: readonly string[] = Object.freeze(
  EVENT_CATALOG.filter(e => e.webhook === true)
    .map(e => e.name)
    .sort(),
);
export const MAX_WEBHOOKS_PER_TENANT = 20;

/** Standard Webhooks' schedule: the waits before tries 2 to 7 (then the delivery fails). */
export const WEBHOOK_RETRY_MS: readonly number[] = [5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000];
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_MS.length + 1;
/** a replay sends at most this many deliveries at once */
export const MAX_REPLAY = 1000;
/** a subscription whose every try failed for this long is stopped (reason 'failing'; Standard Webhooks; S1-26) */
export const WEBHOOK_FAILING_DAYS = 5;
/** … and only after at least this many tries in a row failed (a counter reset by a success; phase-2 review R2-S1-15), as
 *  inst.finish_webhook (031) */
export const WEBHOOK_FAILING_TRIES = 10;

export type WebhookStatus = 'active' | 'disabled';
export interface WebhookSubscription {
  readonly id: string;
  readonly tenantId: string;
  readonly url: string;
  readonly events: readonly string[];
  readonly description: string;
  readonly status: WebhookStatus;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly disabledAt: number | null;
  /** why it stopped: 'unsubscribed', 'gone' (the endpoint answered 410), or 'failing' (nothing got through for WEBHOOK_FAILING_DAYS) */
  readonly disabledReason: string | null;
}

export type WebhookDeliveryStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';
export interface WebhookDelivery {
  readonly id: string;
  readonly subscriptionId: string;
  readonly tenantId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly replay: boolean;
  readonly status: WebhookDeliveryStatus;
  readonly attempts: number;
  readonly dueAt: number;
  readonly sentAt: number | null;
  /** the endpoint's last HTTP status (null: no answer) */
  readonly lastStatus: number | null;
  readonly createdAt: number;
}

/** The fields a marked event's data may carry: its catalogue schema's own properties (every marked event has one, with
 *  `additionalProperties: false`; webhooks.test.ts). null: the event never leaves. */
export function webhookFields(name: string): readonly string[] | null {
  return WEBHOOK_SCHEMAS.get(name) ?? null;
}
const WEBHOOK_SCHEMAS: ReadonlyMap<string, readonly string[]> = new Map(
  EVENT_CATALOG.filter(e => e.webhook === true && !WEBHOOK_NEVER.has(e.name) && !WEBHOOK_CLOSED_CONTEXTS.has(e.context)).map(e => [
    e.name,
    Object.keys((e.schema['properties'] as Record<string, unknown> | undefined) ?? {}),
  ]),
);
const nameOfType = (type: string): string => /^noema\.[a-z]+\.([A-Za-z][A-Za-z0-9_]*)\.v[1-9][0-9]*$/.exec(type)?.[1] ?? type;

/** The fields of a marked event's data that its schema does not declare ([]: none, or the event is not marked). The memory
 *  outbox refuses such an event, so every test and gate that emits one fails (phase-4 review S1-R2-01). */
export function undeclaredWebhookFields(e: { readonly type: string; readonly data: unknown }): string[] {
  const fields = WEBHOOK_SCHEMAS.get(nameOfType(e.type));
  if (!fields || !e.data || typeof e.data !== 'object') return [];
  return Object.keys(e.data).filter(k => !fields.includes(k));
}

/** The event as it may leave by webhook: its data cut to the fields its schema declares (what an emitter adds later never
 *  leaves until a reviewer declares it), or null when the event never leaves (phase-4 review S1-R2-01). */
export function webhookEvent<E extends { readonly type: string; readonly data: unknown }>(e: E): E | null {
  const fields = WEBHOOK_SCHEMAS.get(nameOfType(e.type));
  if (!fields) return null;
  const data = e.data && typeof e.data === 'object' ? (e.data as Record<string, unknown>) : {};
  return { ...e, data: Object.fromEntries(fields.filter(k => k in data).map(k => [k, data[k]])) };
}

/** The body a webhook carries (Standard Webhooks' payload), as text: signed as sent. */
export const webhookBody = (e: { readonly type: string; readonly time: string }): string =>
  JSON.stringify({ type: e.type, timestamp: e.time, data: e });

/** An IPv4 or IPv6 address the worker must never call: loopback, private, link-local, shared, multicast, reserved. */
export function isPrivateAddress(ip: string): boolean {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (v4) {
    const [p, q] = [Number(v4[1]), Number(v4[2])];
    return (
      p === 0 ||
      p === 10 ||
      p === 127 ||
      (p === 100 && q >= 64 && q <= 127) ||
      (p === 169 && q === 254) ||
      (p === 172 && q >= 16 && q <= 31) ||
      (p === 192 && q === 168) ||
      (p === 192 && q === 0) ||
      (p === 198 && (q === 18 || q === 19)) ||
      p >= 224
    );
  }
  if (!a.includes(':')) return false;
  return (
    a === '::' ||
    a === '::1' ||
    /^f[cd]/.test(a) ||
    /^fe[89ab]/.test(a) ||
    /^ff/.test(a) ||
    a.startsWith('64:ff9b:') ||
    a.startsWith('::ffff:')
  );
}

/** Why an endpoint cannot be subscribed (null: it can): https only, no credentials in it, a public host name. */
export function endpointProblem(raw: string): 'not_url' | 'not_https' | 'credentials' | 'private_host' | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'not_url';
  }
  if (u.protocol !== 'https:') return 'not_https';
  if (u.username || u.password) return 'credentials';
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.'))
    return 'private_host';
  if (isPrivateAddress(host)) return 'private_host';
  return null;
}
