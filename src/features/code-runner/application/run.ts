/**
 * The runner's use case (docs/adr/072): a job → one sandbox → a RunResult, over the Sandboxes port.
 *
 *   1. the job is checked again (checkJob: the runner trusts no caller);
 *   2. a run slot: at most `maxRuns` at once, then a small queue of `queue` waiting, each at most `queueWaitMs` (30 s: the
 *      API gives up on a run after its own time, and a job run later would hold a slot for nobody: review R28); past either
 *      runner.busy (retryable);
 *   3. start → wait until compile + run + START_GRACE_MS (the adapter kills it then: timedOut) → logs, each stream cut at
 *      limits.outputKb;
 *   4. the sandbox is ALWAYS removed (also after a failed start or a failed wait); a removal that fails is reported and
 *      left to the sweeper;
 *   5. the image's result line (the last stderr line, `NOEMA-RESULT {…}`) is stripped and read: phase, exit code, times.
 *      No result line: the program was killed (exitCode null, signal SIGKILL).
 * The sweeper (`sweep`) removes every sandbox of the runner's label 60 s past its deadline: the composition runs it at start
 * and every minute, so a runner that died mid-run leaves nothing behind for long.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import { splitResultLine, RESULT_MARKER, type RunLanguage } from '../../../contracts/code-runner.ts';
import type { CodeRunner, RunJob, RunResult } from '../../../ports/code-runner.ts';
import type { SandboxExit, SandboxLogs, Sandboxes } from '../../../ports/sandboxes.ts';
import { checkJob, sandboxSpec, type CheckedJob } from './job.ts';

export interface CodeRunnerDeps {
  readonly sandboxes: Sandboxes;
  /** the whole image reference of a language (composition: prefix + image + tag, or an override) */
  readonly imageOf: (lang: RunLanguage) => string;
  readonly now: () => number;
  /** a new run id: [a-z0-9-], unique */
  readonly newId: () => string;
  /** runs at once (default 8) */
  readonly maxRuns?: number;
  /** jobs waiting for a slot (default 2 × maxRuns) */
  readonly queue?: number;
  /** how long a job waits for a slot before it is answered runner.busy (default QUEUE_WAIT_MS) */
  readonly queueWaitMs?: number;
  /** a timer (the composition's setTimeout): `fn` after `ms`, or never once the answer is called. Without one a job waits
      for its slot without a limit */
  readonly after?: (ms: number, fn: () => void) => () => void;
  /** a failure the run survives (a removal that failed: the sweeper retries it) */
  readonly report?: (what: string, e: NoemaError) => void;
}

export interface ServerCodeRunner extends CodeRunner {
  /** removes the sandboxes 60 s past their deadline; answers how many */
  sweep(): AsyncResult<number>;
  /** runs now, and jobs waiting */
  load(): { readonly running: number; readonly waiting: number };
}

/** how long past its deadline a sandbox stays before the sweeper removes it */
export const SWEEP_AFTER_MS = 60_000;

/** the longest a job waits in the queue */
export const QUEUE_WAIT_MS = 30_000;

/** a counting gate: take() resolves when a slot is free, or false at once when the queue is full, or false after waitMs */
function gate(max: number, queueMax: number, waitMs: number, after?: (ms: number, fn: () => void) => () => void) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return {
    take(): Promise<boolean> {
      if (running < max) {
        running++;
        return Promise.resolve(true);
      }
      if (waiting.length >= queueMax) return Promise.resolve(false);
      return new Promise(resolve => {
        const go = (): void => {
          cancel();
          running++;
          resolve(true);
        };
        const cancel = after
          ? after(waitMs, () => {
              const at = waiting.indexOf(go);
              if (at >= 0) waiting.splice(at, 1);
              resolve(false);
            })
          : (): void => undefined;
        waiting.push(go);
      });
    },
    give(): void {
      running--;
      waiting.shift()?.();
    },
    load: () => ({ running, waiting: waiting.length }),
  };
}

