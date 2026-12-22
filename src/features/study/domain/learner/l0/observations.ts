/**
 * L0 of the learner model (ADR 019, 025): the learning log (noema.events/v1) read as observations. Only what the learner
 * did is in the log; everything above (signals, evidence, interpretation, plan) is derived from these and rebuilt when a
 * rule changes. This is also the upcaster of attempt v1: an answer.given without the v2 fields (choice, ms, hints,
 * changes, mode, probe) is read with them absent, and a hint.used just before an answer raises that answer's hints.
 *
 * Deterministic: the events are taken in log order (HLC, then id), an id seen twice counts once, and the events a restore
 * or a reset excludes are left out, as the study read models do.
 */
import { compareEvents, keyOf, type LearningEvent } from '../../events/types.ts';
import { wallOf } from '../../events/projection.ts';
import { countsForSubject, exclusionsOf } from '../../events/windows.ts';

export const L0_VERSION = 2;

export type ObservationKind =
  | 'answer'
  | 'activity'
  | 'card'
  | 'tutor'
  | 'cause'
  | 'flag'
  | 'unflag'
  | 'self_explanation'
  | 'reflection'
  | 'prediction'
  | 'disagreement'
  | 'alternative'
  | 'study_method'
  | 'stage'
  | 'section';

export type Confidence = 'sure' | 'think' | 'guess';

export interface Observation {
  readonly id: string;
  readonly kind: ObservationKind;
  readonly hlc: string;
  /** epoch ms (the physical part of the stamp) */
  readonly at: number;
  readonly day: string;
  readonly subject?: string;
  readonly item?: string;
  readonly ok?: boolean;
  readonly firstTry?: boolean;
  readonly conf?: Confidence;
  readonly choice?: number | string;
  readonly ms?: number;
  /** the highest hint level used before answering (0: none) */
  readonly hints?: number;
  readonly changes?: number;
  readonly mode?: string;
  readonly probe?: boolean;
  /** a card's FSRS rating 1–4 */
  readonly rating?: number;
  readonly score?: number;
  /** error.cause_reported: the cause; disagreement: what about; study_method: the method; alternative: the choice */
  readonly label?: string;
  /** the event or decision it refers to */
  readonly ref?: string;
  readonly mood?: number;
  readonly energy?: number;
  readonly value?: number;
  /** reflection.recorded: the tags chosen */
  readonly tags?: readonly string[];
}

