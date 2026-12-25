/**
 * The share contract per enrolment (plan E1-SHARE, docs/adr/018), shared by the operations' schemas, the ShareStore port
 * and its adapters, the device's filter (src/features/study/domain/share) and the enrolment feature.
 *
 * Five steps: a teacher of the class (or a manager) proposes the terms; the learner sees them; the learner accepts (or
 * declines); the device sends what the terms cover, and nothing else; the contract ends when the learner stops it, the
 * teacher ends it, its time runs out, the enrolment ends or the learner's consent (learning_data) is withdrawn.
 *
 *  · The terms: which subjects (a subject or a Roadmap's steps, by id prefix), which kinds of events, raw or aggregated
 *    per day, from when until when.
 *  · Personal derived records never leave the device, whatever the terms say (decision Σ-Β): reflections, predictions,
 *    self-explanations, reported causes of errors, disagreements, the metacognition stage, study methods and settings.
 *  · What the teacher sees, the learner sees too: both read the same shared events.
 */
import type { Event } from './generated/events.v1.ts';

type EventType = Event['type'];

/** Event types that never leave the device (personal derived records, settings, the log's own bookkeeping). */
export const NEVER_SHARED: readonly EventType[] = Object.freeze([
  'alternative.chosen',
  'answers.imported',
  'card.imported',
  'disagreement.recorded',
  'error.cause_reported',
  'log.restored',
  'metacog.stage_set',
  'playbook.imported',
  'prediction.recorded',
  'reflection.recorded',
  'self_explanation.given',
  'setting.changed',
  'stats.imported',
  'study_method.chosen',
] as const satisfies readonly EventType[]);

/** Event types a contract may name: what a learner does with the course's material. */
export const SHAREABLE_TYPES = [
  'activity.attempted',
  'answer.given',
  'boss.won',
  'card.reviewed',
  'chapter.finished',
  'chapter.opened',
  'day.active',
  'drill.scored',
  'exercise.flagged',
  'exercise.unflagged',
  'external.studied',
  'hint.used',
  'playbook.reviewed',
  'roadmap.level.reached',
  'roadmap.level.tested',
  'roadmap.restructured',
  'section.opened',
  'section.read',
  'source.seen',
  'streak.frozen',
  'subject.finished',
  'subject.reset',
  'tutor.exercise_graded',
  'xp.earned',
] as const satisfies readonly EventType[];
export type ShareableType = (typeof SHAREABLE_TYPES)[number];
export const isShareable = (t: string): t is ShareableType => (SHAREABLE_TYPES as readonly string[]).includes(t);

export const SHARE_DETAILS = ['raw', 'aggregate'] as const;
export type ShareDetail = (typeof SHARE_DETAILS)[number];

/** A contract's id. */
export const SHARE_CONTRACT_ID_PATTERN = '^sc_[A-Za-z0-9_-]{6,64}$';
/** A subject or a Roadmap, as the learning log names it (a Roadmap's steps are subjects named after it). */
export const SHARE_SUBJECT_PATTERN = '^[A-Za-z0-9_.:-]{1,120}$';
export const MAX_SHARE_SUBJECTS = 50;
export const MAX_SHARE_DAYS = 400;
/** The most events one call to learn.share_events carries. */
export const MAX_SHARE_BATCH = 500;
/**
 * The most bytes a body of learn.share_events may have (docs/adr/029, phase-3 review R4-01): 500 events of about 8 KiB
 * each. An event's envelope is at most about 3.8 KiB with every character escaped as \\uXXXX (eventId 200, subject 120,
 * item 200, day, hlc and type), which leaves about 4 KiB for its data: a learning event's own small record (a few hundred
 * bytes) or an aggregate's count.
 */
export const SHARE_BODY_BYTES = 4 * 1024 * 1024;
/** Events per page of enrol.export_my_learning (phase-2 review S2-34): by default, and at most. */
export const EXPORT_PAGE = 500;
export const MAX_EXPORT_PAGE = 2000;

export interface ShareTerms {
  /** subjects covered: an event's subject is covered when it equals one, or starts with one followed by "-" or ":" */
  readonly subjects: readonly string[];
  readonly types: readonly ShareableType[];
  readonly detail: ShareDetail;
  /** epoch ms: events stamped from then on */
  readonly from: number;
  /** epoch ms: until then (null: until the contract ends) */
  readonly until: number | null;
}

export type ShareStatus = 'proposed' | 'accepted' | 'declined' | 'ended';

