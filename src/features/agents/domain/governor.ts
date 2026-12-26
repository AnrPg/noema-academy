/**
 * The governor (ADR 019, 024; design doc D §5.3, plan task L2-AGT): the only part that decides. For each proposal, in a
 * stable order (agent priority, then score, then action and target), it runs the checks and writes ONE decision record:
 *   1. a claim that is a myth ("learning styles" …) → rejected;
 *   2. an action outside the agent's manifest, or above its power (agents.<id>.max_power) → rejected;
 *   3. an action the pedagogy policy does not justify → rejected;
 *   4. a target another agent of higher priority already took → rejected (conflict); only an applied decision takes a
 *      target (what is only observed never shows, so it may not hold back an agent that is on);
 *   5. for what reaches the learner: quiet mode, quiet hours, the day's intervention budget (wellbeing.intervention_budget,
 *      at least 3 minutes apart) → deferred;
 *   6. the rollout mode: observe_only → observed (recorded, never shown), soft_block / hard_block → applied;
 *      disabled → no record at all (the agent does not run).
 * Deterministic: the same blackboard and proposals give the same records byte for byte (the seed is a hash of the inputs).
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import {
  canonical,
  type DecisionRecord,
  type DecisionStatus,
  type GovernorCheck,
  type Power,
  type RecordDraft,
} from '../../compliance/domain/decision-record.ts';
import { actionInfo, MYTHS, POWER_RANK, type ActionId } from './actions.ts';
import { AGENT_PRIORITY, agentOf, AGENTS, type AgentManifest } from './agents.ts';
import type { Blackboard, Proposal, Rollout } from './blackboard.ts';
import { effectiveOf } from './effective.ts';
import { bindingOf, SELF_STUDY_POLICY, type PedagogyPolicy } from './policy.ts';

/** The AI Act high-risk function (high_risk.json) an action belongs to. */
const HIGH_RISK: Partial<Record<ActionId, string>> = {
  remediate: 'Ξ5',
  probe: 'Ξ6',
  prereq_detour: 'Ξ7',
  recheck: 'Ξ9',
  plan_session: 'Ξ10',
};

/** The default power cap of each agent (the settings catalogue's agents.<id>.max_power). */
export const DEFAULT_MAX_POWER: Readonly<Record<string, Power>> = Object.freeze({
  memory: 'suggest',
  errors: 'suggest',
  diagnosis: 'suggest',
  planner: 'suggest',
  metacog: 'nudge',
  wellbeing: 'nudge',
  feedback: 'suggest',
  quality: 'inform',
  pedagogy: 'suggest',
  outcomes: 'inform',
  // the teacher's advisor (docs/adr/099): it informs, never more
  advisor: 'inform',
});

/** The least time between two interventions that reach the learner. */
export const MIN_GAP_MS = 3 * 60_000;

/** What the governor already let through today (from the day's records). */
export interface GovernorDay {
  readonly applied: number;
  /** epoch ms of the last applied intervention, or null */
  readonly lastAt: number | null;
}

const DAY_DELTA: Readonly<Record<string, number>> = {
  misconception_gone_7d: 7,
  hypothesis_closed: 7,
  calibration_improves: 14,
  technique_taken_up: 14,
};
const addDays = (day: string, n: number): string => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

