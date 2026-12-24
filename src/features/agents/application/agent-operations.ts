/**
 * The learning agents' operations on a bus (src/contracts/operations/catalog/agents.ts; plan tasks L2-AGT, L2-EVAL,
 * LX-OUT). A run reads the learning log and the learner's settings into a blackboard, lets every agent propose, lets the
 * governor decide, and keeps one decision record per proposal (the records store). A person can decide what was only
 * observed or put off, or override any decision; the record keeps both. The outcomes are read later from the log.
 */
import { localMoment } from '../../../kernel/day.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import { AGENT_IDS } from '../../../contracts/settings/index.ts';
import { explain, type DecisionRecord } from '../../compliance/domain/decision-record.ts';
import type { DecisionRecords } from '../../compliance/application/decision-records.ts';
import type { EventDataMap, LearningEvent } from '../../study/domain/events/types.ts';
import type { EventDraft } from '../../study/domain/events/event.ts';
import { EMPTY_CONTENT, mergeContent, type ContentIndex } from '../../study/domain/learner/l0/content.ts';
import {
  agentOutcomes,
  blueprint,
  buildBlackboard,
  compareInterventions,
  dayOf,
  DEFAULT_AGENT_SETTINGS,
  effectiveOf,
  govern,
  measureOf,
  nextActivity,
  proposalsOf,
  sessionStep,
  type AgentSettings,
  type Blackboard,
  type Chosen,
  type Proposal,
  type Rollout,
} from '../domain/index.ts';

export interface AgentOperationsDeps {
  /** the learning log; `record` keeps what the learner chose (alternative.chosen) */
  readonly log: {
    events(): AsyncResult<LearningEvent[]>;
    record?<T extends keyof EventDataMap>(draft: EventDraft<T>): Result<LearningEvent<T>>;
  };
  readonly content?: (subject: string) => AsyncResult<ContentIndex>;
  /** the learner's effective settings, and their own level to set (the settings service) */
  readonly settings?: {
    get(key: string): AsyncResult<unknown>;
    set(key: string, value: unknown): AsyncResult<{ readonly event: string }>;
  };
  readonly records: DecisionRecords;
  readonly clock: { now(): number };
  /** the learner's local day and minutes since midnight (their time zone: the streak and quiet hours) */
  readonly local?: (now: number) => { readonly day: string; readonly minutes: number };
  readonly newId: () => string;
}

type Bus = {
  handle(
    name: string,
    h: (
      input: never,
      ctx: { readonly principal: { readonly id: string; readonly kind: string } },
    ) => AsyncResult<{ readonly data: unknown; readonly events?: readonly string[] }>,
  ): void;
};

const notFound = (id: string): NoemaError => new NoemaError('records.not_found', `no decision record ${id}`, { params: { id } });

/** The settings the agents read, resolved for the learner (each falls back to the catalogue's default). */
export async function readAgentSettings(get?: (key: string) => AsyncResult<unknown>): Promise<AgentSettings> {
  if (!get) return DEFAULT_AGENT_SETTINGS;
  const v = async <T>(key: string, fallback: T): Promise<T> => {
    const r = await get(key);
    return r.ok && r.value !== undefined && r.value !== null ? (r.value as T) : fallback;
  };
  const D = DEFAULT_AGENT_SETTINGS;
  const rollout: Record<string, Rollout> = {};
  const maxPower: Record<string, string> = {};
  for (const a of AGENT_IDS) {
    rollout[a] = await v<Rollout>(`agents.${a}.rollout`, 'observe_only');
    const p = await v<string | null>(`agents.${a}.max_power`, null);
    if (p !== null) maxPower[a] = p;
  }
  return {
    rollout,
    maxPower,
    policy: await v('pedagogy.policy_version', D.policy),
    interventionBudget: await v('wellbeing.intervention_budget', D.interventionBudget),
    quietMode: await v('wellbeing.quiet_mode', D.quietMode),
    quietHours: await v('wellbeing.quiet_hours', D.quietHours),
    maxProbesDaily: await v('learning.diagnosis.max_probes_daily', D.maxProbesDaily),
    recheckDays: await v('learning.recheck.days', D.recheckDays),
    minStage: await v('metacog.min_stage', D.minStage),
    minThinkSeconds: await v('learning.hints.min_think_seconds', D.minThinkSeconds),
    hyperCorrection: await v('learning.feedback.hyper_correction', D.hyperCorrection),
    lanes: await v('planner.lanes', D.lanes),
    sessionMinutes: await v('learning.session.default_minutes', D.sessionMinutes),
  };
}

