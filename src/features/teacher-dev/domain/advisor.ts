/**
 * The teacher's advisor (plan TD1-SIM, code Τ4, docs/adr/099): an agent of the L2 framework (src/features/agents, its
 * manifest `advisor`) that proposes ONE technique a week from the training rules (suggestions.ts: one place for the
 * rules). Pure and deterministic: the same week and the same data give the same proposal, the same decision record and
 * the same suggestion.
 *
 *  · The week is the ISO week (Monday to Sunday) in the tenant's time zone (its settings, docs/adr/049; UTC when it has
 *    none). The data are read up to the week's first moment, so a suggestion does not move within its week; once made
 *    it is kept (one per week), and later reads give it back.
 *  · The order is the design doc's (D §7.7) first, then phase 3's; a pattern without a technique, a unit or a scenario is
 *    never proposed (the first steps are not a pattern in data). The technique suggested last week is passed over when
 *    another one is there, so the advisor does not repeat itself.
 *  · The proposal goes through the governor like every agent's (manifest, power, policy, rollout): it informs only and
 *    runs observe_only, so its decision is `observed` — it changes nothing in the teacher's work; the teacher reads it
 *    when they ask. The decision declares its outcome before (`technique_taken_up`, due 14 days later).
 *  · Never a score, rank or grade of the teacher: the record keeps what, why (the pattern and its evidence size), the
 *    evidence ids, the version and when; the candidates' internal weights stay out of it.
 */
import { canonical, makeRecord, type DecisionRecord } from '../../compliance/domain/decision-record.ts';
import {
  DEFAULT_AGENT_SETTINGS,
  govern,
  TEACHER_AGENTS,
  TEACHER_DEV_POLICY,
  why,
  type GovernorBoard,
  type Proposal,
} from '../../agents/domain/index.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import { instantOf, wallOf } from '../../tutoring/domain/zone.ts';
import {
  ADVISOR_AGENT,
  ADVISOR_OUTCOME_DAYS,
  ADVISOR_VERSION,
  type AdvisorDecision,
  type AdvisorSuggestion,
  type TrainingPattern,
} from '../../../contracts/tdev-reflection.ts';
import type { Suggestion } from './suggestions.ts';

export const ADVISOR_ENGINE = `advisor@${ADVISOR_VERSION}`;
const DAY = 86_400_000;

/** The advisor's order: the design doc's patterns (D §7.7) first, then phase 3's. */
export const ADVISOR_ORDER: readonly TrainingPattern[] = [
  'misconception_after_reteach',
  'plans_without_retrieval',
  'unused_distractors',
  'feedback_self_level',
  'predictions_off',
  'lessons_off_plan',
  'misconceptions_in_class',
  'stuck_items',
  'learners_need_help',
  'diagnostic_accuracy',
  'diagnostic_probing',
  'diagnostic_reconstruction',
  'diagnostic_assessment',
];

export interface IsoWeek {
  /** 2027-W09 */
  readonly week: string;
  /** Monday 00:00 in the zone, and the next Monday's (epoch ms) */
  readonly start: number;
  readonly end: number;
  readonly timeZone: string;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** The ISO week of a moment in a time zone (Monday first; the week of the year's first Thursday is week 1). */
export function isoWeekOf(at: number, timeZone: string): IsoWeek {
  const w = wallOf(at, timeZone);
  // the calendar date's Thursday decides the ISO year
  const date = Date.UTC(w.year, w.month - 1, w.day);
  const monday = date - (w.weekday - 1) * DAY;
  const thursday = monday + 3 * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const jan4Weekday = new Date(jan4).getUTCDay() || 7;
  const week1 = jan4 - (jan4Weekday - 1) * DAY;
  const n = Math.round((monday - week1) / (7 * DAY)) + 1;
  const m = new Date(monday);
  const next = new Date(monday + 7 * DAY);
  // midnight never skips a day; where a zone's clock skips midnight itself, its first instant after it
  const at0 = (d: Date) =>
    instantOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, timeZone) ??
    instantOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 60, timeZone) ??
    d.getTime();
  return { week: `${pad(year, 4)}-W${pad(n)}`, start: at0(m), end: at0(next), timeZone };
}

/** The suggestion a week proposes from the rules' output, in the advisor's order (null: none fits). */
export function chooseWeekly(
  suggestions: readonly Suggestion[],
  lastTerm: string | null,
): { chosen: Suggestion; considered: Suggestion[] } | null {
  const eligible = ADVISOR_ORDER.flatMap(code => {
    const s = suggestions.find(x => x.code === code);
    return s && s.technique !== null && s.axis !== null && s.scenarios.length && s.evidence > 0 ? [s] : [];
  });
  if (!eligible.length) return null;
  const fresh = eligible.filter(s => s.technique !== lastTerm);
  const chosen = (fresh.length ? fresh : eligible)[0];
  if (!chosen) return null;
  return { chosen, considered: [chosen, ...eligible.filter(s => s !== chosen)] };
}

export interface WeeklyInput {
  readonly tenantId: string;
  readonly personId: string;
  readonly week: IsoWeek;
  readonly suggestions: readonly Suggestion[];
  /** the term the advisor suggested the week before (null: none kept) */
  readonly lastTerm: string | null;
  /** when it is made, and its id */
  readonly now: number;
  readonly id: string;
}

