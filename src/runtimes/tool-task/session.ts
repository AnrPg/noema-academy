/* tool-task@1's session, without the DOM (docs/TOOL_TASKS.md §6): the task read from its item, where the learner works, the
   current step, the hints shown, what prepare made, and a check through the gateway (RuntimeHost.tools), which observes the tool
   and grades the item's assertions with the shared engine (src/contracts/tool-task.ts). The screens (a later PR, after the
   owner's picks) draw this state; nothing here asks an AI or runs code of the learner or the author. */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import {
  TOOL_CATALOG,
  readSavedFile,
  type Assertion,
  type SavedFile,
  type ToolCheckReport,
  type ToolCost,
  type ToolEnvironment,
} from '../../contracts/tool-task.ts';
import { readQueries, type ToolQuery } from '../../contracts/tool-sql.ts';
import type { PrepareReceipt, ToolCheckRequest, ToolGateway } from '../../ports/tool.ts';

export interface TaskStep {
  readonly id: string;
  /** keys of the activity's string tables */
  readonly text: string;
  readonly hints: readonly string[];
  readonly checks: readonly string[];
  /** the environment the step needs, when it is not the task's default (Noema says so first, with its cost) */
  readonly needs: ToolEnvironment | null;
  /** a key: what the step's result looks like, for a learner who only watches it (LocalStack and a step that needs a real account) */
  readonly expected: string | null;
  /** terminal@1: the command the step's Paste puts at the prompt (one line, never translated, never run by itself) */
  readonly command: string | null;
}

/** terminal@1: the workspace the task opens (its image, its starting files, where the shell starts) */
export interface TaskWorkspace {
  readonly image: string;
  readonly files: Readonly<Record<string, string>>;
  readonly cwd: string | null;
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
  /** terminal@1's (and desktop@1's) workspace, or null for every other tool */
  readonly workspace: TaskWorkspace | null;
  /** the workspace is a streamed desktop (desktop@1, docs/TOOL_TASKS.md §20) */
  readonly desktop: boolean;
  /** environment companion (docs/adr/084): the task folder's name and what Blender's probe reads there, as the pack says */
  readonly local: TaskLocal | null;
}

/** a task's `local` (docs/adr/084 "The pack's local"): the folder inside the learner's granted folder (default the activity's
    id) and the probe's targets in it */
export interface TaskLocal {
  readonly folder: string | null;
  readonly targets: readonly string[];
  /** its starting files (the built pack's local.blobs: path → sha256 and size), put into the task folder by the Helper before
      the learner starts (phase 6 review 1, C3) */
  readonly blobs: Readonly<Record<string, { readonly sha256: string; readonly bytes: number }>>;
  /** the file the program opens (Open in Blender), or null */
  readonly open: string | null;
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
    expected: typeof s.expected === 'string' ? s.expected : null,
    command: typeof s.command === 'string' && s.command && !/[\r\n]/.test(s.command) ? s.command : null,
  }));
  const w = isObj(act.workspace) ? act.workspace : null;
  const wfiles = w && isObj(w.files) ? w.files : {};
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
    workspace:
      desc.workspace && w
        ? {
            image: typeof w.image === 'string' ? w.image : (desc.images?.[0] ?? (desc.desktop ? 'desktop' : 'workspace')),
            files: Object.fromEntries(Object.entries(wfiles).filter((e): e is [string, string] => typeof e[1] === 'string')),
            cwd: typeof w.cwd === 'string' && w.cwd ? w.cwd : null,
          }
        : null,
    desktop: !!desc.desktop,
    local: readLocal(act.local),
  };
}

function readLocal(v: unknown): TaskLocal | null {
  if (!isObj(v)) return null;
  const probe = isObj(v.probe) ? v.probe : {};
  const blobs: Record<string, { sha256: string; bytes: number }> = {};
  if (isObj(v.blobs))
    for (const [k, b] of Object.entries(v.blobs))
      if (
        isObj(b) &&
        typeof b.sha256 === 'string' &&
        /^[0-9a-f]{64}$/.test(b.sha256) &&
        Number.isInteger(b.bytes) &&
        (b.bytes as number) >= 0
      )
        blobs[k] = { sha256: b.sha256, bytes: b.bytes as number };
  return {
    folder: typeof v.folder === 'string' && v.folder ? v.folder : null,
    targets: strs(probe.targets),
    blobs,
    open: typeof v.open === 'string' && v.open ? v.open : null,
  };
}

/** what a check could not read: a part of the tool (its top key: "sql", "datasets") and why (warehouse.not_running, scope.missing,
    scope.not_found, tool.denied…), as the tool's snapshot says */
export interface PartialPart {
  readonly key: string;
  readonly code: string;
}

