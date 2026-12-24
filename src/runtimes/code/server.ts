/* code@1 and the code workshop, server languages (docs/INTERACTIVE_CODE.md "The server runner: the screens", docs/adr/072): a runner
   of the port (types.ts) that sends the program to our server through the operation code.run_server (the device's operations
   client, src/adapters/device/code-server.ts) and reads its RunResult. Which languages go there is one table, RUN_LANGUAGES in
   src/contracts/code-runner.ts (where: 'server'), of which the screens offer the ones whose image is built
   (SERVER_LANGUAGES_READY).
     · Run: one call with the files, the entry and the Input box.
     · Run tests: output tests only (what the program prints, and its exit code when the test asks for it): one call per distinct
       input (a test's stdin), one after the other (a learner may have two runs at once and 30 in 10 minutes); a compile error ends
       the tests at the first call.
     · No connection (or no API in this app), not signed in, too many runs, the runner not reachable: no run, said by `blocked`.
   The operation answers once, at the end: the phases' times (queued, compiled, ran) come with the answer. Nothing here shows
   words: server-line.ts does. */
import { languageLimits, readyServerLanguage, SERVER_LANGUAGES_READY } from '../../contracts/code-runner.ts';
import { compileError } from './compile-errors.ts';
import { outputMatches } from './grade.ts';
import type { CodeJob, CodeRunner, CodeRunResult, CodeTestResult, ServerCall, ServerRun } from './types.ts';

/** a language the server runs and the screens offer */
export const isServerLanguage = (id: string): boolean => readyServerLanguage(id) !== null;
/** the server languages the screens offer, in the table's order */
export const serverLanguages = (): readonly string[] => SERVER_LANGUAGES_READY;

export interface ServerRunnerDeps {
  /** code.run_server through our API; null where this app has no API (the one-file app) */
  readonly call: ServerCall | null;
  /** false when the device knows it is offline (navigator.onLine) */
  readonly online?: () => boolean;
  readonly now: () => number;
  /** the activity the run belongs to (the event's activityId) */
  readonly activityId?: string;
}

/** a server language's limits on our server (RUN_LANGUAGES), as the status line words them; zeros for another language */
export function serverLimits(language: string): ServerRun['limits'] {
  const l = readyServerLanguage(language);
  const lim = l ? languageLimits(l) : { wallMs: 0, compileMs: 0, memoryMb: 0, outputKb: 0 };
  return { wallMs: lim.wallMs, compileMs: lim.compileMs, memoryMb: lim.memoryMb, outputKb: lim.outputKb };
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);

/** the RunResult of code.run_server's answer, or null when it is not one */
export function runResultOf(v: unknown): {
  phase: 'compile' | 'run';
  exitCode: number | null;
  signal?: string;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  oom: boolean;
  wallMs: number;
  compileMs?: number;
  runMs?: number;
} | null {
  if (!isObj(v) || (v.phase !== 'compile' && v.phase !== 'run')) return null;
  if (!(v.exitCode === null || (typeof v.exitCode === 'number' && Number.isInteger(v.exitCode)))) return null;
  if (typeof v.stdout !== 'string' || typeof v.stderr !== 'string') return null;
  const compileMs = int(v.compileMs),
    runMs = int(v.runMs);
  return {
    phase: v.phase,
    exitCode: v.exitCode,
    ...(typeof v.signal === 'string' && v.signal ? { signal: v.signal } : {}),
    stdout: v.stdout,
    stderr: v.stderr,
    truncated: v.truncated === true,
    timedOut: v.timedOut === true,
    oom: v.oom === true,
    wallMs: int(v.wallMs) ?? 0,
    ...(compileMs !== undefined ? { compileMs } : {}),
    ...(runMs !== undefined ? { runMs } : {}),
  };
}

/** why a call did not run: the NoemaError's code (the transport's: dependency.unavailable is no answer at all) */
export function blockedBy(e: unknown): { blocked: NonNullable<ServerRun['blocked']>; retryAfterMs?: number } | null {
  const code = isObj(e) && typeof e.code === 'string' ? e.code : '';
  const params = isObj(e) && isObj(e.params) ? e.params : {};
  if (code === 'dependency.unavailable' || code === 'network.offline') return { blocked: 'offline' };
  if (code === 'runner.unavailable') return { blocked: 'unavailable' };
  if (code === 'auth.not_signed_in' || code === 'auth.session_expired') return { blocked: 'signin' };
  if (code === 'rate.limited') {
    const ms = int(params.retryAfterMs);
    return { blocked: 'rate', ...(ms !== undefined ? { retryAfterMs: ms } : {}) };
  }
  return null;
}

