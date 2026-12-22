/**
 * The blackboard (ADR 019; design doc D §5): what every learning agent reads, built once per run from the learning log —
 * the learner model's layers, the hypotheses, the metacognition profile, the state of the last session — plus the
 * settings that bound the agents. Agents write proposals only (agents.ts); the governor decides (governor.ts). Nothing here
 * reads a clock: the caller passes the moment of the run, so the same log and moment give the same blackboard.
 */
import type { ContentIndex } from '../../study/domain/learner/l0/content.ts';
import { exerciseIn } from '../../study/domain/learner/l0/content.ts';
import { DIAGNOSIS_VERSION, hypothesesOf, type Hypothesis } from '../../study/domain/learner/l3/diagnosis.ts';
import { METACOG_VERSION, metacogProfile, withAccountStage, type MetacogProfile } from '../../study/domain/learner/l3/metacog.ts';
import { cognitiveState, lastSession, WELLBEING_VERSION, type StateReading } from '../../study/domain/learner/l3/wellbeing.ts';
import { buildLayers, MODEL_VERSIONS, type LearnerLayers } from '../../study/domain/learner/model.ts';
import { observe, type Observation } from '../../study/domain/learner/l0/observations.ts';
import type { LearningEvent } from '../../study/domain/events/types.ts';
import type { RecordReason } from '../../compliance/domain/decision-record.ts';

export type Rollout = 'disabled' | 'observe_only' | 'soft_block' | 'hard_block';

/** The settings the agents and the governor read (resolved for this learner: settings catalogue). */
export interface AgentSettings {
  readonly rollout: Readonly<Record<string, Rollout>>;
  readonly maxPower: Readonly<Record<string, string>>;
  readonly policy: string;
  readonly interventionBudget: number;
  readonly quietMode: boolean;
  /** wellbeing.quiet_hours, in the learner's time ("HH:MM"), or null for none */
  readonly quietHours: { readonly from: string; readonly to: string } | null;
  readonly maxProbesDaily: number;
  readonly recheckDays: readonly number[];
  readonly minStage: number;
  readonly minThinkSeconds: number;
  readonly hyperCorrection: boolean;
  readonly lanes: { readonly retention: number; readonly diagnosis: number };
  readonly sessionMinutes: number;
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = Object.freeze({
  rollout: Object.freeze({}),
  maxPower: Object.freeze({}),
  policy: 'noema-self-study@1.0.0',
  interventionBudget: 3,
  quietMode: false,
  quietHours: null,
  maxProbesDaily: 1,
  recheckDays: Object.freeze([1, 7, 21, 35]),
  minStage: 0,
  minThinkSeconds: 8,
  hyperCorrection: true,
  lanes: Object.freeze({ retention: 0.7, diagnosis: 0.3 }),
  sessionMinutes: 15,
});

export interface Blackboard {
  readonly account: string;
  /** the moment of the run (RFC 3339), its epoch ms, and the learner's day */
  readonly at: string;
  readonly now: number;
  readonly day: string;
  /** the learner's local minutes since midnight (quiet hours) */
  readonly localMinutes: number;
  readonly subject?: string;
  readonly layers: LearnerLayers;
  readonly hypotheses: readonly Hypothesis[];
  readonly metacog: MetacogProfile;
  readonly state: StateReading;
  readonly content?: ContentIndex;
  readonly settings: AgentSettings;
  /** probes already answered today */
  readonly probesToday: number;
  /** the account's observations without a subject (predictions, reflections, the stage): they hold for every board */
  readonly sessionObservations: readonly Observation[];
  /** the log ids the run read (the latest ones; a record names what it rests on) */
  readonly events: readonly string[];
  readonly versions: Readonly<Record<string, string>>;
}

export interface BoardInput {
  readonly account: string;
  readonly events: readonly LearningEvent[];
  readonly at: string;
  readonly day: string;
  readonly localMinutes?: number;
  readonly subject?: string;
  readonly content?: ContentIndex;
  readonly settings?: Partial<AgentSettings>;
}

export function buildBlackboard(i: BoardInput): Blackboard {
  const settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, ...i.settings };
  const layers = buildLayers(i.events, {
    ...(i.content ? { content: i.content } : {}),
    ...(i.subject !== undefined ? { subject: i.subject } : {}),
  });
  const hypotheses = hypothesesOf(layers, i.content, { recheckDays: settings.recheckDays });
  // account-scoped observations (the chosen stage, today's probes) hold for every subject's board
  const all = i.subject === undefined ? layers.observations : observe(i.events);
  const metaObs = withAccountStage(layers.observations, all);
  const metacog = metacogProfile(metaObs, layers.evidence, hypotheses, {
    minStage: settings.minStage,
    minThinkSeconds: settings.minThinkSeconds,
  });
  const now = Date.parse(i.at);
  const session = lastSession(layers.observations);
  const state = cognitiveState(
    session,
    item => {
      const o = session.find(s => s.item === item);
      return o?.subject !== undefined ? exerciseIn(i.content, o.subject, item)?.type : undefined;
    },
    (subject, item) => exerciseIn(i.content, subject, item)?.lr ?? item,
  );
  const probesToday = all.filter(o => o.probe === true && o.day === i.day).length;
  const events = layers.observations.slice(-50).map(o => o.id);
  const versions = {
    model: `l0.${MODEL_VERSIONS.l0}+l1.${MODEL_VERSIONS.l1}+l2.${MODEL_VERSIONS.l2}+l3.${MODEL_VERSIONS.l3}+l4.${MODEL_VERSIONS.l4}`,
    diagnosis: String(DIAGNOSIS_VERSION),
    metacog: String(METACOG_VERSION),
    wellbeing: String(WELLBEING_VERSION),
  };
  return {
    account: i.account,
    at: i.at,
    now,
    day: i.day,
    localMinutes: i.localMinutes ?? 12 * 60,
    ...(i.subject !== undefined ? { subject: i.subject } : {}),
    layers,
    hypotheses,
    metacog,
    state,
    ...(i.content ? { content: i.content } : {}),
    settings,
    probesToday,
    sessionObservations: i.subject === undefined ? [] : all.filter(o => o.subject === undefined),
    events,
    versions,
  };
}

/** One proposal of an agent, posted on the blackboard. */
export interface Proposal {
  readonly agent: string;
  readonly action: string;
  readonly target?: string;
  readonly subject?: string;
  readonly score: number;
  /** the terms of the score (each named, so the score is explainable) */
  readonly terms: Readonly<Record<string, number>>;
  readonly reasons: readonly RecordReason[];
  /** claims the proposal rests on (the governor rejects a myth: actions.ts MYTHS) */
  readonly claims?: readonly string[];
  /** a material detail (a card, a technique, a micro-lesson) */
  readonly detail?: string;
}

/** A reason: its code, the key ui.why.<code>, params and refs. */
export const why = (
  code: string,
  params?: Readonly<Record<string, string | number | boolean>>,
  refs?: readonly string[],
): RecordReason => ({
  code,
  key: 'ui.why.' + code,
  ...(params ? { params } : {}),
  ...(refs && refs.length ? { refs } : {}),
});