/** the last check as the state keeps it (review T17): the report, what the tool could not read, and when (epoch ms). The state is
    the account's (synced, backed up, exported), so it keeps per condition only whether it held, how many values were there and
    the score — never the values read from the learner's own account (`got`, review 2 U7): those live in the page's memory only,
    and a result read back from the state shows what the task wants without "found …" */
export interface LastCheck extends ToolCheckReport {
  readonly partial?: readonly PartialPart[];
  /** when the tool was read (epoch ms) */
  readonly at: number;
  /** graded with a published pack that is not this device's copy of the course (review 2 U6): the course has a newer version,
      and the learner is asked to update it; its results close no step (the steps and their checks are the copy's) */
  readonly packDiffers?: true;
  /** a program's task (blender@1, wireshark@1): the saved file the check read and when it was saved (Q2 A of phase 5); kept in
      the page's memory only, like `got` */
  readonly saved?: SavedFile;
}

/** the report a gateway answered, with its partial parts and the time it was read (the gateway's or the host's now) */
export function lastOf(r: ToolCheckReport, now: number): LastCheck {
  const x = r as ToolCheckReport & {
    readonly partial?: unknown;
    readonly observedAt?: unknown;
    readonly packDiffers?: unknown;
    readonly saved?: unknown;
  };
  const saved = readSavedFile(x.saved);
  const partial = Array.isArray(x.partial)
    ? x.partial.filter((p): p is PartialPart => isObj(p) && typeof p.key === 'string' && typeof p.code === 'string')
    : [];
  const seen = typeof x.observedAt === 'string' ? Date.parse(x.observedAt) : NaN;
  return {
    score: r.score,
    passed: r.passed,
    detail: r.detail,
    results: r.results,
    ...(partial.length ? { partial: partial.map(p => ({ key: p.key, code: p.code })) } : {}),
    at: Number.isFinite(seen) ? seen : now,
    ...(x.packDiffers === true ? { packDiffers: true as const } : {}),
    ...(saved ? { saved } : {}),
  };
}