/** The week's proposal, decided by the governor and kept as an AdvisorSuggestion (null: no pattern this week). */
export function weeklySuggestion(i: WeeklyInput): { suggestion: AdvisorSuggestion; record: DecisionRecord } | null {
  const pick = chooseWeekly(i.suggestions, i.lastTerm);
  if (!pick) return null;
  const s = pick.chosen;
  const scenarioId = s.scenarios[0];
  if (s.technique === null || s.axis === null || scenarioId === undefined) return null;
  const at = new Date(i.week.start).toISOString();
  const board: GovernorBoard = {
    account: i.personId,
    at,
    now: i.week.start,
    day: at.slice(0, 10),
    localMinutes: 0,
    settings: {
      ...DEFAULT_AGENT_SETTINGS,
      rollout: { [ADVISOR_AGENT]: 'observe_only' },
      maxPower: { [ADVISOR_AGENT]: 'inform' },
    },
    // what it rests on: the teacher's own records, never a learner's
    events: [...s.evidenceIds],
    versions: { advisor: ADVISOR_VERSION, rules: ADVISOR_ENGINE },
  };
  // the candidates' order is their weight: the first is the one chosen (weights never leave this function)
  const proposals: Proposal[] = pick.considered.map((c, k) => ({
    agent: ADVISOR_AGENT,
    action: 'suggest_technique',
    target: c.technique ?? c.code,
    score: Math.round((1 - k / (pick.considered.length + 1)) * 1000) / 1000,
    terms: { evidence: c.evidence },
    reasons: [why(`tdev_${c.code}`, { evidence: c.evidence, classes: c.classes })],
    detail: `${c.code}:${c.scenarios[0] ?? ''}`,
  }));
  const decided = govern(
    board,
    proposals.slice(0, 1),
    { applied: 0, lastAt: null },
    { policy: TEACHER_DEV_POLICY, agents: TEACHER_AGENTS },
  );
  const draft = decided[0]?.draft;
  if (!draft) return null;
  const record = makeRecord({
    ...draft,
    candidates: proposals.map(p => ({ action: p.action, ...(p.target !== undefined ? { target: p.target } : {}), score: p.score })),
  });
  const decision: AdvisorDecision = {
    id: record.id,
    agent: record.agent,
    policy: record.policy,
    rollout: record.rollout === 'disabled' ? 'observe_only' : record.rollout,
    power: record.power === 'suggest' ? 'suggest' : 'inform',
    status: record.status,
    checks: record.checks.map(c => ({ rule: c.rule, passed: c.passed, ...(c.note !== undefined ? { note: c.note } : {}) })),
    seed: record.seed,
    considered: pick.considered.map(c => c.code),
    outcome: {
      measure: record.outcome?.measure ?? 'technique_taken_up',
      due: record.outcome?.due ?? new Date(i.week.start + ADVISOR_OUTCOME_DAYS * DAY).toISOString().slice(0, 10),
    },
  };
  return {
    record,
    suggestion: {
      id: i.id,
      tenantId: i.tenantId,
      personId: i.personId,
      week: i.week.week,
      weekStart: i.week.start,
      pattern: s.code,
      term: s.technique,
      axis: s.axis,
      scenarioId,
      evidence: { size: s.evidence, classes: s.classes },
      evidenceIds: s.evidenceIds.slice(0, 50),
      engineVersion: ADVISOR_ENGINE,
      decision,
      outcome: null,
      createdAt: i.now,
    },
  };
}

/** What the teacher did with their training and planning after a suggestion: the terms of what they did, and when. */
export interface TakenUp {
  readonly at: number;
  readonly terms: readonly string[];
}

/**
 * The outcome loop's measure `technique_taken_up` (docs/adr/024): once due, 1 when the teacher practised (a completed
 * run of a scenario with the term, a rehearsal with it) or planned or taught with the term (a plan, a reflection) in the
 * ADVISOR_OUTCOME_DAYS after the suggestion's week started (the window its decision declares, `outcome.due`, whenever the
 * suggestion was first read in that week); 0 otherwise. Null while it is not due. It measures the advisor, never the
 * teacher.
 */
export function takenUp(s: AdvisorSuggestion, did: readonly TakenUp[], now: number): 0 | 1 | null {
  const until = s.weekStart + ADVISOR_OUTCOME_DAYS * DAY;
  const hit = did.some(x => x.at >= s.weekStart && x.at < until && x.terms.includes(s.term));
  if (hit) return 1;
  return now >= until ? 0 : null;
}

/** The suggestions read back as decision records, for the framework's outcome comparison (agentOutcomes). */
export function recordOf(s: AdvisorSuggestion): DecisionRecord {
  return {
    v: 1,
    id: s.decision.id,
    at: new Date(s.weekStart).toISOString(),
    day: new Date(s.weekStart).toISOString().slice(0, 10),
    account: s.personId,
    agent: s.decision.agent,
    policy: s.decision.policy,
    rollout: s.decision.rollout,
    power: s.decision.power,
    inputs: { events: s.evidenceIds, versions: { advisor: s.engineVersion } },
    seed: s.decision.seed,
    candidates: [],
    chosen: { action: 'suggest_technique', target: s.term, detail: `${s.pattern}:${s.scenarioId}` },
    checks: s.decision.checks,
    status: s.decision.status,
    reasons: [why(`tdev_${s.pattern}`, { evidence: s.evidence.size })],
    outcome: {
      measure: s.decision.outcome.measure,
      due: s.decision.outcome.due,
      ...(s.outcome ? { value: s.outcome.value, at: new Date(s.outcome.at).toISOString() } : {}),
    },
    overrides: [],
  };
}

/** A stable fingerprint of what a week's suggestion rests on (tests: the same data, the same suggestion). */
export const fingerprint = (s: AdvisorSuggestion): string =>
  sha256Hex(canonical({ week: s.week, pattern: s.pattern, term: s.term, scenario: s.scenarioId, evidence: s.evidenceIds }));