/** How long a hint.used waits for its answer. */
export const HINT_WINDOW_MS = 30 * 60_000;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The log → observations, in log order. */
export function observe(events: readonly LearningEvent[]): Observation[] {
  const seen = new Set<string>();
  const sorted = [...events].sort(compareEvents).filter(e => (seen.has(e.id) ? false : (seen.add(e.id), true)));
  const x = exclusionsOf(sorted);
  // an activity attempt is saved again as it goes on: only its last version that counts is an observation (compaction
  // keeps that one alone, so a rebuild after compaction gives the same model)
  const lastVersion = new Map<string, string>();
  for (const e of sorted) if (e.type === 'activity.attempted' && countsForSubject(e, x)) lastVersion.set(keyOf(e), e.id);
  const pendingHints = new Map<string, { level: number; at: number }>();
  const out: Observation[] = [];
  for (const e of sorted) {
    if (!countsForSubject(e, x)) continue;
    if (e.type === 'activity.attempted' && lastVersion.get(keyOf(e)) !== e.id) continue;
    const o: Mutable<Observation> = { id: e.id, kind: 'answer', hlc: e.hlc, at: wallOf(e.hlc), day: e.day };
    if (e.subject !== undefined) o.subject = e.subject;
    if (e.item !== undefined) o.item = e.item;
    const key = `${e.subject ?? ''}|${e.item ?? ''}`;
    switch (e.type) {
      case 'answer.given': {
        const d = e.data;
        o.ok = d.ok;
        if (d.firstTry !== undefined) o.firstTry = d.firstTry;
        if (d.conf) o.conf = d.conf;
        if (d.choice !== undefined) o.choice = d.choice;
        if (d.ms !== undefined) o.ms = d.ms;
        if (d.changes !== undefined) o.changes = d.changes;
        if (d.mode !== undefined) o.mode = d.mode;
        if (d.probe !== undefined) o.probe = d.probe;
        const p = pendingHints.get(key);
        const pending = p && o.at - p.at <= HINT_WINDOW_MS ? p.level : 0;
        pendingHints.delete(key);
        o.hints = Math.max(d.hints ?? 0, pending);
        break;
      }
      case 'hint.used': {
        const p = pendingHints.get(key);
        pendingHints.set(key, { level: Math.max(e.data.level, p && o.at - p.at <= HINT_WINDOW_MS ? p.level : 0), at: o.at });
        continue;
      }
      case 'activity.attempted': {
        const a = e.data.attempt;
        const r = a.result && typeof a.result === 'object' ? (a.result as { passed?: unknown; score?: unknown }) : null;
        if (!r || typeof r.passed !== 'boolean') continue; // an attempt still open
        o.kind = 'activity';
        o.ok = r.passed;
        if (typeof r.score === 'number') o.score = r.score;
        o.hints = a.hints ?? 0;
        if (a.t0 !== undefined && a.t >= a.t0) o.ms = a.t - a.t0;
        o.ref = a.id ?? e.id;
        break;
      }
      case 'card.reviewed':
        o.kind = 'card';
        o.rating = e.data.rating;
        o.ok = e.data.rating > 1;
        break;
      case 'tutor.exercise_graded':
        o.kind = 'tutor';
        o.ok = e.data.ok;
        if (e.data.score !== undefined) o.score = e.data.score;
        if (e.data.conf) o.conf = e.data.conf;
        break;
      case 'error.cause_reported':
        o.kind = 'cause';
        o.label = e.data.cause;
        if (e.data.answer !== undefined) o.ref = e.data.answer;
        break;
      case 'exercise.flagged':
        o.kind = 'flag';
        o.label = e.data.why;
        break;
      case 'exercise.unflagged':
        o.kind = 'unflag';
        break;
      case 'self_explanation.given':
        o.kind = 'self_explanation';
        o.label = e.data.choice;
        if (e.data.ok !== undefined) o.ok = e.data.ok;
        break;
      case 'reflection.recorded':
        o.kind = 'reflection';
        o.label = e.data.at;
        if (e.data.mood !== undefined) o.mood = e.data.mood;
        if (e.data.energy !== undefined) o.energy = e.data.energy;
        if (e.data.tags !== undefined) o.tags = [...e.data.tags];
        break;
      case 'prediction.recorded':
        o.kind = 'prediction';
        o.label = e.data.kind;
        o.value = e.data.value;
        if (e.data.of !== undefined) o.ref = e.data.of;
        break;
      case 'disagreement.recorded':
        o.kind = 'disagreement';
        o.label = e.data.about;
        o.ref = e.data.ref;
        break;
      case 'alternative.chosen':
        o.kind = 'alternative';
        o.label = e.data.chose;
        o.ref = e.data.decision;
        break;
      case 'study_method.chosen':
        o.kind = 'study_method';
        o.label = e.data.method;
        break;
      case 'metacog.stage_set':
        o.kind = 'stage';
        o.value = e.data.stage;
        break;
      case 'section.read':
        o.kind = 'section';
        break;
      default:
        continue;
    }
    out.push(Object.freeze(o));
  }
  return out;
}

/** The ids of the exercises whose ⚑ report is in force at the end of the observations (flagged, not unflagged since). */
export function flaggedItems(obs: readonly Observation[]): Set<string> {
  const on = new Set<string>();
  for (const o of obs) {
    const k = `${o.subject ?? ''}|${o.item ?? ''}`;
    if (o.kind === 'flag') on.add(k);
    else if (o.kind === 'unflag') on.delete(k);
  }
  return on;
}

/** Sessions: runs of observations with gaps under `gapMs` (default 30 min). */
export function sessionsOf<T extends { readonly at: number }>(obs: readonly T[], gapMs = 30 * 60_000): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const o of obs) {
    const last = cur[cur.length - 1];
    if (last && o.at - last.at > gapMs) {
      out.push(cur);
      cur = [];
    }
    cur.push(o);
  }
  if (cur.length) out.push(cur);
  return out;
}
