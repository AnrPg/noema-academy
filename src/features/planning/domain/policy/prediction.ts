/**
 * Teacher predictions (plan LX-PED, Ξ24, docs/adr/064; learning experience §7.5): before a lesson the teacher predicts
 * how many of the class will get a subject or an exercise; afterwards the prediction is compared with what the class's
 * shared answers show. It is the teacher's metacognition, a calibration of their picture of the class: theirs alone, never
 * a grade, never shown to a manager. Pure.
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../../../contracts/tenancy.ts';
import type { ClassPrediction } from '../../../../contracts/pedagogy-runtime.ts';
import { K_MIN } from '../../../../contracts/insight.ts';
import { stampTime, subjectCovered, type SharedEvent } from '../../../../contracts/share.ts';
import { classInsight, wilson } from '../../../analytics/domain/insight.ts';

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
  | { readonly status: 'waiting'; readonly learners: number }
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
    };

/** the gap under which a prediction counts as close (10 percentage points) */
export const CLOSE_BP = 1000;

/** An exercise's cell since `from`: each enrolled learner's last answer to it, the share right (k-anonymous). */
function itemCell(
  events: readonly SharedEvent[],
  learners: readonly string[],
  subject: string,
  item: string,
  from: number,
): { learners: number; right: number; range: readonly [number, number] } | null {
  const enrolled = new Set(learners);
  const last = new Map<string, { hlc: string; id: string; ok: boolean }>();
  for (const e of events) {
    if (e.type !== 'answer.given' || !e.subject || e.item !== item || e.detail === 'aggregate') continue;
    if (!enrolled.has(e.personId) || !subjectCovered({ subjects: [subject] }, e.subject) || !(stampTime(e.hlc) >= from)) continue;
    const ok = e.data['ok'];
    if (typeof ok !== 'boolean') continue;
    const had = last.get(e.personId);
    if (!had || had.hlc < e.hlc || (had.hlc === e.hlc && had.id < e.eventId)) last.set(e.personId, { hlc: e.hlc, id: e.eventId, ok });
  }
  if (last.size < K_MIN) return null;
  const right = [...last.values()].filter(a => a.ok).length;
  return { learners: last.size, right: Math.round((right * 10_000) / last.size), range: wilson(right, last.size) };
}

/** The prediction against what the class's learners answered since its lesson began (a cell under k learners waits). */
export function compare(p: ClassPrediction, events: readonly SharedEvent[], learners: readonly string[]): Outcome {
  const cell =
    p.item !== null
      ? itemCell(events, learners, p.subject, p.item, p.from)
      : (classInsight(events, learners, { subject: p.subject, from: p.from }).knows.subjects.find(x => x.subject === p.subject) ?? null);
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
