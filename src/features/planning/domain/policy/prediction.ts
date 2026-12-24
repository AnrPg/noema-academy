/**
 * Teacher predictions (plan LX-PED, Ξ24, docs/adr/064; learning experience §7.5): before a lesson the teacher predicts
 * how many of the class will get a subject or an exercise; afterwards the prediction is compared with what the class's
 * shared answers show. It is the teacher's metacognition, a calibration of their picture of the class: theirs alone, never
 * a grade, never shown to a manager. Pure.
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../../../contracts/tenancy.ts';
import type { ClassPrediction } from '../../../../contracts/pedagogy-runtime.ts';
import { K_MIN, KNOWN_BP } from '../../../../contracts/insight.ts';
import { stampTime, subjectCovered, type SharedEvent } from '../../../../contracts/share.ts';
import { wilson } from '../../../analytics/domain/insight.ts';

export type PredictRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

/** Record a prediction for a class: one of the class's teachers, in an active tenant. */
export function mayPredict(asker: string, tenant: Tenant | null, m: Membership | null, teacher: boolean): PredictRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return teacher ? null : 'not_allowed';
}

/** Read one's own predictions back: an active member (once the tenant is switched off, a manager: the data stays). */
export function mayReadOwnPredictions(asker: string, tenant: Tenant | null, m: Membership | null): PredictRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (tenant.status !== 'active') return 'tenant_suspended';
  return tenant.enabled || holds(m, MANAGERS) ? null : 'tenant_suspended';
}

/** How a prediction compares: waiting (nothing to compare yet, or fewer than k learners answered), or compared. */
export type Outcome =
  | {
      readonly status: 'waiting';
      readonly learners: number;
      /** the answers since `from` passed the cap of one read: the window is incomplete, so it is not compared */
      readonly cut?: true;
      /** the window has ended: this is how it stays */
      readonly final?: true;
    }
  | {
      readonly status: 'compared';
      /** learners counted, the share right (basis points) and how sure that share is */
      readonly learners: number;
      readonly actualBp: number;
      readonly range: readonly [number, number];
      /** predicted − actual: above 0, the teacher expected more of the class */
      readonly gapBp: number;
      /** the actual share lies inside the interval around it ± 1 000 bp: a close prediction */
      readonly close: boolean;
      /** the window has ended: this is how it stays */
      readonly final?: true;
    };

/** the gap under which a prediction counts as close (10 percentage points) */
export const CLOSE_BP = 1000;

/** whether an answer's stamp lies in the prediction's window [from, to) */
const inWindow = (hlc: string, from: number, to: number): boolean => {
  const t = stampTime(hlc);
  return t >= from && t < to;
};

/** An exercise's cell in the window: each enrolled learner's last answer to it, the share right (k-anonymous). */
function itemCell(
  events: readonly SharedEvent[],
  learners: readonly string[],
  subject: string,
  item: string,
  from: number,
  to: number,
): { learners: number; right: number; range: readonly [number, number] } | null {
  const enrolled = new Set(learners);
  const last = new Map<string, { hlc: string; id: string; ok: boolean }>();
  for (const e of events) {
    if (e.type !== 'answer.given' || !e.subject || e.item !== item || e.detail === 'aggregate') continue;
    if (!enrolled.has(e.personId) || !subjectCovered({ subjects: [subject] }, e.subject) || !inWindow(e.hlc, from, to)) continue;
    const ok = e.data['ok'];
    if (typeof ok !== 'boolean') continue;
    const had = last.get(e.personId);
    if (!had || had.hlc < e.hlc || (had.hlc === e.hlc && had.id < e.eventId)) last.set(e.personId, { hlc: e.hlc, id: e.eventId, ok });
  }
  if (last.size < K_MIN) return null;
  const right = [...last.values()].filter(a => a.ok).length;
  return { learners: last.size, right: Math.round((right * 10_000) / last.size), range: wilson(right, last.size) };
}

/** a learner gets a subject when their share right on its items is at least this (the class picture's "known") */
export const GETS_IT_BP = KNOWN_BP;
/**
 * and only on this much evidence: a learner with a single answer in the subject is not counted (one right answer would
 * weigh as much as twenty; phase-3 review S2-R2-14)
 */