/** the runner of server languages over code.run_server */
export function createServerRunner(d: ServerRunnerDeps): CodeRunner {
  /** the job running now: Stop resolves it at once (its answer, when it comes, is dropped) */
  let stopNow: (() => void) | null = null;

  async function once(
    job: CodeJob,
    stdin: string,
  ): Promise<
    | { r: NonNullable<ReturnType<typeof runResultOf>>; queuedMs: number }
    | { blocked: NonNullable<ServerRun['blocked']>; retryAfterMs?: number }
    | { fail: string }
  > {
    const call = d.call;
    if (!call || d.online?.() === false) return { blocked: 'offline' };
    const files = Object.entries(job.files).map(([path, text]) => ({ path, text }));
    const t0 = d.now();
    let answer: unknown;
    try {
      answer = await call({
        language: job.language,
        files,
        entry: job.entry,
        ...(stdin ? { stdin } : {}),
        ...(d.activityId ? { activityId: d.activityId } : {}),
      });
    } catch (e) {
      const b = blockedBy(e);
      return b ?? { fail: 'server' };
    }
    const r = runResultOf(answer);
    if (!r) return { fail: 'server' };
    const queuedMs = Math.max(0, d.now() - t0 - (r.compileMs ?? 0) - (r.runMs ?? 0));
    return { r, queuedMs };
  }

  const info = (language: string, base: Partial<ServerRun>): ServerRun => ({ language, limits: serverLimits(language), ...base });
  function runInfo(job: CodeJob, r: NonNullable<ReturnType<typeof runResultOf>>, queuedMs: number): ServerRun {
    const ce = r.phase === 'compile' && !r.timedOut && !r.oom ? compileError(job.language, r.stderr) : null;
    return info(job.language, {
      phase: r.phase,
      exitCode: r.exitCode,
      ...(r.signal ? { signal: r.signal } : {}),
      timedOut: r.timedOut,
      oom: r.oom,
      truncated: r.truncated,
      queuedMs,
      ...(r.compileMs !== undefined ? { compileMs: r.compileMs } : {}),
      ...(r.runMs !== undefined ? { runMs: r.runMs } : {}),
      ...(r.phase === 'compile' && !r.timedOut && !r.oom ? { compile: ce ?? { message: '' } } : {}),
    });
  }
  /** a compile error as the port's error (its line marks the editor) */
  const errorOf = (s: ServerRun, entry: string): CodeRunResult['error'] =>
    s.compile
      ? {
          type: 'CompileError',
          message: s.compile.message,
          ...(s.compile.line ? { line: s.compile.line, file: s.compile.file ?? entry } : {}),
        }
      : undefined;

  async function work(job: CodeJob): Promise<CodeRunResult> {
    if (!isServerLanguage(job.language)) return { stdout: '', stderr: '', fail: 'unavailable' };
    if (job.mode === 'run') {
      const a = await once(job, job.stdin);
      if ('fail' in a) return { stdout: '', stderr: '', fail: a.fail };
      if ('blocked' in a)
        return {
          stdout: '',
          stderr: '',
          fail: 'server-' + a.blocked,
          server: info(job.language, { blocked: a.blocked, ...(a.retryAfterMs !== undefined ? { retryAfterMs: a.retryAfterMs } : {}) }),
        };
      const s = runInfo(job, a.r, a.queuedMs);
      const error = errorOf(s, job.entry);
      return {
        stdout: a.r.stdout,
        stderr: a.r.stderr,
        ...(a.r.truncated ? { truncated: true } : {}),
        ...(error ? { error } : {}),
        server: s,
      };
    }
    // the tests: one run per distinct input, in the order the tests first ask for it
    const inputs = [...new Set(job.tests.map(t => t.stdin ?? ''))];
    const runs = new Map<string, { r: NonNullable<ReturnType<typeof runResultOf>>; s: ServerRun }>();
    let last: ServerRun | null = null;
    for (const stdin of inputs) {
      const a = await once(job, stdin);
      if ('fail' in a) return { stdout: '', stderr: '', fail: a.fail };
      if ('blocked' in a)
        return {
          stdout: '',
          stderr: '',
          fail: 'server-' + a.blocked,
          server: info(job.language, { blocked: a.blocked, ...(a.retryAfterMs !== undefined ? { retryAfterMs: a.retryAfterMs } : {}) }),
        };
      const s = runInfo(job, a.r, a.queuedMs);
      runs.set(stdin, { r: a.r, s });
      // the status line tells the first run that did not end well (else the last one); a compile error ends the tests here (every
      // input compiles the same)
      if (!last || ok(last)) last = s;
      if (s.compile) {
        last = s;
        break;
      }
    }
    const compiled = last?.compile ? last : null;
    const error = compiled ? errorOf(compiled, job.entry) : undefined;
    const tests: CodeTestResult[] = job.tests.map(t => {
      const run = runs.get(t.stdin ?? '');
      if (compiled || !run) return { ok: false, ...(error ? { error } : { error: { type: 'NotRun', message: '' } }) };
      const { r, s } = run;
      if (s.timedOut || s.oom) return { ok: false, got: r.stdout, error: { type: 'RunLimit', message: s.timedOut ? 'time' : 'memory' } };
      const out = t.output == null || outputMatches(r.stdout, t.output, t.match);
      const exit = t.exitCode == null ? true : r.exitCode === t.exitCode;
      return out && exit ? { ok: true } : { ok: false, got: r.stdout };
    });
    return {
      stdout: '',
      stderr: compiled ? (runs.values().next().value?.r.stderr ?? '') : '',
      tests,
      ...(error ? { error } : {}),
      ...(last ? { server: last } : {}),
    };
  }
  /** a run that ended as a program should (exit 0, no limit hit, no compile error) */
  const ok = (s: ServerRun): boolean => !s.compile && !s.timedOut && !s.oom && s.exitCode === 0;

  return {
    run(job) {
      stopNow?.();
      return new Promise<CodeRunResult>(resolve => {
        let done = false;
        const end = (r: CodeRunResult): void => {
          if (done) return;
          done = true;
          if (stopNow === stop) stopNow = null;
          resolve(r);
        };
        const stop = (): void => {
          end({ stdout: '', stderr: '', fail: 'stopped' });
        };
        stopNow = stop;
        work(job).then(end, () => {
          end({ stdout: '', stderr: '', fail: 'server' });
        });
      });
    },
    stop() {
      stopNow?.();
    },
    close() {
      stopNow?.();
    },
  };
}
