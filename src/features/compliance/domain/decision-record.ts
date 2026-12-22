/**
 * The decision record (docs/adr/024; AI Act art. 12 logging, art. 13 transparency, art. 14 oversight): every decision of a
 * learning agent, written so that it can be EXPLAINED to the learner in their language and REPLAYED (the same inputs, seed
 * and versions give the same choice).
 *
 * A record names: the agent and its version, the pedagogy policy version, the rollout mode and the power; the inputs (the
 * learning-log event ids it read, the versions of the signals, of the learner model and of the content); the seed; every
 * candidate with its score and the terms of the score; the chosen action; the governor's checks; what happened to it
 * (applied, observed only, deferred, rejected); the reasons (i18n keys with params and references); the outcome measure
 * declared before (and its value once measured); and every human override.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';

export type Power = 'inform' | 'suggest' | 'nudge' | 'block' | 'enforce';
export const POWERS: readonly Power[] = ['inform', 'suggest', 'nudge', 'block', 'enforce'];
export type RecordedRollout = 'disabled' | 'observe_only' | 'soft_block' | 'hard_block';
export type DecisionStatus = 'applied' | 'observed' | 'deferred' | 'rejected';

export interface RecordReason {
  readonly code: string;
  /** the i18n key of its words (engine catalogue) */
  readonly key: string;
  readonly params?: { readonly [k: string]: string | number | boolean };
  readonly refs?: readonly string[];
}

export interface Candidate {
  readonly action: string;
  readonly target?: string;
  readonly score: number;
  /** the terms of an explainable score (benefit, information, forgetting risk, repair need, transfer gap, goal, variety …) */
  readonly terms?: { readonly [term: string]: number };
}

export interface GovernorCheck {
  readonly rule: string;
  readonly passed: boolean;
  readonly note?: string;
}

export interface Override {
  readonly by: string;
  readonly at: string;
  readonly from: string;
  readonly to: string;
  /** the target of the replacement action, when a person chose one for another target (an alternative) */
  readonly target?: string;
  readonly note?: string;
}

export interface DecisionRecord {
  readonly v: 1;
  readonly id: string;
  /** RFC 3339 */
  readonly at: string;
  readonly day: string;
  readonly account: string;
  readonly agent: { readonly id: string; readonly version: string };
  readonly policy: string;
  readonly rollout: RecordedRollout;
  readonly power: Power;
  readonly inputs: {
    readonly events: readonly string[];
    readonly versions: { readonly [component: string]: string };
    readonly subject?: string;
    readonly item?: string;
  };
  readonly seed: string;
  readonly candidates: readonly Candidate[];
  /** the action, its target, and its detail (a remediation card and technique, a micro-lesson) */
  readonly chosen: { readonly action: string; readonly target?: string; readonly detail?: string } | null;
  readonly checks: readonly GovernorCheck[];
  readonly status: DecisionStatus;
  readonly reasons: readonly RecordReason[];
  readonly outcome?: { readonly measure: string; readonly due?: string; readonly value?: number; readonly at?: string };
  readonly overrides: readonly Override[];
  /** the AI Act high-risk function it belongs to (Annex III point 3), when it does */
  readonly highRisk?: string;
}

export type RecordDraft = Omit<DecisionRecord, 'v' | 'id' | 'overrides'> & { readonly overrides?: readonly Override[] };

/** A stable JSON text: keys sorted at every depth (the same record, the same bytes). */
export function canonical(x: unknown): string {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (x && typeof x === 'object')
    return (
      '{' +
      Object.keys(x)
        .sort()
        .filter(k => (x as Record<string, unknown>)[k] !== undefined)
        .map(k => JSON.stringify(k) + ':' + canonical((x as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(x);
}

/** The record of a draft: its id is the time and a hash of what decided it (agent, inputs, seed, candidates, choice). */
export function makeRecord(d: RecordDraft): DecisionRecord {
  const basis = canonical({
    agent: d.agent,
    policy: d.policy,
    inputs: d.inputs,
    seed: d.seed,
    candidates: d.candidates,
    chosen: d.chosen,
    account: d.account,
  });
  const stamp = d.at
    .replace(/[^0-9]/g, '')
    .slice(0, 17)
    .padEnd(17, '0');
  return Object.freeze({ v: 1, id: `dr_${stamp}_${sha256Hex(basis).slice(0, 12)}`, ...d, overrides: d.overrides ?? [] });
}

/** A human override, appended (a record is never rewritten otherwise). */
export function withOverride(r: DecisionRecord, o: Override): DecisionRecord {
  return Object.freeze({ ...r, overrides: [...r.overrides, o] });
}

/** Replays a decision: the agent's decide function, given the recorded inputs and seed, must choose the same. */
export function replays(r: DecisionRecord, decide: (inputs: DecisionRecord['inputs'], seed: string) => DecisionRecord['chosen']): boolean {
  return canonical(decide(r.inputs, r.seed)) === canonical(r.chosen);
}

/** One line of an explanation: an i18n key and its params (a param whose value starts with "@" is itself a key). */
export interface ExplanationLine {
  readonly key: string;
  readonly params: { readonly [k: string]: string | number | boolean };
}

/** What the learner reads about a decision, in order: what happened, why (each reason), the checks that held it back,
    and how to change it. Only keys: the UI translates them (the learner's language). */
export function explain(r: DecisionRecord): readonly ExplanationLine[] {
  const agent = '@ui.agent.name.' + r.agent.id;
  const out: ExplanationLine[] = [{ key: 'ui.decision.headline.' + r.status, params: { agent } }];
  for (const reason of r.reasons) out.push({ key: reason.key, params: reason.params ?? {} });
  for (const c of r.checks) if (!c.passed) out.push({ key: 'ui.decision.check.' + c.rule, params: {} });
  for (const o of r.overrides) out.push({ key: 'ui.decision.overridden', params: { at: o.at } });
  out.push({ key: r.status === 'applied' ? 'ui.decision.change' : 'ui.decision.nothing_to_change', params: {} });
  return out;
}
