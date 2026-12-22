/**
 * Outcomes (plan tasks L2-EVAL, LX-OUT; ADR 024; Ξ28): every decision declares its measure before it is applied, and the
 * measure is read later from the evidence that follows. The decisions only observed (observe-only mode) are the shadow:
 * the same measure, read where the action was not shown, is what the applied ones are compared with. An agent or a
 * policy is promoted only when it helps AND no guard gets worse (drop-out, frustration, time, calibration). No
 * experiment runs in an institution without approval (decision Σ-Γ): the outcomes here are the learner's own.
 */
import type { DecisionRecord } from '../../compliance/domain/decision-record.ts';
import type { Hypothesis } from '../../study/domain/learner/l3/diagnosis.ts';
import type { LearnerLayers } from '../../study/domain/learner/model.ts';
import { effectiveOf } from './effective.ts';

export const OUTCOMES_VERSION = 1;
const DAY = 86_400_000;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;

/** The value of a record's measure (0…1), or null while it is not due or nothing was seen yet. */
export function measureOf(r: DecisionRecord, L: LearnerLayers, hypotheses: readonly Hypothesis[], today: string): number | null {
  const m = r.outcome?.measure;
  if (m === undefined || r.chosen === null) return null;
  const t = Date.parse(r.at);
  const target = r.chosen.target;
  const subject = r.inputs.subject;
  const on = (e: { subject: string; learnable: string; item: string }): boolean =>
    (subject === undefined || e.subject === subject) && (e.learnable === target || e.item === target);
  switch (m) {
    case 'next_independent_ok': {
      const next = L.evidence.find(e => e.at > t && e.counted && e.condition === 'independent' && on(e));
      return next ? (next.ok ? 1 : 0) : null;
    }
    case 'hypothesis_closed':
    case 'misconception_gone_7d': {
      if (r.outcome?.due !== undefined && r.outcome.due > today) return null;
      // a probe's target is an exercise: its learnable is the one the hypotheses are about
      const learnable =
        target === undefined || hypotheses.some(h => h.learnable === target)
          ? target
          : L.evidence.find(e => e.item === target && (subject === undefined || e.subject === subject))?.learnable;
      const hs = hypotheses.filter(h => h.learnable === learnable && (subject === undefined || h.subject === subject));
      if (!hs.length) return null;
      // closed: resolved, rejected, or right independently and now only waiting its recheck
      const closed = (h: Hypothesis): boolean => h.state === 'resolved' || h.state === 'rejected' || h.state === 'rechecking';
      return hs.every(closed) ? 1 : 0;
    }
    case 'session_completed': {
      const after = L.observations.filter(o => o.at > t && o.at < t + DAY && (o.kind === 'answer' || o.kind === 'card'));
      if (!after.length) return null;
      return after.length >= 5 || L.observations.some(o => o.at > t && o.at < t + DAY && o.kind === 'reflection') ? 1 : 0;
    }
    case 'calibration_improves': {
      const conf = { sure: 0.9, think: 0.65, guess: 0.35 } as const;
      // the same answers as the calibration itself (metacog.ts calibrationOf): helped, after the solution or invalid ones out
      const cond = new Map(L.evidence.map(e => [e.id, e.condition]));
      const counts = (id: string): boolean => {
        const c = cond.get(id);
        return c !== 'supported' && c !== 'after_reveal' && c !== 'invalid';
      };
      const brier = (from: number, to: number): number | null => {
        const xs = L.observations.filter(
          o => o.kind === 'answer' && o.conf !== undefined && o.ok !== undefined && o.at >= from && o.at < to && counts(o.id),
        );
        if (xs.length < 5) return null;
        return xs.reduce((s, o) => s + (conf[o.conf ?? 'think'] - (o.ok ? 1 : 0)) ** 2, 0) / xs.length;
      };
      if (r.outcome?.due !== undefined && r.outcome.due > today) return null;
      const before = brier(t - 14 * DAY, t);
      const after = brier(t, t + 14 * DAY);
      return before === null || after === null ? null : after < before ? 1 : 0;
    }
    default:
      return null;
  }
}

export interface ArmStats {
  readonly n: number;
  readonly mean: number | null;
}
export interface AgentOutcome {
  readonly agent: string;
  readonly applied: ArmStats;
  readonly observed: ArmStats;
  /** applied − observed, when both have values */
  readonly lift: number | null;
}

const stats = (xs: readonly number[]): ArmStats => ({
  n: xs.length,
  mean: xs.length ? r3(xs.reduce((s, x) => s + x, 0) / xs.length) : null,
});

/**
 * Per agent: the measured outcomes of what it applied against its shadow (what it only observed). A person's decision
 * counts: an observed proposal a person applied is in the applied arm; one whose action a person replaced or took away
 * is in neither (its measure was declared for the agent's action, not for what was shown).
 */