/** A record read back as the proposal it decided (for the blueprint). */
const proposalOf = (r: DecisionRecord): Proposal | null =>
  r.chosen === null
    ? null
    : {
        agent: r.agent.id,
        action: r.chosen.action,
        ...(r.chosen.target !== undefined ? { target: r.chosen.target } : {}),
        ...(r.inputs.subject !== undefined ? { subject: r.inputs.subject } : {}),
        score: r.candidates.find(c => c.action === r.chosen?.action && c.target === r.chosen.target)?.score ?? 0,
        terms: {},
        reasons: r.reasons,
        ...(r.chosen.detail !== undefined ? { detail: r.chosen.detail } : {}),
      };

export function handleAgentOperations(bus: Bus, d: AgentOperationsDeps, accountOf: (principalId: string) => string): void {
  const local = (now: number) => d.local?.(now) ?? localMoment(now);
  const contentFor = async (subject: string | undefined, events: readonly LearningEvent[]): AsyncResult<ContentIndex> => {
    if (!d.content) return ok(EMPTY_CONTENT);
    if (subject !== undefined) return d.content(subject);
    const all: Record<string, ContentIndex> = {};
    for (const s of [...new Set(events.map(e => e.subject).filter((x): x is string => x !== undefined))].sort()) {
      const c = await d.content(s);
      if (!c.ok) return c;
      all[s] = c.value;
    }
    return ok(mergeContent(all));
  };
  const board = async (account: string, subject?: string, minutes?: number): AsyncResult<Blackboard> => {
    const events = await d.log.events();
    if (!events.ok) return events;
    const c = await contentFor(subject, events.value);
    if (!c.ok) return c;
    const settings = await readAgentSettings(d.settings ? k => d.settings?.get(k) ?? Promise.resolve(ok(undefined)) : undefined);
    const now = d.clock.now();
    const l = local(now);
    return ok(
      buildBlackboard({
        account,
        events: events.value,
        at: new Date(now).toISOString(),
        day: l.day,
        localMinutes: l.minutes,
        ...(subject !== undefined ? { subject } : {}),
        content: c.value,
        settings: minutes !== undefined ? { ...settings, sessionMinutes: minutes } : settings,
      }),
    );
  };
  // every record of the learner's day (no count limit): the local day lies within two UTC days of now
  const today = async (account: string, day: string): AsyncResult<readonly DecisionRecord[]> => {
    const since = new Date(d.clock.now() - 2 * 86_400_000).toISOString();
    const r = await d.records.list(account, undefined, undefined, since);
    return r.ok ? ok(r.value.filter(x => x.day === day)) : r;
  };
  // one plan at a time per learner: the day's budget is read and spent without another run in between
  const queue = new Map<string, Promise<unknown>>();
  const serial = <T>(account: string, run: () => Promise<T>): Promise<T> => {
    const next = (queue.get(account) ?? Promise.resolve()).then(run, run);
    const done = next.then(
      () => undefined,
      () => undefined,
    );
    queue.set(account, done);
    void done.then(() => {
      if (queue.get(account) === done) queue.delete(account);
    });
    return next;
  };

  bus.handle('agents.get_blackboard', async (input: { subject?: string }, ctx) => {
    const bb = await board(accountOf(ctx.principal.id), input.subject);
    if (!bb.ok) return bb;
    const b = bb.value;
    return ok({
      data: {
        day: b.day,
        state: b.state,
        stage: b.metacog.stage,
        hypotheses: b.hypotheses.length,
        plan: b.layers.plan,
        // what the agents propose, without their scores and terms (they carry the model's internal probabilities, D §7)
        proposals: proposalsOf(b).map(p => ({
          agent: p.agent,
          action: p.action,
          ...(p.target !== undefined ? { target: p.target } : {}),
          ...(p.subject !== undefined ? { subject: p.subject } : {}),
          reasons: p.reasons,
          ...(p.detail !== undefined ? { detail: p.detail } : {}),
        })),
      },
    });
  });

  bus.handle('agents.list_proposals', async (input: { agent?: string; status?: string; since?: string; limit?: number }, ctx) => {
    const r = await d.records.list(accountOf(ctx.principal.id), input.agent, input.status === undefined ? input.limit : 500);
    if (!r.ok) return r;
    const rows = r.value
      .filter(x => (input.status === undefined || x.status === input.status) && (input.since === undefined || x.at >= input.since))
      .slice(0, input.limit ?? 500)
      .map(x => ({
        id: x.id,
        at: x.at,
        agent: x.agent.id,
        action: x.chosen?.action ?? 'none',
        ...(x.chosen?.target !== undefined ? { target: x.chosen.target } : {}),
        ...(x.inputs.subject !== undefined ? { subject: x.inputs.subject } : {}),
        status: x.status,
        reasons: x.reasons,
        overridden: x.overrides.length,
      }));
    return ok({ data: { proposals: rows } });
  });

  bus.handle('agents.decide_proposal', async (input: { id: string; decision: 'apply' | 'reject'; note?: string }, ctx) => {
    const account = accountOf(ctx.principal.id);
    const got = await d.records.get(account, input.id);
    if (!got.ok) return got;
    const from = effectiveOf(got.value).status;
    if (from !== 'observed' && from !== 'deferred')
      return err(new NoemaError('input.constraint', `the decision is already ${from}`, { params: { rule: 'already_decided' } }));
    const to = input.decision === 'apply' ? 'applied' : 'rejected';
    const at = new Date(d.clock.now()).toISOString();
    const r = await d.records.override(account, input.id, {
      by: ctx.principal.id,
      at,
      from,
      to,
      ...(input.note ? { note: input.note } : {}),
    });
    if (!r.ok) return r;
    return ok({ data: { record: r.value }, events: [`${r.value.id}#${String(r.value.overrides.length)}`] });
  });

  bus.handle('agents.override', async (input: { id: string; to: string; note?: string }, ctx) => {
    const account = accountOf(ctx.principal.id);
    const got = await d.records.get(account, input.id);
    if (!got.ok) return got.error.code === 'records.not_found' ? err(notFound(input.id)) : got;
    const from = got.value.overrides.at(-1)?.to ?? got.value.chosen?.action ?? 'none';
    const at = new Date(d.clock.now()).toISOString();
    const r = await d.records.override(account, input.id, {
      by: ctx.principal.id,
      at,
      from,
      to: input.to,
      ...(input.note ? { note: input.note } : {}),
    });
    if (!r.ok) return r;
    return ok({ data: { record: r.value }, events: [`${r.value.id}#${String(r.value.overrides.length)}`] });
  });

  bus.handle('agents.plan_session', (input: { subject?: string; minutes?: number }, ctx) => {
    const account = accountOf(ctx.principal.id);
    return serial(account, async () => {
      const bb = await board(account, input.subject, input.minutes);
      if (!bb.ok) return bb;
      const before = await today(account, bb.value.day);
      if (!before.ok) return before;
      const decisions = govern(bb.value, proposalsOf(bb.value), dayOf(before.value, bb.value.day));
      // what the session has no room for (its lanes, the day's probes) is put off, not applied unseen
      const fits = new Set(
        blueprint(
          bb.value,
          decisions.flatMap((x, i) => (x.draft.status === 'applied' ? [{ proposal: x.proposal, record: String(i) }] : [])),
        ).phases.flatMap(p => p.steps.flatMap(s => (s.record !== undefined ? [s.record] : []))),
      );
      const ids: string[] = [];
      const chosen: Chosen[] = [];
      const counts = { applied: 0, observed: 0, deferred: 0, rejected: 0 };
      for (const [i, x] of decisions.entries()) {
        const left = x.draft.status === 'applied' && sessionStep(x.proposal.action) && !fits.has(String(i));
        const draft = left
          ? { ...x.draft, status: 'deferred' as const, checks: [...x.draft.checks, { rule: 'session', passed: false }] }
          : x.draft;
        const r = await d.records.record(draft);
        if (!r.ok) return r;
        ids.push(r.value.id);
        counts[r.value.status]++;
        if (r.value.status === 'applied') chosen.push({ proposal: x.proposal, record: r.value.id });
      }
      const plan = `plan_${bb.value.day}_${d.newId()}`;
      return ok({ data: { blueprint: blueprint(bb.value, chosen), records: ids, counts }, events: [plan] });
    });
  });

  // today's blueprint from the decisions already recorded (what ends as applied, a person's word included)
  const todays = async (
    account: string,
    subject?: string,
    minutes?: number,
  ): AsyncResult<{ bb: Blackboard; blueprint: ReturnType<typeof blueprint>; planned: string }> => {
    const bb = await board(account, subject, minutes);
    if (!bb.ok) return bb;
    const recs = await today(account, bb.value.day);
    if (!recs.ok) return recs;
    const mine = recs.value.filter(r => subject === undefined || r.inputs.subject === undefined || r.inputs.subject === subject);
    const chosen: Chosen[] = [];
    for (const r of [...mine].reverse()) {
      const e = effectiveOf(r);
      if (e.status !== 'applied' || e.action === null) continue;
      const p = proposalOf(r);
      // a person's replacement (action and target) is the step shown
      if (p)
        chosen.push({
          proposal: { ...p, action: e.action, ...(e.target !== null ? { target: e.target } : {}) },
          record: r.id,
        });
    }
    const planned = mine.reduce((m, r) => (r.at > m ? r.at : m), '');
    return ok({ bb: bb.value, blueprint: blueprint(bb.value, chosen), planned });
  };

  bus.handle('agents.get_session_blueprint', async (input: { subject?: string; minutes?: number }, ctx) => {
    const t = await todays(accountOf(ctx.principal.id), input.subject, input.minutes);
    return t.ok ? ok({ data: { blueprint: t.value.blueprint, planned: t.value.planned } }) : t;
  });

  const why = (code: string, params?: Readonly<Record<string, string | number | boolean>>) => ({
    code,
    key: 'ui.why.' + code,
    ...(params !== undefined ? { params } : {}),
  });
  bus.handle('agents.get_next_activity', async (input: { subject?: string; minutes?: number }, ctx) => {
    const t = await todays(accountOf(ctx.principal.id), input.subject, input.minutes);
    if (!t.ok) return t;
    const n = nextActivity(t.value.bb, t.value.blueprint, proposalsOf(t.value.bb), t.value.planned ? Date.parse(t.value.planned) : 0);
    return ok({
      data: {
        step: n.step,
        ...(n.phase !== null ? { phase: n.phase } : {}),
        why: why(n.why, n.step?.params),
        alternatives: n.alternatives.map(({ params, ...a }) => ({ ...a, why: why(a.why, params) })),
        done: n.done,
        total: n.total,
        context: {
          stage: n.context.stage,
          state: n.context.state,
          placement: n.context.placement,
          ...(n.context.absentDays !== null ? { absentDays: n.context.absentDays } : {}),
        },
      },
    });
  });

  bus.handle('agents.choose_alternative', async (input: { decision: string; chose: string; target?: string }, ctx) => {
    const account = accountOf(ctx.principal.id);
    if (!d.log.record)
      return err(new NoemaError('dependency.unavailable', 'no learning log to write to', { params: { dependency: 'log' } }));
    const got = await d.records.get(account, input.decision);
    if (!got.ok) return got;
    const from = effectiveOf(got.value).action ?? 'none';
    const r = await d.records.override(account, input.decision, {
      by: ctx.principal.id,
      at: new Date(d.clock.now()).toISOString(),
      from,
      to: input.chose,
      ...(input.target !== undefined ? { target: input.target } : {}),
      note: 'alternative',
    });
    if (!r.ok) return r;
    const e = d.log.record({ type: 'alternative.chosen', data: { decision: input.decision, chose: input.chose } });
    if (!e.ok) return e;
    return ok({ data: { record: r.value, event: e.value.id }, events: [e.value.id] });
  });

  bus.handle('agents.explain_decision', async (input: { id: string }, ctx) => {
    const got = await d.records.get(accountOf(ctx.principal.id), input.id);
    if (!got.ok) return got;
    const r = got.value;
    const e = effectiveOf(r);
    return ok({
      data: {
        agent: r.agent.id,
        ...(e.action !== null ? { action: e.action } : {}),
        status: e.status,
        // the explanation reads the decision as it ends (a person's word included)
        lines: explain({ ...r, status: e.status }),
      },
    });
  });

  bus.handle('agents.set_rollout_mode', async (input: { agent: string; mode: Rollout }) => {
    if (!d.settings)
      return err(new NoemaError('dependency.unavailable', 'no settings on this device', { params: { dependency: 'settings' } }));
    const r = await d.settings.set(`agents.${input.agent}.rollout`, input.mode);
    return r.ok ? ok({ data: { event: r.value.event, agent: input.agent, mode: input.mode }, events: [r.value.event] }) : r;
  });

  const measured = async (
    account: string,
  ): AsyncResult<{ records: readonly DecisionRecord[]; value: (r: DecisionRecord) => number | null }> => {
    const bb = await board(account);
    if (!bb.ok) return bb;
    // every record: an outcome may come due long after newer records were written
    const r = await d.records.list(account);
    if (!r.ok) return r;
    const cache = new Map<string, number | null>();
    const value = (x: DecisionRecord): number | null => {
      if (!cache.has(x.id)) cache.set(x.id, measureOf(x, bb.value.layers, bb.value.hypotheses, bb.value.day));
      return cache.get(x.id) ?? null;
    };
    return ok({ records: r.value, value });
  };

  bus.handle('agents.get_outcomes', async (input: { agent?: string }, ctx) => {
    const m = await measured(accountOf(ctx.principal.id));
    if (!m.ok) return m;
    const recs = m.value.records.filter(r => input.agent === undefined || r.agent.id === input.agent);
    const outcomes = agentOutcomes(recs, m.value.value).map(o => ({
      agent: o.agent,
      applied: { n: o.applied.n, ...(o.applied.mean !== null ? { mean: o.applied.mean } : {}) },
      observed: { n: o.observed.n, ...(o.observed.mean !== null ? { mean: o.observed.mean } : {}) },
      ...(o.lift !== null ? { lift: o.lift } : {}),
    }));
    return ok({ data: { outcomes, measured: recs.filter(r => m.value.value(r) !== null).length } });
  });

  bus.handle('agents.compare_interventions', async (input: { action?: string }, ctx) => {
    const m = await measured(accountOf(ctx.principal.id));
    if (!m.ok) return m;
    const recs = m.value.records.filter(r => input.action === undefined || r.chosen?.action === input.action);
    const rows = compareInterventions(recs, m.value.value, r => r.chosen?.detail ?? '').map(x => ({
      action: x.action,
      detail: x.detail,
      n: x.n,
      ...(x.mean !== null ? { mean: x.mean } : {}),
      ...(x.low !== null ? { low: x.low } : {}),
      ...(x.high !== null ? { high: x.high } : {}),
    }));
    return ok({ data: { interventions: rows } });
  });
}
