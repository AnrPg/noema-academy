/**
 * Workspaces port (docs/adr/072 "Phase 4b: terminal workspaces"): the runner's long-lived sandboxes, one per learner and
 * activity, with an interactive terminal. It is a port of its own beside Sandboxes (the one-shot runs): a run is start →
 * wait → logs → remove; a workspace stays, is attached to and probed many times, and has no exit to wait for.
 *
 *   create(spec)    the sandbox is made and running: the task's files and the runner's control files at /in (read-only),
 *                   copied into /home/learner by the workspace's own keep-alive command; resolves once a command can run
 *   attach(id, …)   an interactive shell (TERMINAL_COMMAND) with a TTY: bytes in, bytes out, resize; it ends when the shell
 *                   ends (the learner typed exit) or the stream is closed
 *   exec(id, argv)  a command without a TTY (the probe): its exit code and its stdout/stderr, each cut at maxBytes
 *   remove(id)      gone, with everything it held; removing one that is gone is fine
 *   list()          every workspace of this runner still there (by label), for the sweeper
 * Adapters: src/adapters/sandboxes/{docker,kubernetes}-workspaces.ts, src/adapters/memory/workspaces.ts; contract:
 * src/ports/contract/workspaces.contract.ts.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { WorkspaceSnapshot, WorkspaceState } from '../contracts/workspaces.ts';

export interface WorkspaceSpec {
  /** [a-z0-9]{20}: the sandbox is named noema-ws-<id> and labelled noema.run/id=<id>, noema.run/kind=workspace */
  readonly id: string;
  /** the whole image reference */
  readonly image: string;
  /** path → text at /in/<path> (the task's files and /in/.noema/bashrc) */
  readonly files: Readonly<Record<string, string>>;
  readonly env?: Readonly<Record<string, string>>;
  readonly limits: { readonly cpus: number; readonly memoryMb: number; readonly pids: number; readonly homeMb: number };
  /** the hard cap (epoch ms): the backend kills it then (activeDeadlineSeconds) and the sweeper removes it 60 s after */
  readonly deadlineAt: number;
}

/** one terminal of a workspace: the shell's TTY */
export interface TerminalStream {
  write(bytes: Uint8Array): void;
  resize(cols: number, rows: number): void;
  /** the shell's output (a TTY merges stdout and stderr) */
  onData(listener: (bytes: Uint8Array) => void): void;
  /** the shell ended or the stream broke; called once */
  onEnd(listener: () => void): void;
  close(): void;
}

export interface ExecResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly timedOut: boolean;
}

export interface WorkspaceInfo {
  readonly id: string;
  readonly deadlineAt: number;
}

export interface Workspaces {
  create(spec: WorkspaceSpec): AsyncResult<{ readonly id: string; readonly startedAt: number }>;
  attach(
    id: string,
    o: { readonly cols: number; readonly rows: number; readonly env?: Readonly<Record<string, string>> },
  ): AsyncResult<TerminalStream>;
  exec(id: string, argv: readonly string[], o: { readonly timeoutMs: number; readonly maxBytes: number }): AsyncResult<ExecResult>;
  remove(id: string): AsyncResult<void>;
  list(): AsyncResult<readonly WorkspaceInfo[]>;
}

/** the label that tells a workspace from a run's sandbox (both carry SANDBOX_LABEL.partOf) */
export const WORKSPACE_KIND_LABEL = 'noema.run/kind';
export const WORKSPACE_KIND = 'workspace';

/**
 * The API's way to the runner's workspaces (src/adapters/runner-http/workspaces-http.ts, signed HTTP): the operations
 * code.open_workspace and code.close_workspace, and terminal@1's observation. The owner is the sha256 of the person's id (ownerKey).
 * The terminal's own bytes do not go through this port: the API's Node server joins the browser's WebSocket to the
 * runner's (src/composition/api-node.ts).
 */
export interface WorkspaceRunner {
  open(input: {
    readonly owner: string;
    readonly activity: string;
    readonly image: string;
    readonly files?: Readonly<Record<string, string>>;
    readonly cwd?: string;
  }): AsyncResult<WorkspaceState>;
  state(id: string, owner: string): AsyncResult<WorkspaceState>;
  close(id: string, owner: string): AsyncResult<void>;
  probe(id: string, owner: string): AsyncResult<WorkspaceSnapshot>;
}
