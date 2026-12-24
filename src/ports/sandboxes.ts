/**
 * Sandboxes port (docs/adr/072): the runner service's own port: one short-lived, sealed container per run. Only the runner
 * holds the rights behind it (the Docker socket, a Kubernetes ServiceAccount); the API never does.
 *
 *   start(spec) → the sandbox is made, the job's files are at /in (read-only to the program) and it runs the image's entry
 *   wait(id, until) → its end; at `until` (epoch ms) the adapter kills it and answers timedOut
 *   logs(id, { maxBytes }) → stdout and stderr, each cut at maxBytes (the head), with the tail of stderr kept apart so the
 *                            image's result line survives a cut
 *   remove(id) → gone, with everything it held (files, volumes, ConfigMaps); removing one that is gone is fine
 *   list() → every sandbox of this runner still there (by label), for the sweeper
 * Adapters: src/adapters/sandboxes/{memory,docker,kubernetes}.ts; contract: src/ports/contract/sandboxes.contract.ts.
 */
import type { AsyncResult } from '../kernel/result.ts';

export interface SandboxSpec {
  /** the run's id: [a-z0-9-]{1,40}; the sandbox is named noema-run-<id> and labelled noema.run/id=<id> */
  readonly id: string;
  /** the whole image reference (registry/name:tag) */
  readonly image: string;
  /** path → text, put at /in/<path> before the entry starts (control files .stdin, .args, .entry among them) */
  readonly files: Readonly<Record<string, string>>;
  readonly env?: Readonly<Record<string, string>>;
  readonly limits: {
    readonly cpus: number;
    readonly memoryMb: number;
    readonly pids: number;
    /** the size of the /work scratch space */
    readonly workMb: number;
  };
  /** when the sandbox is past its time (epoch ms): the sweeper removes it 60 s after, whatever happened to its runner */
  readonly deadlineAt: number;
}

export interface SandboxHandle {
  readonly id: string;
  readonly startedAt: number;
}

export interface SandboxExit {
  /** the entry's exit code (null: unknown, it was killed) */
  readonly exitCode: number | null;
  /** killed at `until` */
  readonly timedOut: boolean;
  /** killed for memory (Docker State.OOMKilled, the Kubernetes reason OOMKilled) */
  readonly oom: boolean;
  readonly signal?: string;
  readonly endedAt: number;
}

export interface SandboxLogs {
  /** the first maxBytes of stdout */
  readonly stdout: string;
  /** the first maxBytes of stderr */
  readonly stderr: string;
  /** the last bytes of stderr (at most 4 KB), so the image's result line is there even when stderr was cut */
  readonly stderrTail: string;
  readonly truncated: boolean;
  /** stdout and stderr came as one stream (Kubernetes without split streams): stderr is '' and stdout holds both */
  readonly merged?: boolean;
}

export interface SandboxInfo {
  readonly id: string;
  readonly deadlineAt: number;
}

export interface Sandboxes {
  start(spec: SandboxSpec): AsyncResult<SandboxHandle>;
  wait(id: string, until: number): AsyncResult<SandboxExit>;
  logs(id: string, options: { readonly maxBytes: number }): AsyncResult<SandboxLogs>;
  remove(id: string): AsyncResult<void>;
  list(): AsyncResult<readonly SandboxInfo[]>;
}

/** the label every sandbox of the runner carries, and the one naming its run */
export const SANDBOX_LABEL = {
  partOf: 'app.kubernetes.io/part-of',
  partOfValue: 'noema-runner',
  id: 'noema.run/id',
  deadline: 'noema.run/deadline',
} as const;
export const SANDBOX_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** how much of stderr's end the adapters keep apart (SandboxLogs.stderrTail) */
export const STDERR_TAIL_BYTES = 4096;