export const GETS_IT_MIN_ANSWERS = 2;

/**
 * A subject's cell in the window [from, to), counted per learner (the question is "how many of the class will get it", a share of
 * learners, not of answers): each enrolled learner's share right on the subject's items — the subject named exactly or
 * by its prefix (`phys` covers `phys-s01`), as share terms and the class picture match it — over their last answer to
 * each exercise and the answers their daily totals count; a learner gets it at `GETS_IT_BP` or above. The share is the
 * learners who get it among those who answered at least GETS_IT_MIN_ANSWERS times, its Wilson range over learners
 * (k-anonymous).
 */
function subjectCell(
  events: readonly SharedEvent[],
  learners: readonly string[],
  subject: string,
  from: number,
  to: number,
): { learners: number; right: number; range: readonly [number, number] } | null {
  const enrolled = new Set(learners);
  const last = new Map<string, { hlc: string; id: string; ok: boolean }>();
  const totals = new Map<string, { answers: number; right: number }>();
  const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  for (const e of events) {
    if (e.type !== 'answer.given' || !e.subject || !enrolled.has(e.personId)) continue;
    if (!subjectCovered({ subjects: [subject] }, e.subject) || !inWindow(e.hlc, from, to)) continue;
    if (e.detail === 'aggregate') {
      const n = count(e.data['count']);
      if (!n) continue;
      const t = totals.get(e.personId) ?? { answers: 0, right: 0 };
      totals.set(e.personId, { answers: t.answers + n, right: t.right + Math.min(n, count(e.data['correct'])) });
      continue;
    }
    const ok = e.data['ok'];
    if (!e.item || typeof ok !== 'boolean') continue;
    const key = `${e.personId}\u0000${e.subject}\u0000${e.item}`;
    const had = last.get(key);
    if (!had || had.hlc < e.hlc || (had.hlc === e.hlc && had.id < e.eventId)) last.set(key, { hlc: e.hlc, id: e.eventId, ok });
  }
  for (const [key, a] of last) {
    const person = key.slice(0, key.indexOf('\u0000'));
    const t = totals.get(person) ?? { answers: 0, right: 0 };
    totals.set(person, { answers: t.answers + 1, right: t.right + (a.ok ? 1 : 0) });
  }
  const counted = [...totals.values()].filter(t => t.answers >= GETS_IT_MIN_ANSWERS);
  if (counted.length < K_MIN) return null;
  const gets = counted.filter(t => t.right * 10_000 >= GETS_IT_BP * t.answers).length;
  return { learners: counted.length, right: Math.round((gets * 10_000) / counted.length), range: wilson(gets, counted.length) };
}

/** The prediction against what the class's learners answered in its window (a cell under k learners waits). */
export function compare(p: ClassPrediction, events: readonly SharedEvent[], learners: readonly string[]): Outcome {
  const cell =
    p.item !== null ? itemCell(events, learners, p.subject, p.item, p.from, p.to) : subjectCell(events, learners, p.subject, p.from, p.to);
  if (!cell) return { status: 'waiting', learners: 0 };
  const gapBp = p.predictedBp - cell.right;
  return {
    status: 'compared',
    learners: cell.learners,
    actualBp: cell.right,
    range: cell.range,
    gapBp,
    close: Math.abs(gapBp) <= CLOSE_BP,
  };
}

/** A teacher's calibration over their compared predictions: mean absolute gap and bias (over- or under-estimating). */
export function calibration(outcomes: readonly Outcome[]): { compared: number; meanGapBp: number; biasBp: number; close: number } | null {
  const done = outcomes.filter((o): o is Extract<Outcome, { status: 'compared' }> => o.status === 'compared');
  if (!done.length) return null;
  const sum = (f: (o: (typeof done)[number]) => number) => done.reduce((s, o) => s + f(o), 0);
  return {
    compared: done.length,
    meanGapBp: Math.round(sum(o => Math.abs(o.gapBp)) / done.length),
    biasBp: Math.round(sum(o => o.gapBp) / done.length),
    close: done.filter(o => o.close).length,
  };
}