export function agentOutcomes(records: readonly DecisionRecord[], value: (r: DecisionRecord) => number | null): AgentOutcome[] {
  const by = new Map<string, { a: number[]; o: number[] }>();
  for (const r of records) {
    const e = effectiveOf(r);
    if (e.replaced || e.action === null) continue;
    const v = value(r);
    if (v === null) continue;
    const g = by.get(r.agent.id) ?? { a: [], o: [] };
    if (e.status === 'applied') g.a.push(v);
    else if (e.status === 'observed') g.o.push(v);
    by.set(r.agent.id, g);
  }
  return [...by]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([agent, g]) => {
      const applied = stats(g.a);
      const observed = stats(g.o);
      return { agent, applied, observed, lift: applied.mean !== null && observed.mean !== null ? r3(applied.mean - observed.mean) : null };
    });
}

/** The guards a promotion may not make worse (D §11.4). Each is a rate: higher is worse. */
export interface Guards {
  readonly dropout: number;
  readonly frustration: number;
  readonly overconfidence: number;
  /** minutes per session (higher than the learner chose is worse) */
  readonly overtime: number;
}

export interface PromotionInput {
  readonly lift: number | null;
  readonly n: number;
  readonly guardsNew: Guards;
  readonly guardsOld: Guards;
}

export interface Promotion {
  readonly promote: boolean;
  /** reason codes (ui.why.<code>) */
  readonly reasons: readonly string[];
}

export const PROMOTION_RULES = Object.freeze({ minN: 30, minLift: 0.05, guardSlack: 0.02 });

/** Whether an agent (or a policy version) may move up a rollout step: it helps enough, on enough cases, and harms nothing. */
export function promotion(i: PromotionInput, rules = PROMOTION_RULES): Promotion {
  const reasons: string[] = [];
  if (i.n < rules.minN) reasons.push('too_few_cases');
  if (i.lift === null || i.lift < rules.minLift) reasons.push('no_clear_gain');
  for (const g of ['dropout', 'frustration', 'overconfidence', 'overtime'] as const)
    if (i.guardsNew[g] > i.guardsOld[g] + rules.guardSlack) reasons.push('guard_' + g);
  return { promote: reasons.length === 0, reasons: reasons.length ? reasons : ['helps_without_harm'] };
}

/** The five questions every feedback form answers about itself (D §8.4). */
export const FEEDBACK_QUESTIONS = ['seen', 'used', 'next_right', 'later_right', 'no_more_help'] as const;
export type FeedbackQuestion = (typeof FEEDBACK_QUESTIONS)[number];

/** For one piece of feedback given after a wrong answer (its answer's id): the answers to the five questions, from the log. */
export function feedbackEffect(answerId: string, L: LearnerLayers): Readonly<Record<FeedbackQuestion, boolean | null>> {
  const i = L.observations.findIndex(o => o.id === answerId);
  const a = L.observations[i];
  if (!a || a.item === undefined) return { seen: null, used: null, next_right: null, later_right: null, no_more_help: null };
  const ev = L.evidence.find(e => e.id === answerId);
  const after = L.observations.slice(i + 1);
  const same = after.filter(
    o =>
      o.kind === 'answer' &&
      o.subject === a.subject &&
      (o.item === a.item || (ev && L.evidence.find(e => e.id === o.id)?.learnable === ev.learnable)),
  );
  const next = same[0];
  const later = same.find(o => o.at - a.at >= DAY);
  return {
    seen: after.some(o => o.at - a.at < 30 * 60_000 && (o.kind === 'self_explanation' || o.kind === 'cause' || o.kind === 'answer')),
    used: next ? next.at - a.at < 30 * 60_000 : false,
    next_right: next ? next.ok === true : null,
    later_right: later ? later.ok === true : null,
    no_more_help: next ? (next.hints ?? 0) === 0 : null,
  };
}

export interface InterventionComparison {
  readonly action: string;
  readonly detail: string;
  readonly n: number;
  readonly mean: number | null;
  /** Wilson 95 % interval of the success rate */
  readonly low: number | null;
  readonly high: number | null;
}

const wilson = (k: number, n: number): [number, number] => {
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const e = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [r3((c - e) / d), r3((c + e) / d)];
};

/** The interventions compared on their measured outcome (what ends as applied, a person's decision included; a replaced
    action is left out: its detail and its measure are the agent's), by action and detail (card, technique). */
export function compareInterventions(
  records: readonly DecisionRecord[],
  value: (r: DecisionRecord) => number | null,
  detailOf: (r: DecisionRecord) => string = () => '',
): InterventionComparison[] {
  const by = new Map<string, { action: string; detail: string; xs: number[] }>();
  for (const r of records) {
    const e = effectiveOf(r);
    if (e.status !== 'applied' || e.replaced || r.chosen === null) continue;
    const v = value(r);
    if (v === null) continue;
    const detail = detailOf(r);
    const k = `${r.chosen.action}|${detail}`;
    const g = by.get(k) ?? { action: r.chosen.action, detail, xs: [] };
    g.xs.push(v);
    by.set(k, g);
  }
  return [...by.values()]
    .sort((a, b) => (a.action < b.action ? -1 : a.action > b.action ? 1 : a.detail < b.detail ? -1 : 1))
    .map(g => {
      const n = g.xs.length;
      const k = g.xs.reduce((s, x) => s + x, 0);
      const [low, high] = wilson(k, n);
      return { action: g.action, detail: g.detail, n, mean: r3(k / n), low, high };
    });
}
