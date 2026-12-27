/**
 * The CloudEvents 1.0 envelope of noema-academy's events (docs/adr/013, the contracts catalogue §2).
 *
 *   id · source (the producing context, "/noema/<area>") · specversion "1.0" · type ("noema.<area>.<Name>.v1") · subject
 *   (the aggregate) · time (RFC 3339) · datacontenttype · tenantid · correlationid · traceparent · data
 *
 * On the device the learning log (noema.events/v1) and its sync outbox ARE the transactional outbox: an event is kept and
 * queued in one transaction (src/features/sync/application/outbox.ts). Its format stays noema.events/v1; toCloudEvent maps
 * a log event to this envelope at the boundary (the server of phase 2, webhooks, exports). Derived records (evidence,
 * hypotheses, mastery) are never log events (ADR 025, 026).
 */
import { decodeHlc } from '../../kernel/hlc.ts';
import CATALOG from './catalog.json' with { type: 'json' };

export type PrivacyClass =
  'ids_only' | 'personal' | 'personal_ids' | 'device_only' | 'aggregate_only' | 'sensitive' | 'sensitive_encrypted';

export interface EventCatalogEntry {
  readonly name: string;
  readonly type: string;
  readonly context: string;
  readonly consumers?: readonly string[];
  readonly from: readonly string[];
  readonly process: boolean;
  readonly codes: readonly string[];
  readonly privacy: PrivacyClass;
  /** may leave the tenant by webhook: set by a reviewer on an ids-only event that is about nobody's learning, needs or
   *  wellbeing (absent: never; phase-4 review S1-02, src/contracts/webhooks.ts) */
  readonly webhook?: true;
  readonly schema: { readonly [k: string]: unknown };
}

export const EVENT_CATALOG: readonly EventCatalogEntry[] = (CATALOG as { events: EventCatalogEntry[] }).events;
const BY_NAME = new Map(EVENT_CATALOG.map(e => [e.name, e]));
export const EVENT_NAMES: ReadonlySet<string> = new Set(BY_NAME.keys());
export const eventEntry = (name: string): EventCatalogEntry | null => BY_NAME.get(name) ?? null;

/**
 * The CloudEvent type and source of a catalogue event by its name ("TranscriptIssued" → noema.grade.TranscriptIssued.v1,
 * /noema/grade): a producer takes them from the catalogue rather than spelling them, so a consumer, a projection or a
 * webhook subscription that matches the name always matches the event (phase-5 review 2 S1-R2-07). An unknown name is a
 * programming error.
 */
export function catalogEvent(name: string): { readonly type: string; readonly source: string } {
  const e = BY_NAME.get(name);
  if (!e) throw new Error(`event ${name} is not in src/contracts/events/catalog.json`);
  return { type: e.type, source: `/noema/${e.type.split('.')[1] ?? ''}` };
}

export interface CloudEvent<D = unknown> {
  readonly specversion: '1.0';
  readonly id: string;
  readonly source: string;
  readonly type: string;
  readonly subject?: string;
  readonly time: string;
  readonly datacontenttype: 'application/json';
  readonly tenantid?: string;
  readonly correlationid?: string;
  readonly traceparent?: string;
  /** extension: the learner's local day of a learning event (ADR 005) */
  readonly localday?: string;
  /** extension: the device that made it */
  readonly device?: string;
  readonly data: D;
}

export const CLOUD_TYPE_RE = /^noema\.[a-z]+\.[A-Za-z][A-Za-z0-9_.]*\.v[1-9][0-9]*$/;
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const TRACEPARENT_RE = /^[0-9a-f]{2}-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

/** The problems of an envelope ([] = valid). */
export function checkEnvelope(e: CloudEvent | { readonly [k: string]: unknown }): string[] {
  const x = e as { readonly [k: string]: unknown };
  const out: string[] = [];
  if (x['specversion'] !== '1.0') out.push('specversion');
  if (!x['id']) out.push('id');
  if (!/^\/noema\/[a-z]+$/.test(String(x['source']))) out.push('source');
  if (!CLOUD_TYPE_RE.test(String(x['type']))) out.push('type');
  if (!RFC3339_RE.test(String(x['time']))) out.push('time');
  if (x['datacontenttype'] !== 'application/json') out.push('datacontenttype');
  if (x['traceparent'] !== undefined && !(typeof x['traceparent'] === 'string' && TRACEPARENT_RE.test(x['traceparent'])))
    out.push('traceparent');
  if (x['data'] === undefined || x['data'] === null || typeof x['data'] !== 'object') out.push('data');
  return out;
}

/** A learning-log event as the boundary sees it (structural: the contracts do not import the study feature). */
export interface LogEventLike {
  readonly id: string;
  readonly type: string;
  readonly hlc: string;
  readonly day: string;
  readonly device: string;
  readonly account: string;
  readonly subject?: string;
  readonly item?: string;
  readonly data: unknown;
}

/** The catalogue event a log event type becomes on the server (learning experience §13.2); the others keep their log type
    as "noema.learn.log.<type>.v1". */
export const LOG_TO_CATALOG: Readonly<Record<string, string>> = Object.freeze({
  'answer.given': 'AttemptRecorded',
  'activity.attempted': 'AttemptRecorded',
  'card.reviewed': 'AttemptRecorded',
  'playbook.reviewed': 'AttemptRecorded',
  'drill.scored': 'AttemptRecorded',
  'tutor.exercise_graded': 'AttemptRecorded',
  'error.cause_reported': 'ErrorCauseReported',
  'hint.used': 'HintUsed',
  'self_explanation.given': 'SelfExplanationGiven',
  'prediction.recorded': 'PredictionRecorded',
  'reflection.recorded': 'LearnerReflectionRecorded',
  'study_method.chosen': 'StudyMethodChosen',
  'metacog.stage_set': 'MetacogStageChanged',
  'streak.frozen': 'StreakFrozen',
  'alternative.chosen': 'AlternativeChosen',
  'disagreement.recorded': 'DisagreementRecorded',
  'setting.changed': 'SettingChanged',
});

/** The CloudEvents type of a log event type. */
export function cloudTypeOf(logType: string): string {
  const name = LOG_TO_CATALOG[logType];
  const entry = name ? BY_NAME.get(name) : undefined;
  return entry ? entry.type : `noema.learn.log.${logType}.v1`;
}

/** A learning-log event in the CloudEvents envelope. `time` is the physical part of its hybrid clock stamp. */
export function toCloudEvent(
  e: LogEventLike,
  extra: { readonly tenantid?: string; readonly correlationid?: string; readonly traceparent?: string } = {},
): CloudEvent {
  const h = decodeHlc(e.hlc);
  const ms = h.ok ? h.value.wall : 0;
  const subject = [e.subject, e.item].filter(Boolean).join('/');
  return Object.freeze({
    specversion: '1.0',
    id: e.id,
    source: '/noema/learn',
    type: cloudTypeOf(e.type),
    ...(subject ? { subject } : {}),
    time: new Date(ms).toISOString(),
    datacontenttype: 'application/json',
    ...extra,
    localday: e.day,
    device: e.device,
    data: Object.freeze({
      logType: e.type,
      account: e.account,
      ...(e.data && typeof e.data === 'object' ? e.data : { value: e.data }),
    }),
  });
}