/** a kept last check read back, or null when it is not one */
function readLast(v: unknown): LastCheck | null {
  if (!isObj(v) || typeof v.score !== 'number' || typeof v.passed !== 'boolean' || !Array.isArray(v.results)) return null;
  const results = v.results.filter(isObj).flatMap(r =>
    typeof r.id === 'string' && typeof r.ok === 'boolean'
      ? [
          {
            id: r.id,
            ok: r.ok,
            label: typeof r.label === 'string' ? r.label : null,
            weight: typeof r.weight === 'number' && r.weight > 0 ? r.weight : 1,
            found: typeof r.found === 'number' ? r.found : 0,
            // a `got` an older version kept is dropped: the next save leaves it out (review 2 U7)
          },
        ]
      : [],
  );
  const partial = Array.isArray(v.partial)
    ? v.partial.filter((p): p is PartialPart => isObj(p) && typeof p.key === 'string' && typeof p.code === 'string')
    : [];
  return {
    score: v.score,
    passed: v.passed,
    detail: typeof v.detail === 'string' ? v.detail : '',
    results,
    ...(partial.length ? { partial } : {}),
    at: typeof v.at === 'number' ? v.at : 0,
    ...(v.packDiffers === true ? { packDiffers: true as const } : {}),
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
  /** the last check, kept with the state (the card and the check view show it after a reload) */
  readonly last: LastCheck | null;
  /** each check so far: did it pass? (the last 20) */
  readonly attempts: readonly boolean[];
  /** the steps the learner only watches here (on LocalStack, a step that needs a real account): shown, not graded */
  readonly watched: readonly string[];
}

/** at most this many attempts are kept with the state */
export const ATTEMPTS_KEPT = 20;

/** the steps of a task that are only watched in an environment: on the emulator (LocalStack), the steps that need a real or free
    account cannot be done, so the learner sees them done (their text and expected result) and their checks leave the score */
export function watchedSteps(task: TaskModel, environment: ToolEnvironment): readonly string[] {
  if (environment !== 'localstack') return [];
  return task.steps.filter(s => s.needs !== null && s.needs !== environment).map(s => s.id);
}

/** the checks graded in an environment: every check a step that is done (not watched) closes */
export function gradedChecks(task: TaskModel, environment: ToolEnvironment): readonly Assertion[] {
  const watched = new Set(watchedSteps(task, environment));
  const live = new Set(task.steps.filter(s => !watched.has(s.id)).flatMap(s => s.checks));
  return task.checks.filter(c => live.has(c.id));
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
  /** the next hint of the current step, or of the step at that index (a key), or null when none is left; each hint: score × 0.85 */
  hint(at?: number): string | null;
  /** the hints of a step shown so far (keys) */
  hintsOf(at: number): readonly string[];
  /** before the current step: the notice to show when it needs another environment than the one chosen, or null */
  notice(): EnvironmentNotice | null;
  /** make the task's starting state (LocalStack only: Noema creates nothing in a learner's own account) */
  prepare(): AsyncResult<PrepareReceipt>;
  /** observe the tool and grade every check: closes the steps whose checks hold and moves to the first open one */
  /** scope: where inside the tool to look (terminal@1: the learner's workspace); local: the task folder on the learner's
      computer (environment companion: Blender's targets are read there) */
  check(o?: { readonly scope?: string; readonly local?: ToolCheckRequest['local'] }): AsyncResult<LastCheck>;
  /** remove what prepare made */
  reset(): AsyncResult<void>;
  /** the state to keep (the activity protocol's "state") and to start from again */
  save(): Readonly<Record<string, unknown>>;
}

export function createTaskSession(task: TaskModel, tools: ToolGateway, saved?: unknown, now: () => number = Date.now): TaskSession {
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
  let last: LastCheck | null = readLast(s0.last);
  // a kept result of another environment, or of checks that are not the task's any more, is not shown
  if (last && (s0.environment !== environment || last.results.some(r => !task.checks.some(c => c.id === r.id)))) last = null;
  let attempts: boolean[] = Array.isArray(s0.attempts)
    ? s0.attempts.filter((x): x is boolean => typeof x === 'boolean').slice(-ATTEMPTS_KEPT)
    : [];
  let busy = false;
  const current = (): number => {
    const w = watchedSteps(task, environment);
    const i = task.steps.findIndex(s => !closed.includes(s.id) && !w.includes(s.id));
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
    state: () => ({
      environment,
      step: current(),
      hints: { ...hints },
      closed: [...closed],
      receipt,
      last,
      attempts: [...attempts],
      watched: [...watchedSteps(task, environment)],
    }),
    choose(e) {
      if (!task.environments.includes(e) || busy) return false;
      if (e !== environment) {
        last = null;
        closed = [];
      }
      environment = e;
      return true;
    },
    hint(at) {
      const st = task.steps[at ?? current()];
      if (!st || watchedSteps(task, environment).includes(st.id)) return null;
      const n = hints[st.id] ?? 0;
      const h = st.hints[n];
      if (h === undefined) return null;
      hints[st.id] = n + 1;
      return h;
    },
    hintsOf(at) {
      const st = task.steps[at];
      return st ? st.hints.slice(0, hints[st.id] ?? 0) : [];
    },
    notice() {
      // the first step not done, watched ones too: Noema says what it needs before the learner meets it
      const st = task.steps.find(x => !closed.includes(x.id));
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
    check: (o = {}) =>
      once(async () => {
        const graded = gradedChecks(task, environment);
        if (!graded.length)
          return err(new NoemaError('input.constraint', 'every step of this task is only watched here', { params: { rule: 'watched' } }));
        const r = await tools.check({
          activityId: task.id,
          tool: task.tool,
          environment,
          ...(task.region ? { region: task.region } : {}),
          ...(o.scope ? { scope: o.scope } : {}),
          ...(o.local ? { local: o.local } : {}),
          assertions: graded,
          ...(task.queries.length ? { queries: task.queries } : {}),
          hintsUsed: used(),
          ...(task.pass !== undefined ? { pass: task.pass } : {}),
        });
        if (!r.ok) return r;
        const seen = lastOf(r.value, now());
        last = seen;
        attempts = [...attempts, r.value.passed].slice(-ATTEMPTS_KEPT);
        // a published pack that is not this copy graded other checks than the steps name (review 2 U6): the steps stay as they
        // are until the learner updates the course
        if (!seen.packDiffers) {
          const held = new Set(r.value.results.filter(x => x.ok).map(x => x.id));
          const w = watchedSteps(task, environment);
          closed = task.steps.filter(st => !w.includes(st.id) && st.checks.every(c => held.has(c))).map(st => st.id);
        }
        return ok(seen);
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
    save: () => ({
      environment,
      hints: { ...hints },
      closed: [...closed],
      ...(attempts.length ? { attempts: [...attempts] } : {}),
      ...(receipt ? { receipt } : {}),
      ...(last
        ? {
            last: {
              score: last.score,
              passed: last.passed,
              detail: last.detail,
              results: last.results.map(r => ({
                id: r.id,
                ok: r.ok,
                label: r.label,
                weight: r.weight,
                found: r.found,
                // never `got`: a value read from the learner's own account stays in this page (review 2 U7)
              })),
              ...(last.partial ? { partial: last.partial } : {}),
              at: last.at,
              ...(last.packDiffers ? { packDiffers: true } : {}),
            },
          }
        : {}),
    }),
  };
}
