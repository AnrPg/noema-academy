/**
 * CodeRunner port (docs/adr/072): runs one program in a language the browser cannot run (Go, Rust, Java, C/C++ …) and
 * answers what it printed. The API reaches the runner service through it (src/adapters/runner-http/, signed HTTP); the
 * runner service implements it over its Sandboxes (src/features/code-runner/application/run.ts).
 *
 * A run never fails because the PROGRAM failed: a compile error, a non-zero exit, a timeout or running out of memory are a
 * RunResult. An error is the runner's own trouble (runner.unavailable, runner.busy, sandbox.failed) or a job it refuses
 * (input.invalid, input.constraint).
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { RunLimits } from '../contracts/code-runner.ts';

export interface RunJob {
  /** a language of RUN_LANGUAGES with where 'server' (src/contracts/code-runner.ts) */
  readonly language: string;
  /** path → text (RUN_PATH_RE; RUN_LIMITS.filesKb together) */
  readonly files: Readonly<Record<string, string>>;
  /** the file to run (default: the language's entry) */
  readonly entry?: string;
  readonly stdin?: string;
  readonly args?: readonly string[];
  /** less than the language allows (never more: clampLimits) */
  readonly limits?: Partial<Pick<RunLimits, 'wallMs' | 'compileMs' | 'memoryMb' | 'outputKb'>>;
}

export interface RunResult {
  /** the step the run ended in: a compile error ends in 'compile' */
  readonly phase: 'compile' | 'run';
  /** the step's exit code; null when the program was killed before it said (timeout, out of memory, no result line) */
  readonly exitCode: number | null;
  /** the signal that killed it, when one did (SIGKILL) */
  readonly signal?: string;
  readonly stdout: string;
  readonly stderr: string;
  /** stdout or stderr was cut at the output limit */
  readonly truncated: boolean;
  /** the time limit killed it */
  readonly timedOut: boolean;
  /** it ran out of memory */
  readonly oom: boolean;
  /** from the start of the sandbox to its end, in ms */
  readonly wallMs: number;
  readonly compileMs?: number;
  readonly runMs?: number;
}

export interface CodeRunner {
  run(job: RunJob): AsyncResult<RunResult>;
}
