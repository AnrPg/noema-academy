/**
 * Teacher development on the operation bus (plans TD0-BASE, docs/adr/062, and LX-TDX, docs/adr/063), in the caller's
 * unit of work: rehearsals, simulations run by the engines (plugins of kind `simulation`, handed in by the composition
 * root), replay, diagnoses of virtual learners, the diagnostic profile, private training suggestions and the tenant's
 * switch.
 *
 *  · A run is its scenario, seed and actions; the engine folds the actions every time (nothing of its state is stored),
 *    so a replay gives the same views and the same result.
 *  · Everything is the teacher's own: no operation names another person; the store answers only the caller's rows (row
 *    level security). Suggestions are worked out when asked and never stored; no event or audit entry carries what a
 *    run, a diagnosis or a suggestion says (events carry ids only; a teacher's practice is not audited, a refusal is).
 *  · The tenant's switch (setting tdev.enabled) off refuses every operation but the switch itself; the data stays.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { isFailureSubtype } from '../../../contracts/errors/index.ts';
import {
  MAX_ACTIONS,
  MAX_REHEARSAL_TERMS,
  MAX_REHEARSAL_TITLE,
  seedOf,
  tdevEnabled,
  textIn,
  type DiagnosisAnswer,
  type Rehearsal,
  type Scenario,
  type Simulation,
  type SimulationEngine,
  type SimulationResult,
  type TdevLocale,
} from '../../../contracts/tdev.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { classInsight, voidedKey } from '../../analytics/domain/insight.ts';
import { mayTrain, maySwitch, type TrainingRefusal } from '../domain/access.ts';
import { chooseScenarios, libraryOf, scenarioOf, SCENARIOS } from '../domain/scenarios.ts';
import { diagnosticProfileOf, progressOf } from '../domain/profile.ts';
import { trainingSuggestions, type ClassPattern } from '../domain/suggestions.ts';
import { MAX_INSIGHT_EVENTS } from '../../../contracts/insight.ts';

export interface TrainingDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the simulation engines by id (src/engines/teaching) */
  readonly engines: ReadonlyMap<string, SimulationEngine>;
}

/** the most runs one read folds (progress, profile) */
const RUNS_READ = 2000;
/**
 * the classes' answers training suggestions look at: the last eight weeks (a teacher's recent classes, not all time;
 * review S2-09: each open of the screen read every class's whole history)
 */
export const SUGGESTION_WINDOW_MS = 8 * 7 * 24 * 3_600_000;
const REHEARSALS_SHOWN = 10;
/** the runs not yet over that a read lists, the latest first */
const UNFINISHED_SHOWN = 5;

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const localeOf = (l: string | undefined): TdevLocale => (l as TdevLocale | undefined) ?? 'en';
const publicResult = (r: SimulationResult): { criteria: Readonly<Record<string, number>>; total: number } => ({
  criteria: r.criteria,
  total: r.total,
});
const sameResult = (a: SimulationResult | null, b: SimulationResult | null): boolean =>
  JSON.stringify(a ? publicResult(a) : null) === JSON.stringify(b ? publicResult(b) : null);

