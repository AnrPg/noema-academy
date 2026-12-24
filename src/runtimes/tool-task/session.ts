/* tool-task@1's session, without the DOM (docs/TOOL_TASKS.md §6): the task read from its item, where the learner works, the
   current step, the hints shown, what prepare made, and a check through the gateway (RuntimeHost.tools), which observes the tool
   and grades the item's assertions with the shared engine (src/contracts/tool-task.ts). The screens (a later PR, after the
   owner's picks) draw this state; nothing here asks an AI or runs code of the learner or the author. */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { TOOL_CATALOG, type Assertion, type ToolCheckReport, type ToolCost, type ToolEnvironment } from '../../contracts/tool-task.ts';
import { readQueries, type ToolQuery } from '../../contracts/tool-sql.ts';
import type { PrepareReceipt, ToolGateway } from '../../ports/tool.ts';

export interface TaskStep {
  readonly id: string;
  /** keys of the activity's string tables */
  readonly text: string;
  readonly hints: readonly string[];
  readonly checks: readonly string[];
  /** the environment the step needs, when it is not the task's default (Noema says so first, with its cost) */
  readonly needs: ToolEnvironment | null;
}

export interface TaskModel {
  readonly id: string;
  readonly tool: string;
  readonly environments: readonly ToolEnvironment[];
  readonly goal: string;
  readonly title: string | null;
  readonly costNote: string | null;
  readonly region: string | null;
  readonly prepare: Readonly<Record<string, unknown>> | null;
  readonly steps: readonly TaskStep[];
  readonly checks: readonly Assertion[];
  readonly pass: number | undefined;
  /** the author's fixed read-only queries (Databricks SQL), as the pack declares them */
  readonly queries: readonly ToolQuery[];
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** readTask(item) → the task, or null when the item is not one (the content checks said why before it was published) */
export function readTask(act: Obj & { readonly id: string }): TaskModel | null {
  const tool = typeof act.tool === 'string' ? act.tool : '';
  const desc = Object.prototype.hasOwnProperty.call(TOOL_CATALOG, tool) ? TOOL_CATALOG[tool] : undefined;
  if (!desc || typeof act.goal !== 'string' || !Array.isArray(act.steps) || !Array.isArray(act.checks)) return null;
  const known = desc.environments.map(e => e.id);
  const envs = strs(act.environments).filter((e): e is ToolEnvironment => (known as readonly string[]).includes(e));
  const steps: TaskStep[] = act.steps.filter(isObj).map(s => ({
    id: typeof s.id === 'string' ? s.id : '',
    text: typeof s.text === 'string' ? s.text : '',
    hints: strs(s.hints),
    checks: strs(s.checks),
    needs: typeof s.needs === 'string' && (known as readonly string[]).includes(s.needs) ? (s.needs as ToolEnvironment) : null,
  }));
  return {
    id: act.id,
    tool,
    environments: envs.length ? envs : [known[0] ?? 'localstack'],
    goal: act.goal,
    title: typeof act.title === 'string' ? act.title : null,
    costNote: typeof act.costNote === 'string' ? act.costNote : null,
    region: typeof act.region === 'string' ? act.region : null,
    prepare: isObj(act.prepare) ? act.prepare : null,
    steps,
    checks: act.checks.filter(isObj) as unknown as Assertion[],
    pass: typeof act.pass === 'number' ? act.pass : undefined,
    queries: readQueries(act.queries),
  };
}

export interface TaskState {
  readonly environment: ToolEnvironment;
  /** the step the learner is on (the first not closed) */
  readonly step: number;
  /** hints shown per step id */
  readonly hints: Readonly<Record<string, number>>;
  /** the steps whose checks all held at the last check */
  readonly closed: readonly string[];
  readonly receipt: PrepareReceipt | null;
  readonly last: ToolCheckReport | null;
}

/** what Noema tells the learner before a step that needs another environment (owner's rule: say it, and what it may cost) */
export interface EnvironmentNotice {
  readonly step: string;
  readonly environment: ToolEnvironment;
  readonly cost: ToolCost;
  /** the key of the text that says what it may cost */
  readonly costNote: string | null;
}

export interface TaskSession {
  state(): TaskState;
  /** the learner picks where to work (one of the task's environments) */
  choose(environment: ToolEnvironment): boolean;
  /** the next hint of the current step (a key), or null when none is left; each hint: score × 0.85 */
  hint(): string | null;
  /** before the current step: the notice to show when it needs another environment than the one chosen, or null */
  notice(): EnvironmentNotice | null;
  /** make the task's starting state (LocalStack only: Noema creates nothing in a learner's own account) */
  prepare(): AsyncResult<PrepareReceipt>;
  /** observe the tool and grade every check: closes the steps whose checks hold and moves to the first open one */
  check(): AsyncResult<ToolCheckReport>;
  /** remove what prepare made */
  reset(): AsyncResult<void>;
  /** the state to keep (the activity protocol's "state") and to start from again */
  save(): Readonly<Record<string, unknown>>;
}

export function createTaskSession(task: TaskModel, tools: ToolGateway, saved?: unknown): TaskSession {
  const s0 = isObj(saved) ? saved : {};
  let environment: ToolEnvironment =
    typeof s0.environment === 'string' && task.environments.includes(s0.environment as ToolEnvironment)
      ? (s0.environment as ToolEnvironment)
      : (task.environments[0] ?? 'localstack');
  const hints: Record<string, number> = {};
  if (isObj(s0.hints)) for (const [k, v] of Object.entries(s0.hints)) if (typeof v === 'number' && v >= 0) hints[k] = Math.floor(v);
  let closed = strs(s0.closed).filter(id => task.steps.some(s => s.id === id));
  let receipt: PrepareReceipt | null =
    isObj(s0.receipt) && Array.isArray(s0.receipt.created) ? (s0.receipt as unknown as PrepareReceipt) : null;
  let last: ToolCheckReport | null = null;
  let busy = false;
  const current = (): number => {
    const i = task.steps.findIndex(s => !closed.includes(s.id));
    return i < 0 ? task.steps.length : i;
  };
  const used = (): number => Object.values(hints).reduce((t, n) => t + n, 0);
  const costOf = (e: ToolEnvironment): ToolCost => TOOL_CATALOG[task.tool]?.environments.find(x => x.id === e)?.cost ?? 'none';
  const once = async <T>(f: () => AsyncResult<T>): AsyncResult<T> => {
    if (busy)
      return err(new NoemaError('input.constraint', 'a call to the tool is already running', { params: { rule: 'one-at-a-time' } }));
    busy = true;
    try {
      return await f();
    } finally {
      busy = false;
    }
  };
  return {
    state: () => ({ environment, step: current(), hints: { ...hints }, closed: [...closed], receipt, last }),
    choose(e) {
      if (!task.environments.includes(e) || busy) return false;
      if (e !== environment) last = null;
      environment = e;
      return true;
    },
    hint() {
      const st = task.steps[current()];
      if (!st) return null;
      const n = hints[st.id] ?? 0;
      const h = st.hints[n];
      if (h === undefined) return null;
      hints[st.id] = n + 1;
      return h;
    },
    notice() {
      const st = task.steps[current()];
      if (!st?.needs || st.needs === environment) return null;
      return { step: st.id, environment: st.needs, cost: costOf(st.needs), costNote: task.costNote };
    },
    prepare: () =>
      once(async () => {
        if (!task.prepare) return ok({ tool: task.tool, created: [] });
        const r = await tools.prepare(task.id, task.tool, environment, task.prepare);
        if (r.ok) receipt = r.value;
        return r;
      }),
    check: () =>
      once(async () => {
        const r = await tools.check({
          activityId: task.id,
          tool: task.tool,
          environment,
          ...(task.region ? { region: task.region } : {}),
          assertions: task.checks,
          ...(task.queries.length ? { queries: task.queries } : {}),
          hintsUsed: used(),
          ...(task.pass !== undefined ? { pass: task.pass } : {}),
        });
        if (!r.ok) return r;
        last = r.value;
        const held = new Set(r.value.results.filter(x => x.ok).map(x => x.id));
        closed = task.steps.filter(st => st.checks.every(c => held.has(c))).map(st => st.id);
        return r;
      }),
    reset: () =>
      once(async () => {
        if (!receipt) return ok(undefined);
        const r = await tools.reset(task.tool, environment, receipt);
        if (!r.ok) return r;
        receipt = null;
        closed = [];
        last = null;
        return ok(undefined);
      }),
    save: () => ({ environment, hints: { ...hints }, closed: [...closed], ...(receipt ? { receipt } : {}) }),
  };
}