const minutesOf = (hhmm: string): number | null => {
  const m = /^(\d\d):(\d\d)$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const inQuietHours = (range: { readonly from: string; readonly to: string } | null, minutes: number): boolean => {
  const from = range ? minutesOf(range.from) : null;
  const to = range ? minutesOf(range.to) : null;
  if (from === null || to === null || from === to) return false;
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
};

const order = (a: Proposal, b: Proposal): number =>
  (AGENT_PRIORITY[a.agent] ?? 99) - (AGENT_PRIORITY[b.agent] ?? 99) ||
  b.score - a.score ||
  (a.action < b.action ? -1 : a.action > b.action ? 1 : 0) ||
  ((a.target ?? '') < (b.target ?? '') ? -1 : (a.target ?? '') > (b.target ?? '') ? 1 : 0);

/**
 * What the governor reads of a board: the moment, the account, the settings and what the run rests on. A learner's
 * blackboard is one; the teacher's advisor (docs/adr/099) passes its own, built from the teacher's data.
 */
export type GovernorBoard = Pick<Blackboard, 'account' | 'at' | 'now' | 'day' | 'localMinutes' | 'settings' | 'events' | 'versions'>;

export interface Decision {
  readonly proposal: Proposal;
  readonly draft: RecordDraft;
}

export function govern(
  bb: GovernorBoard,
  proposals: readonly Proposal[],
  day: GovernorDay = { applied: 0, lastAt: null },
  o: { readonly policy?: PedagogyPolicy; readonly agents?: readonly AgentManifest[] } = {},
): Decision[] {
  const policy = o.policy ?? SELF_STUDY_POLICY;
  const manifests = o.agents ?? AGENTS;
  const s = bb.settings;
  const taken = new Map<string, string>();
  let applied = day.applied;
  let lastAt = day.lastAt;
  const out: Decision[] = [];
  const sorted = [...proposals].sort(order);
  for (const p of sorted) {
    const rollout: Rollout = s.rollout[p.agent] ?? 'observe_only';
    if (rollout === 'disabled') continue;
    const manifest = manifests.find(m => m.id === p.agent) ?? agentOf(p.agent);
    const info = actionInfo(p.action);
    const cap = (s.maxPower[p.agent] ?? DEFAULT_MAX_POWER[p.agent] ?? 'inform') as Power;
    const power: Power = info?.power ?? 'enforce';
    const key = `${p.subject ?? ''}|${p.target ?? ''}`;
    const reaches = power !== 'inform' && rollout !== 'observe_only';
    const checks: GovernorCheck[] = [];
    const judge = (): DecisionStatus => {
      const fail = (rule: string, st: DecisionStatus, note?: string): DecisionStatus => {
        checks.push({ rule, passed: false, ...(note !== undefined ? { note } : {}) });
        return st;
      };
      const myth = (p.claims ?? []).find(c => MYTHS.includes(c));
      if (myth !== undefined) return fail('myth', 'rejected', myth);
      checks.push({ rule: 'myth', passed: true });
      if (!manifest || !info || !manifest.actions.includes(p.action as ActionId)) return fail('manifest', 'rejected', p.action);
      checks.push({ rule: 'manifest', passed: true });
      if (POWER_RANK[power] > POWER_RANK[cap]) return fail('power', 'rejected', `${power}>${cap}`);
      checks.push({ rule: 'power', passed: true });
      if (!bindingOf(policy, info.term)) return fail('policy', 'rejected', info.term);
      checks.push({ rule: 'policy', passed: true });
      if (p.target !== undefined && power !== 'inform') {
        const by = taken.get(key);
        if (by !== undefined && by !== p.agent) return fail('conflict', 'rejected', by);
        checks.push({ rule: 'conflict', passed: true });
      }
      if (reaches) {
        if (s.quietMode) return fail('quiet_mode', 'deferred');
        if (inQuietHours(s.quietHours, bb.localMinutes)) return fail('quiet_hours', 'deferred');
        if (applied >= s.interventionBudget || (lastAt !== null && bb.now - lastAt < MIN_GAP_MS))
          return fail('budget', 'deferred', `${applied}/${s.interventionBudget}`);
        checks.push({ rule: 'budget', passed: true });
      }
      if (rollout === 'observe_only') return fail('rollout', 'observed');
      checks.push({ rule: 'rollout', passed: true });
      return 'applied';
    };
    const final = judge();
    if (final === 'applied' && p.target !== undefined && power !== 'inform' && !taken.has(key)) taken.set(key, p.agent);
    if (final === 'applied' && reaches) {
      applied++;
      // the budget's gap counts between runs: what one run applies is one session's plan, spaced by the UI
      lastAt = bb.now - MIN_GAP_MS;
    }

    const candidates = sorted
      .filter(c => c.agent === p.agent && c.action === p.action)
      .map(c => ({ action: c.action, ...(c.target !== undefined ? { target: c.target } : {}), score: c.score, terms: c.terms }));
    const seed = sha256Hex(canonical({ account: bb.account, day: bb.day, agent: p.agent, events: bb.events })).slice(0, 16);
    const measure = info?.measure ?? 'none';
    const highRisk = HIGH_RISK[p.action as ActionId];
    const draft: RecordDraft = {
      at: bb.at,
      day: bb.day,
      account: bb.account,
      agent: { id: p.agent, version: manifest?.version ?? '0' },
      policy: policy.id,
      rollout,
      power,
      inputs: {
        events: bb.events,
        versions: bb.versions,
        ...(p.subject !== undefined ? { subject: p.subject } : {}),
      },
      seed,
      candidates,
      chosen: {
        action: p.action,
        ...(p.target !== undefined ? { target: p.target } : {}),
        ...(p.detail !== undefined ? { detail: p.detail } : {}),
      },
      checks,
      status: final,
      reasons: p.reasons,
      ...(measure !== 'none' && (final === 'applied' || final === 'observed')
        ? { outcome: { measure, due: addDays(bb.day, DAY_DELTA[measure] ?? 1) } }
        : {}),
      ...(highRisk !== undefined ? { highRisk } : {}),
    };
    out.push({ proposal: p, draft });
  }
  return out;
}

/** The day so far, from the records already written today: what ends as applied, a person's decision included. */
export function dayOf(
  records: readonly Pick<DecisionRecord, 'day' | 'status' | 'at' | 'power' | 'chosen' | 'overrides'>[],
  today: string,
): GovernorDay {
  let applied = 0;
  let lastAt: number | null = null;
  for (const r of records) {
    if (r.day !== today || r.power === 'inform') continue;
    const e = effectiveOf(r);
    if (e.status !== 'applied') continue;
    applied++;
    const t = Date.parse(e.at);
    if (lastAt === null || t > lastAt) lastAt = t;
  }
  return { applied, lastAt };
}