export function handleTrainingOperations(bus: OperationBus, d: TrainingDeps): void {
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const notFound = (entity: string, id: string): NoemaError =>
    new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  const refusal = (action: string, no: TrainingRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

  /** whether the person may train here (`write`: start or change a run), audited when refused */
  const gate = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string, write: boolean) => {
    const [tenant, m, sw] = await Promise.all([
      tx.tenancy.getTenant(tenantId),
      tx.tenancy.myMembership(tenantId),
      tx.tdev.switchOf(tenantId),
    ]);
    // the effective setting: the tenant's switch, else the platform's level (S1-12)
    const no = mayTrain(ctx.principal.id, tenant, m, tdevEnabled(sw).enabled, write);
    // a write while the person's data in the tenant is being erased would outlive the erasure (phase-3 review S1-05)
    if (!no && write && !(await tx.classroom.writable(tenantId))) {
      await tx.audit.append(
        { tenantId, action, target: null, outcome: 'denied', reasons: ['erasing'], correlationId: ctx.correlationId ?? null },
        now,
      );
      return rule('erasing', 'your data in this tenant is being erased');
    }
    if (!no) return null;
    if (no !== 'not_member')
      await tx.audit.append(
        { tenantId, action, target: null, outcome: 'denied', reasons: [no], correlationId: ctx.correlationId ?? null },
        now,
      );
    return refusal(action, no);
  };

  const event = (
    ctx: CallContext,
    now: number,
    name: string,
    subject: string,
    tenantId: string,
    data: Record<string, unknown>,
  ): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/tdev',
    type: name === 'SettingChanged' ? 'noema.platform.SettingChanged.v1' : `noema.tdev.${name}.v1`,
    subject,
    time: iso(now),
    datacontenttype: 'application/json',
    tenantid: tenantId,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });

  const engineOf = (s: Scenario): SimulationEngine | null => d.engines.get(s.engine) ?? null;

  /** a run as the teacher sees it, in their language */
  const simView = (sim: Simulation, locale: TdevLocale): Record<string, unknown> => {
    const s = scenarioOf(sim.scenarioId);
    const e = s ? engineOf(s) : null;
    const lib = s ? libraryOf(s) : null;
    const view = s && e ? e.view(s, lib, sim.seed, sim.actions, locale) : { engine: sim.engine, finished: false, step: sim.actions.length };
    return {
      id: sim.id,
      tenantId: sim.tenantId,
      ...(sim.rehearsalId !== null ? { rehearsalId: sim.rehearsalId } : {}),
      scenarioId: sim.scenarioId,
      scenarioVersion: sim.scenarioVersion,
      engine: sim.engine,
      seed: sim.seed,
      actions: sim.actions,
      status: sim.status,
      ...(sim.result ? { result: publicResult(sim.result) } : {}),
      startedAt: iso(sim.startedAt),
      ...(sim.completedAt !== null ? { completedAt: iso(sim.completedAt) } : {}),
      revision: sim.revision,
      view: sim.status === 'completed' ? { ...view, finished: true } : view,
      ...(sim.status === 'completed' && s && e
        ? { debrief: e.debrief(s, lib, sim.seed, sim.actions, sim.result?.answer ?? null, locale) }
        : {}),
    };
  };

  const rehearsalView = (r: Rehearsal, sims: readonly Simulation[], locale: TdevLocale): Record<string, unknown> => {
    const scenarios = r.scenarios.map(id => {
      const s = scenarioOf(id);
      const mine = sims.filter(x => x.rehearsalId === r.id && x.scenarioId === id);
      const done = mine.filter(x => x.status === 'completed');
      const shown = done[done.length - 1] ?? mine[mine.length - 1];
      return {
        scenarioId: id,
        title: s ? textIn(s.title, locale) : id,
        engine: s?.engine ?? 'dialogue@1',
        minutes: s?.minutes ?? 0,
        ...(shown ? { simulationId: shown.id } : {}),
        status: done.length ? 'completed' : mine.length ? 'running' : 'open',
        ...(shown?.result ? { total: shown.result.total } : {}),
      };
    });
    return {
      id: r.id,
      tenantId: r.tenantId,
      title: r.title,
      ...(r.planId !== null ? { planId: r.planId } : {}),
      terms: r.terms,
      scenarios,
      seed: r.seed,
      createdAt: iso(r.createdAt),
      completed: scenarios.every(x => x.status === 'completed'),
    };
  };

  const ownRun = async (tx: TenancyTx, tenantId: string, id: string) => {
    const sim = await tx.tdev.simulation(id);
    return sim && sim.tenantId === tenantId ? sim : null;
  };

  /** the rehearsal's completion, told once: when this run completes its last open scenario */
  const rehearsalDone = async (tx: TenancyTx, ctx: CallContext, now: number, sim: Simulation): Promise<CloudEvent[]> => {
    if (sim.rehearsalId === null) return [];
    const r = await tx.tdev.rehearsal(sim.rehearsalId);
    if (!r) return [];
    const runs = await tx.tdev.simulations(sim.tenantId, { rehearsalId: r.id, limit: RUNS_READ });
    const done = (excluding: string | null) =>
      r.scenarios.every(sc => runs.some(x => x.scenarioId === sc && x.status === 'completed' && x.id !== excluding));
    if (!done(null) || done(sim.id)) return [];
    return [event(ctx, now, 'RehearsalCompleted', r.id, r.tenantId, { tenantId: r.tenantId, rehearsalId: r.id })];
  };

  /** finish a run with its result, in one save, and tell it */
  const finish = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    sim: Simulation,
    result: SimulationResult,
    name: 'SimulationCompleted' | 'DiagnosisSubmitted',
    locale: TdevLocale,
  ) => {
    const next: Simulation = { ...sim, status: 'completed', result, completedAt: now, updatedAt: now, revision: sim.revision + 1 };
    if (!(await tx.tdev.saveSimulation(next, sim.revision)))
      return err(new NoemaError('state.stale_revision', 'the run moved on', { params: { entity: 'simulation' } }));
    const events = [
      event(ctx, now, name, sim.id, sim.tenantId, { tenantId: sim.tenantId, simulationId: sim.id, scenarioId: sim.scenarioId }),
      ...(await rehearsalDone(tx, ctx, now, next)),
    ];
    await tx.outbox.append(events);
    return ok({ data: simView(next, locale), events: events.map(e => e.id) });
  };

  bus.handle(
    'tdev.start_rehearsal',
    async (
      input: { tenantId: string; planId?: string; title?: string; terms?: readonly string[]; seed?: number; locale?: string },
      ctx,
    ) => {
      const now = d.now();
      if (input.planId === undefined && !input.title?.trim()) return err(rule('title', 'a rehearsal has a title'));
      return d.transact(ctx.principal.id, async tx => {
        const no = await gate(tx, ctx, now, 'tdev.start_rehearsal', input.tenantId, true);
        if (no) return err(no);
        // a lesson plan is read as its reader may read it (the store answers only a plan the person may read)
        const plan = input.planId !== undefined ? await tx.plans.plan(input.planId) : null;
        if (input.planId !== undefined && plan?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
        const title = (input.title?.trim() || plan?.title.trim() || '').slice(0, MAX_REHEARSAL_TITLE);
        if (!title) return err(rule('title', 'a rehearsal has a title'));
        const planTerms = plan ? Object.values(plan.pedagogy.terms).flat() : [];
        const terms = [...new Set(input.terms ?? planTerms)].slice(0, MAX_REHEARSAL_TERMS);
        const id = safeId('rh_', d.newId());
        const r: Rehearsal = {
          id,
          tenantId: input.tenantId,
          personId: ctx.principal.id,
          title,
          planId: plan?.id ?? null,
          terms,
          scenarios: chooseScenarios(terms),
          seed: input.seed ?? seedOf(id),
          createdAt: now,
        };
        await tx.tdev.addRehearsal(r);
        const e = event(ctx, now, 'RehearsalStarted', r.id, r.tenantId, {
          tenantId: r.tenantId,
          rehearsalId: r.id,
          ...(r.planId !== null ? { planId: r.planId } : {}),
          scenarios: r.scenarios,
        });
        await tx.outbox.append([e]);
        return ok({ data: rehearsalView(r, [], localeOf(input.locale)), events: [e.id] });
      });
    },
  );

  bus.handle('tdev.get_rehearsal', async (input: { tenantId: string; rehearsalId?: string; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    return d.transact(ctx.principal.id, async tx => {
      const no = await gate(tx, ctx, now, 'tdev.get_rehearsal', input.tenantId, false);
      if (no) return err(no);
      const [sims, all] = await Promise.all([
        tx.tdev.simulations(input.tenantId, { limit: RUNS_READ }),
        tx.tdev.rehearsals(input.tenantId, RUNS_READ),
      ]);
      const progress = progressOf(sims, SCENARIOS);
      const unfinished = sims
        .filter(x => x.status === 'running')
        .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1))
        .slice(0, UNFINISHED_SHOWN)
        .map(x => {
          const s = scenarioOf(x.scenarioId);
          return {
            simulationId: x.id,
            scenarioId: x.scenarioId,
            title: s ? textIn(s.title, locale) : x.scenarioId,
            engine: x.engine,
            step: x.actions.length,
            ...(x.rehearsalId !== null ? { rehearsalId: x.rehearsalId } : {}),
            updatedAt: iso(x.updatedAt),
          };
        });
      const scenarios = SCENARIOS.map(s => ({
        id: s.id,
        version: s.version,
        engine: s.engine,
        title: textIn(s.title, locale),
        summary: textIn(s.summary, locale),
        terms: s.terms,
        minutes: s.minutes,
      }));
      const progressOut = {
        ...progress,
        rehearsals: all.length,
        scenarios: progress.scenarios.map(p => ({
          scenarioId: p.scenarioId,
          runs: p.runs,
          completed: p.completed,
          ...(p.best !== null ? { best: p.best } : {}),
          ...(p.last !== null ? { last: p.last } : {}),
          ...(p.lastAt !== null ? { lastAt: iso(p.lastAt) } : {}),
        })),
      };
      if (input.rehearsalId !== undefined) {
        const r = await tx.tdev.rehearsal(input.rehearsalId);
        if (!r || r.tenantId !== input.tenantId) return err(notFound('rehearsal', input.rehearsalId));
        return ok({ data: { rehearsal: rehearsalView(r, sims, locale), progress: progressOut, unfinished, scenarios } });
      }
      const list = all.slice(0, REHEARSALS_SHOWN);
      return ok({ data: { rehearsals: list.map(r => rehearsalView(r, sims, locale)), progress: progressOut, unfinished, scenarios } });
    });
  });

  bus.handle(
    'tdev.start_simulation',
    async (input: { tenantId: string; scenarioId: string; seed?: number; rehearsalId?: string; locale?: string }, ctx) => {
      const now = d.now();
      const s = scenarioOf(input.scenarioId);
      if (!s) return err(notFound('scenario', input.scenarioId));
      if (!engineOf(s)) return err(rule('engine', `no engine ${s.engine}`));
      return d.transact(ctx.principal.id, async tx => {
        const no = await gate(tx, ctx, now, 'tdev.start_simulation', input.tenantId, true);
        if (no) return err(no);
        let rehearsal: Rehearsal | null = null;
        if (input.rehearsalId !== undefined) {
          rehearsal = await tx.tdev.rehearsal(input.rehearsalId);
          if (!rehearsal || rehearsal.tenantId !== input.tenantId) return err(notFound('rehearsal', input.rehearsalId));
          if (!rehearsal.scenarios.includes(s.id)) return err(rule('rehearsal_scenario', 'this rehearsal does not hold that scenario'));
        }
        const again =
          rehearsal !== null &&
          s.engine === 'diagnosis@1' &&
          (await tx.tdev.simulations(input.tenantId, { rehearsalId: rehearsal.id, limit: RUNS_READ })).some(x => x.scenarioId === s.id);
        const id = safeId('sim_', d.newId());
        const sim: Simulation = {
          id,
          tenantId: input.tenantId,
          personId: ctx.principal.id,
          rehearsalId: rehearsal?.id ?? null,
          scenarioId: s.id,
          scenarioVersion: s.version,
          engine: s.engine,
          // the seed asked for; in a rehearsal, the rehearsal's own for this scenario — except a diagnosis started again
          // there, whose hidden model the first one's debrief may have shown: a fresh one; otherwise one drawn from the id
          seed: input.seed ?? (rehearsal && !again ? seedOf(`${String(rehearsal.seed)}:${s.id}`) : seedOf(id)),
          actions: [],
          status: 'running',
          result: null,
          startedAt: now,
          updatedAt: now,
          completedAt: null,
          revision: 1,
        };
        await tx.tdev.addSimulation(sim);
        const e = event(ctx, now, 'SimulationStarted', sim.id, sim.tenantId, {
          tenantId: sim.tenantId,
          simulationId: sim.id,
          scenarioId: sim.scenarioId,
          scenarioVersion: sim.scenarioVersion,
          ...(sim.rehearsalId !== null ? { rehearsalId: sim.rehearsalId } : {}),
        });
        await tx.outbox.append([e]);
        return ok({ data: simView(sim, localeOf(input.locale)), events: [e.id] });
      });
    },
  );

  bus.handle(
    'tdev.act',
    async (input: { tenantId: string; simulationId: string; choice: string; expectedRevision?: number; locale?: string }, ctx) => {
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const no = await gate(tx, ctx, now, 'tdev.act', input.tenantId, true);
        if (no) return err(no);
        const sim = await ownRun(tx, input.tenantId, input.simulationId);
        if (!sim) return err(notFound('simulation', input.simulationId));
        if (input.expectedRevision !== undefined && input.expectedRevision !== sim.revision)
          return err(new NoemaError('state.stale_revision', 'the run moved on', { params: { entity: 'simulation' } }));
        if (sim.status === 'completed') return err(rule('finished', 'this run is over'));
        if (sim.actions.length >= MAX_ACTIONS) return err(rule('max_actions', 'a run takes at most 40 actions'));
        const s = scenarioOf(sim.scenarioId);
        const e = s ? engineOf(s) : null;
        if (!s || !e) return err(notFound('scenario', sim.scenarioId));
        if (s.version !== sim.scenarioVersion) return err(rule('scenario_changed', 'the scenario changed since this run began'));
        const actions = [...sim.actions, input.choice];
        const refused = e.check(s, libraryOf(s), sim.seed, actions);
        if (refused) return err(rule(refused.rule, `the action is refused (${refused.rule})`));
        const next: Simulation = { ...sim, actions, updatedAt: now, revision: sim.revision + 1 };
        if (!(await tx.tdev.saveSimulation(next, sim.revision)))
          return err(new NoemaError('state.stale_revision', 'the run moved on', { params: { entity: 'simulation' } }));
        const ev = event(ctx, now, 'SimulationActionTaken', sim.id, sim.tenantId, {
          tenantId: sim.tenantId,
          simulationId: sim.id,
          step: actions.length,
        });
        await tx.outbox.append([ev]);
        return ok({ data: simView(next, localeOf(input.locale)), events: [ev.id] });
      });
    },
  );

  bus.handle('tdev.get_simulation_view', async (input: { tenantId: string; simulationId: string; locale?: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const no = await gate(tx, ctx, now, 'tdev.get_simulation_view', input.tenantId, false);
      if (no) return err(no);
      const sim = await ownRun(tx, input.tenantId, input.simulationId);
      if (!sim) return err(notFound('simulation', input.simulationId));
      return ok({ data: simView(sim, localeOf(input.locale)) });
    });
  });

  bus.handle('tdev.complete_episode', async (input: { tenantId: string; simulationId: string; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    return d.transact(ctx.principal.id, async tx => {
      const no = await gate(tx, ctx, now, 'tdev.complete_episode', input.tenantId, true);
      if (no) return err(no);
      const sim = await ownRun(tx, input.tenantId, input.simulationId);
      if (!sim) return err(notFound('simulation', input.simulationId));
      // ending a run twice is the first ending again
      if (sim.status === 'completed') return ok({ data: simView(sim, locale), noop: true });
      if (sim.engine === 'diagnosis@1') return err(rule('use_submit_diagnosis', 'a diagnosis ends with tdev.submit_diagnosis'));
      const s = scenarioOf(sim.scenarioId);
      const e = s ? engineOf(s) : null;
      if (!s || !e) return err(notFound('scenario', sim.scenarioId));
      if (s.version !== sim.scenarioVersion) return err(rule('scenario_changed', 'the scenario changed since this run began'));
      const result = e.result(s, libraryOf(s), sim.seed, sim.actions, null);
      if (result === null) return err(rule('not_finished', 'the run has beats left to play'));
      if ('rule' in result) return err(rule(result.rule, `the run cannot end (${result.rule})`));
      return finish(tx, ctx, now, sim, result, 'SimulationCompleted', locale);
    });
  });

  bus.handle(
    'tdev.submit_diagnosis',
    async (
      input: {
        tenantId: string;
        simulationId: string;
        hypothesis: string;
        predictions: readonly number[];
        failure?: string;
        judgements: readonly boolean[];
        locale?: string;
      },
      ctx,
    ) => {
      const now = d.now();
      const locale = localeOf(input.locale);
      const failure: string | undefined = input.failure;
      if (failure !== undefined && !isFailureSubtype(input.failure))
        return err(rule('failure', `${failure} is not a failure subtype of the error ontology`));
      return d.transact(ctx.principal.id, async tx => {
        const no = await gate(tx, ctx, now, 'tdev.submit_diagnosis', input.tenantId, true);
        if (no) return err(no);
        const sim = await ownRun(tx, input.tenantId, input.simulationId);
        if (!sim) return err(notFound('simulation', input.simulationId));
        if (sim.engine !== 'diagnosis@1') return err(rule('not_a_diagnosis', 'only a diagnosis is submitted'));
        if (sim.status === 'completed') return err(rule('finished', 'this diagnosis was submitted'));
        const s = scenarioOf(sim.scenarioId);
        const e = s ? engineOf(s) : null;
        if (!s || !e) return err(notFound('scenario', sim.scenarioId));
        if (s.version !== sim.scenarioVersion) return err(rule('scenario_changed', 'the scenario changed since this run began'));
        if (!sim.actions.length) return err(rule('no_probe', 'ask at least one probe before you diagnose'));
        const answer: DiagnosisAnswer = {
          hypothesis: input.hypothesis,
          predictions: [...input.predictions],
          ...(input.failure !== undefined ? { failure: input.failure } : {}),
          judgements: [...input.judgements],
        };
        const result = e.result(s, libraryOf(s), sim.seed, sim.actions, answer);
        if (result === null) return err(rule('answer', 'the diagnosis is incomplete'));
        if ('rule' in result) return err(rule(result.rule, `the diagnosis is refused (${result.rule})`));
        return finish(tx, ctx, now, sim, result, 'DiagnosisSubmitted', locale);
      });
    },
  );

  bus.handle('tdev.replay', async (input: { tenantId: string; simulationId: string; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    return d.transact(ctx.principal.id, async tx => {
      const no = await gate(tx, ctx, now, 'tdev.replay', input.tenantId, false);
      if (no) return err(no);
      const sim = await ownRun(tx, input.tenantId, input.simulationId);
      if (!sim) return err(notFound('simulation', input.simulationId));
      const s = scenarioOf(sim.scenarioId);
      const e = s ? engineOf(s) : null;
      if (!s || !e) return err(notFound('scenario', sim.scenarioId));
      const lib = libraryOf(s);
      const steps = Array.from({ length: sim.actions.length + 1 }, (_, k) => e.view(s, lib, sim.seed, sim.actions.slice(0, k), locale));
      const again = sim.status === 'completed' ? e.result(s, lib, sim.seed, sim.actions, sim.result?.answer ?? null) : null;
      const result = again && !('rule' in again) ? again : null;
      const same =
        s.version === sim.scenarioVersion &&
        e.check(s, lib, sim.seed, sim.actions) === null &&
        (sim.status === 'completed' ? sameResult(result, sim.result) : true);
      const ev = event(ctx, now, 'SimulationReplayed', sim.id, sim.tenantId, { tenantId: sim.tenantId, simulationId: sim.id, same });
      await tx.outbox.append([ev]);
      return ok({
        data: { simulationId: sim.id, seed: sim.seed, steps, ...(result ? { result: publicResult(result) } : {}), same },
        events: [ev.id],
      });
    });
  });

  bus.handle('tdev.get_diagnostic_profile', async (input: { tenantId: string }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const no = await gate(tx, ctx, now, 'tdev.get_diagnostic_profile', input.tenantId, false);
      if (no) return err(no);
      const sims = await tx.tdev.simulations(input.tenantId, { limit: RUNS_READ });
      const p = diagnosticProfileOf(sims);
      // the same run as `latest`: the last counted diagnosis by completion (review S2-19)
      const last = p.last;
      return ok({
        data: {
          diagnoses: p.diagnoses,
          criteria: p.criteria.map(c => ({
            criterion: c.criterion,
            ...(c.mean !== null ? { mean: c.mean } : {}),
            ...(c.recent !== null ? { recent: c.recent } : {}),
            ...(c.latest !== null ? { latest: c.latest } : {}),
          })),
          ...(p.weakest ? { weakest: p.weakest } : {}),
          ...(last?.result ? { last: publicResult(last.result) } : {}),
        },
      });
    });
  });

  bus.handle('tdev.get_training_suggestions', async (input: { tenantId: string; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    return d.transact(ctx.principal.id, async tx => {
      const no = await gate(tx, ctx, now, 'tdev.get_training_suggestions', input.tenantId, false);
      if (no) return err(no);
      // the classes the person teaches, each pictured as they may read it (docs/adr/047: cells under 5 learners held back)
      const standings = await tx.classroom.standings(input.tenantId);
      const taught = [...standings]
        .filter(([, st]) => st.teacher)
        .map(([id]) => id)
        .sort();
      const patterns: ClassPattern[] = [];
      for (const classId of taught) {
        const [members, events, voided] = await Promise.all([
          tx.classroom.members(classId),
          tx.insight.answers(input.tenantId, classId, { subject: null, from: now - SUGGESTION_WINDOW_MS, limit: MAX_INSIGHT_EVENTS }),
          tx.quality.voided(input.tenantId, classId, null),
        ]);
        const learners = [...new Set(members.filter(e => e.role === 'learner').map(e => e.personId))].sort();
        const pic = classInsight(events, learners, { voided: new Set(voided.map(v => voidedKey(v.subject, v.item))) });
        patterns.push({
          stuck: pic.stuck.length,
          commonWrong: pic.stuck.filter(x => x.commonWrong !== undefined).length,
          reteach: pic.reteach.length,
          needHelp: pic.needHelp.length,
        });
      }
      const sims = await tx.tdev.simulations(input.tenantId, { limit: RUNS_READ });
      const out = trainingSuggestions(patterns, progressOf(sims, SCENARIOS), diagnosticProfileOf(sims), SCENARIOS);
      return ok({
        data: {
          suggestions: out.map(x => ({
            code: x.code,
            scenarios: x.scenarios.map(id => {
              const s = scenarioOf(id);
              return { id, title: s ? textIn(s.title, locale) : id };
            }),
            terms: x.terms,
            classes: x.classes,
            cells: x.cells,
          })),
          classes: taught.length,
        },
      });
    });
  });

  bus.handle('tdev.set_enabled', async (input: { tenantId: string; enabled: boolean }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      const no = maySwitch(ctx.principal.id, tenant, m);
      if (no) {
        if (no !== 'not_member')
          await tx.audit.append(
            {
              tenantId: input.tenantId,
              action: 'tdev.set_enabled',
              target: input.tenantId,
              outcome: 'denied',
              reasons: [no],
              correlationId: ctx.correlationId ?? null,
            },
            now,
          );
        return err(refusal('tdev.set_enabled', no));
      }
      // the switch names who set it: not while that person's data in the tenant is being erased (S1-05)
      if (!(await tx.classroom.writable(input.tenantId))) {
        await tx.audit.append(
          {
            tenantId: input.tenantId,
            action: 'tdev.set_enabled',
            target: input.tenantId,
            outcome: 'denied',
            reasons: ['erasing'],
            correlationId: ctx.correlationId ?? null,
          },
          now,
        );
        return err(rule('erasing', 'your data in this tenant is being erased'));
      }
      await tx.tdev.setSwitch({ tenantId: input.tenantId, enabled: input.enabled, setBy: ctx.principal.id, setAt: now });
      await audited(tx, ctx, now, input.tenantId, 'tdev.set_enabled', input.tenantId, [input.enabled ? 'on' : 'off']);
      const e = event(ctx, now, 'SettingChanged', input.tenantId, input.tenantId, {
        tenantId: input.tenantId,
        key: 'tdev.enabled',
        level: 'tenant',
        value: input.enabled,
      });
      await tx.outbox.append([e]);
      return ok({ data: { tenantId: input.tenantId, enabled: input.enabled, setAt: iso(now) }, events: [e.id] });
    });
  });
}
