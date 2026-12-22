/**
 * The learner model (ADR 019; plan task L2-MOD): five layers, each built only from the ones below it —
 *   L0 events → observations (l0/)   L1 signals (l1/)   L2 evidence and mastery (l2/)   L3 interpretation (l3/)   L4 plan (l4/)
 * — never upwards (layers.test.ts checks the imports). The whole model is a projection of the learning log: `buildLearnerModel`
 * rebuilds it from the events and gives the same JSON for the same events and versions (a snapshot is that JSON; the
 * versions say when a snapshot is stale and must be rebuilt). Nothing here is written to the log.
 */
import type { LearningEvent } from '../events/types.ts';
import { L0_VERSION, observe, type Observation } from './l0/observations.ts';
import { exerciseIn, type ContentIndex } from './l0/content.ts';
import { computeSignals, type SignalOptions, type SignalRecord } from './l1/signals.ts';
import { EVIDENCE_VERSION, evidenceOf, type Evidence, type EvidenceCondition } from './l2/evidence.ts';
import { DEFAULT_MASTERY_RULES, MASTERY_VERSION, masteryOf, type LearnableState, type MasteryRules } from './l2/mastery.ts';
import { INTERPRETATION_VERSION, misconceptionMap, readErrors, type ErrorReading, type MisconceptionEntry } from './l3/interpretation.ts';
import { PLAN_VERSION, planOf, type LearnerPlan } from './l4/plan.ts';

export const MODEL_VERSIONS = Object.freeze({
  l0: L0_VERSION,
  l1: 1,
  l2: EVIDENCE_VERSION * 100 + MASTERY_VERSION,
  l3: INTERPRETATION_VERSION,
  l4: PLAN_VERSION,
});

export interface LearnerModelOptions extends SignalOptions {
  readonly content?: ContentIndex;
  readonly rules?: MasteryRules;
  /** only this subject (default: all) */
  readonly subject?: string;
}

export interface LearnerModel {
  readonly format: 'noema.learner-model/v1';
  readonly versions: typeof MODEL_VERSIONS;
  /** the stamp of the latest event folded in ('' none) */
  readonly through: string;
  readonly l1: { readonly signals: readonly SignalRecord[] };
  readonly l2: {
    readonly evidence: Readonly<Record<EvidenceCondition, number>>;
    readonly learnables: readonly LearnableState[];
  };
  readonly l3: { readonly errors: number; readonly misconceptions: readonly MisconceptionEntry[] };
  readonly l4: LearnerPlan;
}

export interface LearnerLayers {
  readonly observations: readonly Observation[];
  readonly signals: readonly SignalRecord[];
  readonly evidence: readonly Evidence[];
  readonly learnables: readonly LearnableState[];
  readonly readings: readonly ErrorReading[];
  readonly plan: LearnerPlan;
}

/** Every layer, in full (the model keeps summaries of L2 and L3; the failure trace and get_evidence read these). */
export function buildLayers(events: readonly LearningEvent[], o: LearnerModelOptions = {}): LearnerLayers {
  const all = observe(events);
  const observations = o.subject === undefined ? all : all.filter(x => x.subject === o.subject);
  const signals = computeSignals(observations, o);
  const evidence = evidenceOf(observations, o.content);
  const learnables = masteryOf(evidence, o.rules ?? DEFAULT_MASTERY_RULES);
  const readings = readErrors(observations, evidence, o.content);
  return { observations, signals, evidence, learnables, readings, plan: planOf(learnables, readings) };
}

export function buildLearnerModel(events: readonly LearningEvent[], o: LearnerModelOptions = {}): LearnerModel {
  const L = buildLayers(events, o);
  const counts = { independent: 0, supported: 0, after_reveal: 0, repeat: 0, diagnostic: 0, graded: 0, self_report: 0, invalid: 0 };
  for (const e of L.evidence) counts[e.condition]++;
  return {
    format: 'noema.learner-model/v1',
    versions: MODEL_VERSIONS,
    through: L.observations[L.observations.length - 1]?.hlc ?? '',
    l1: { signals: L.signals },
    l2: { evidence: counts, learnables: L.learnables },
    l3: { errors: L.readings.length, misconceptions: misconceptionMap(L.readings) },
    l4: L.plan,
  };
}

/** Whether a kept snapshot was built by the same versions (else it is rebuilt from the log). */
export const snapshotIsCurrent = (m: Pick<LearnerModel, 'versions'>): boolean =>
  JSON.stringify(m.versions) === JSON.stringify(MODEL_VERSIONS);

export interface FailureTrace {
  readonly subject: string;
  readonly item: string;
  readonly learnable: string;
  /** every piece of evidence about the exercise, with how it was read when wrong */
  readonly steps: readonly { readonly evidence: Evidence; readonly reading?: ErrorReading }[];
  readonly state: LearnableState | null;
  readonly signals: readonly SignalRecord[];
}

/** The chain behind one exercise (learn.get_failure_trace): its evidence and conditions, the reading of each wrong answer,
    the state of its learnable and the signals of its subject. */
export function failureTrace(events: readonly LearningEvent[], subject: string, item: string, o: LearnerModelOptions = {}): FailureTrace {
  const L = buildLayers(events, { ...o, subject });
  const readings = new Map(L.readings.map(r => [r.answer, r]));
  const evidence = L.evidence.filter(e => e.item === item);
  const learnable = evidence[0]?.learnable ?? exerciseIn(o.content, subject, item)?.lr ?? item;
  return {
    subject,
    item,
    learnable,
    steps: evidence.map(e => {
      const r = readings.get(e.id);
      return r ? { evidence: e, reading: r } : { evidence: e };
    }),
    state: L.learnables.find(s => s.learnable === learnable) ?? null,
    signals: L.signals.filter(s => s.scope === subject),
  };
}