export interface ShareContract extends ShareTerms {
  readonly id: string;
  readonly tenantId: string;
  readonly enrolmentId: string;
  /** the learner whose events it covers */
  readonly personId: string;
  readonly classId: string | null;
  readonly status: ShareStatus;
  readonly proposedBy: string;
  readonly proposedAt: number;
  readonly acceptedAt: number | null;
  readonly endedBy: string | null;
  readonly endedAt: number | null;
}

/** One event as it reaches the server: the log's envelope fields it needs, tagged with its contract. Raw: the event's
 *  own data; aggregate: one row per day, subject and type, with a count. */
export interface SharedEvent {
  readonly tenantId: string;
  readonly contractId: string;
  readonly enrolmentId: string;
  readonly personId: string;
  readonly classId: string | null;
  /** the log's event id (raw), or `agg:<day>:<subject>:<type>` (aggregate): the server keeps each once */
  readonly eventId: string;
  readonly type: ShareableType;
  readonly subject: string | null;
  readonly item: string | null;
  readonly day: string;
  readonly hlc: string;
  readonly detail: ShareDetail;
  readonly data: Readonly<Record<string, unknown>>;
  readonly receivedAt: number;
}

/**
 * One row per event id and contract, as a store keeps them (phase-2 review S2-18): of a daily total sent more than once
 * in one batch the newest stamp stands (the later one on a tie), of a raw event the first. The device's outbox may
 * deliver out of order, so an older total never replaces a newer one, within a batch or across batches.
 */
export function onceEach(events: readonly SharedEvent[]): SharedEvent[] {
  const at = new Map<string, number>();
  const out: SharedEvent[] = [];
  for (const e of events) {
    const key = `${e.contractId}\u0000${e.eventId}`;
    const i = at.get(key);
    const had = i === undefined ? undefined : out[i];
    if (i === undefined || !had) {
      at.set(key, out.length);
      out.push(e);
    } else if (had.detail === 'aggregate' && e.detail === 'aggregate' && e.hlc >= had.hlc) out[i] = e;
  }
  return out;
}

/** Where a contract stands now: its status, and whether the time, the enrolment and the consent still let it run. */
export type ShareState = 'proposed' | 'active' | 'paused' | 'declined' | 'ended';

export function shareState(c: ShareContract, now: number, enrolmentCurrent: boolean, consentInForce: boolean): ShareState {
  if (c.status === 'declined') return 'declined';
  if (c.status === 'ended' || !enrolmentCurrent || (c.until !== null && c.until <= now)) return 'ended';
  if (c.status === 'proposed') return 'proposed';
  return consentInForce ? 'active' : 'paused';
}

/** Does a subject fall under the terms? */
export const subjectCovered = (terms: Pick<ShareTerms, 'subjects'>, subject: string | null | undefined): boolean =>
  !!subject && terms.subjects.some(s => subject === s || subject.startsWith(`${s}-`) || subject.startsWith(`${s}:`));

/** An event's time, in epoch ms, from its hybrid logical clock stamp (src/kernel/hlc.ts: "<wall: 15 digits>-…"). */
export const stampTime = (hlc: string): number => (/^\d{15}-/.test(hlc) ? Number(hlc.slice(0, 15)) : NaN);

/** What the terms' subjects are matched against: the event's subject, or, for a Roadmap's events (which name no subject),
 *  the Roadmap's id (data.roadmap): terms name a Roadmap by its id. */
export function scopeOf(e: {
  readonly type: string;
  readonly subject?: string | null | undefined;
  readonly data?: Readonly<Record<string, unknown>> | undefined;
}): string | null {
  if (e.subject) return e.subject;
  const roadmap = e.type.startsWith('roadmap.') ? e.data?.['roadmap'] : undefined;
  return typeof roadmap === 'string' && roadmap !== '' ? roadmap : null;
}

/** Does the contract cover this event: a shareable type it names, a subject (or Roadmap) it names, a time within its
 *  window? */
export function covers(
  c: ShareTerms,
  e: {
    readonly type: string;
    readonly subject?: string | null | undefined;
    readonly hlc: string;
    readonly data?: Readonly<Record<string, unknown>> | undefined;
  },
): boolean {
  if ((NEVER_SHARED as readonly string[]).includes(e.type) || !isShareable(e.type)) return false;
  if (!c.types.includes(e.type)) return false;
  if (!subjectCovered(c, scopeOf(e))) return false;
  const t = stampTime(e.hlc);
  return Number.isFinite(t) && t >= c.from && (c.until === null || t < c.until);
}