/** a stream without the image's result line: a whole one (splitResultLine), or one the output limit cut through at its end */
const stripResult = (s: string): string => {
  const whole = splitResultLine(s);
  if (whole.result) return whole.stderr;
  const marker = RESULT_MARKER.trim();
  if (s.startsWith(marker) && !s.includes('\n')) return '';
  const at = s.lastIndexOf('\n' + marker);
  return at >= 0 && !s.slice(at + 1).includes('\n') ? s.slice(0, at) : s;
};

/** the RunResult of a sandbox's end and logs */
export function resultOf(c: CheckedJob, exit: SandboxExit, logs: SandboxLogs, startedAt: number): RunResult {
  const { result } = splitResultLine(logs.stderrTail);
  const stdout = logs.merged ? stripResult(logs.stdout) : logs.stdout;
  const stderr = logs.merged ? '' : stripResult(logs.stderr);
  const ownTimeout =
    result !== null &&
    (result.phase === 'run' ? result.runMs >= c.limits.wallMs : c.limits.compileMs > 0 && result.compileMs >= c.limits.compileMs);
  const killed = exit.timedOut || exit.oom || result === null;
  return Object.freeze({
    phase: result?.phase ?? 'run',
    exitCode: result && !exit.timedOut && !exit.oom ? result.exitCode : null,
    ...(killed ? { signal: exit.signal ?? 'SIGKILL' } : {}),
    stdout,
    stderr,
    truncated: logs.truncated,
    timedOut: exit.timedOut || ownTimeout,
    oom: exit.oom,
    wallMs: Math.max(0, exit.endedAt - startedAt),
    ...(result ? { compileMs: result.compileMs, runMs: result.runMs } : {}),
  });
}

export function createCodeRunner(d: CodeRunnerDeps): ServerCodeRunner {
  const max = Math.max(1, d.maxRuns ?? 8);
  const slots = gate(max, Math.max(0, d.queue ?? 2 * max), Math.max(1, d.queueWaitMs ?? QUEUE_WAIT_MS), d.after);
  const report = d.report ?? ((): void => undefined);

  async function remove(id: string): Promise<void> {
    const r = await d.sandboxes.remove(id).catch((e: unknown) => err(NoemaError.from(e, 'sandbox.failed')));
    if (!r.ok) report('remove', r.error);
  }

  async function runChecked(c: CheckedJob): AsyncResult<RunResult> {
    const id = d.newId();
    const spec = sandboxSpec(c, { id, image: d.imageOf(c.lang), now: d.now() });
    try {
      const started = await d.sandboxes.start(spec);
      if (!started.ok) return started;
      const exit = await d.sandboxes.wait(id, spec.deadlineAt);
      if (!exit.ok) return exit;
      const logs = await d.sandboxes.logs(id, { maxBytes: c.limits.outputKb * 1024 });
      if (!logs.ok) return logs;
      return ok(resultOf(c, exit.value, logs.value, started.value.startedAt));
    } catch (e) {
      // an adapter that throws is answered as its error: the run still removes its sandbox
      return err(NoemaError.from(e, 'sandbox.failed'));
    } finally {
      await remove(id);
    }
  }

  return {
    async run(job: RunJob) {
      const checked = checkJob(job);
      if (!checked.ok) return checked;
      if (!(await slots.take()))
        return err(
          new NoemaError(
            'runner.busy',
            'every run slot of the runner is taken (or stayed taken while this one waited): try again in a moment',
            {
              retryable: true,
              params: { retryAfterMs: 2000 },
            },
          ),
        );
      try {
        return await runChecked(checked.value);
      } finally {
        slots.give();
      }
    },
    async sweep() {
      const all = await d.sandboxes.list();
      if (!all.ok) return all;
      const now = d.now();
      const old = all.value.filter(s => s.deadlineAt + SWEEP_AFTER_MS < now);
      for (const s of old) await remove(s.id);
      return ok(old.length);
    },
    load: () => slots.load(),
  };
}
