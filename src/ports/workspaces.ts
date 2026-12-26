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
 *   tunnel(id, port) a byte stream to a TCP port on the sandbox's own loopback (phase 4c: a desktop's streamers), made by
 *                   an exec of `socat STDIO TCP:127.0.0.1:<port>` inside it, so the sandbox needs no ingress; it ends when
 *                   either side closes
 *   upload(id, path, bytes, o)  a file into the home (phase 5: a task's binary starting files, workspace.blobs): an exec of
 *                   `noema-put <path> <sha256> <bytes>` (NOEMA_PUT) with the bytes on its stdin, with flow control; noema-put
 *                   writes a temp file, checks its size and sha256, then moves it into place. A wrong sha256 or size is
 *                   input.invalid and leaves nothing behind; an existing file is input.constraint (rule workspace.exists)
 *                   unless o.replace; a workspace that is gone is workspace.closed
 *   remove(id)      gone, with everything it held; removing one that is gone is fine
 *   list()          every workspace of this runner still there (by label, WORKSPACE_RUNNER_LABEL), for the sweeper: what is
 *                   not one of the runner's sessions was left by a runner that stopped (one runner per backend and
 *                   instance) and is removed at once
 * Adapters: src/adapters/sandboxes/{docker,kubernetes}-workspaces.ts, src/adapters/memory/workspaces.ts; contract:
 * src/ports/contract/workspaces.contract.ts.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { ProbeOptions, WorkspaceSnapshot, WorkspaceState } from '../contracts/workspaces.ts';

export interface WorkspaceSpec {
  /** [a-z0-9]{20}: the sandbox is named noema-ws-<id> and labelled noema.run/id=<id>, noema.run/kind=workspace */
  readonly id: string;
  /** the whole image reference */
  readonly image: string;
  /** path → text at /in/<path> (the task's files and /in/.noema/bashrc) */
  readonly files: Readonly<Record<string, string>>;
  readonly env?: Readonly<Record<string, string>>;
  readonly limits: { readonly cpus: number; readonly memoryMb: number; readonly pids: number; readonly homeMb: number };
  /** the hard cap (epoch ms): the backend kills it then (activeDeadlineSeconds); the runner removes it at the cap */
  readonly deadlineAt: number;
  /** the main process (default WORKSPACE_KEEPALIVE; a desktop: DESKTOP_MAIN) */
  readonly command?: readonly string[];
  /** create resolves once this file exists (default ~/.noema/history, which the keep-alive makes last) */
  readonly readyPath?: string;
  /** none (default): no network at all; stream: a desktop the TURN server may reach on its one UDP port (the backend's
      stream network: Docker's NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK, the Kubernetes label noema.run/net=stream) */
  readonly network?: 'none' | 'stream';
  /** the size of /dev/shm (an X server's shared memory; default the backend's 64 MB) */
  readonly shmMb?: number;
}

/**
 * A stream of bytes both ways (a tunnel; the terminal adds resize), with flow control both ways (docs/adr/072 "Flow
 * control"): the runner holds every learner's streams in one process, so it never buffers what a slow side cannot take.
 *   write   false when the stream's own buffer is past its high-water mark: write no more until onDrain's listener runs
 *   pause   no more onData until resume: the sandbox's side then blocks once the buffers between fill (the TTY's own flow
 *           control, a streamer that waits on its socket), so a learner's `yes` or a 30 fps desktop cannot fill the runner
 */
export interface ByteStream {
  write(bytes: Uint8Array): boolean;
  onData(listener: (bytes: Uint8Array) => void): void;
  /** the other side ended or the stream broke; called once */
  onEnd(listener: () => void): void;
  /** the buffer that made write answer false has emptied (called each time it does) */
  onDrain(listener: () => void): void;
  pause(): void;
  resume(): void;
  close(): void;
}

/** one terminal of a workspace: the shell's TTY (onData: the shell's output, a TTY merges stdout and stderr; onEnd: the
    shell ended or the stream broke) */
export interface TerminalStream extends ByteStream {
  resize(cols: number, rows: number): void;
}

export interface ExecResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly timedOut: boolean;
}

/** how a file goes into a workspace (Workspaces.upload) */
export interface UploadOptions {
  /** the bytes' sha256 in hex: noema-put checks it before the file is moved into place */
  readonly sha256: string;
  /** the upload is given up past this (default WORKSPACE_LIM.uploadMs) */
  readonly timeoutMs?: number;
  /** an existing file is replaced (default: refused) */
  readonly replace?: boolean;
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
  tunnel(id: string, port: number): AsyncResult<ByteStream>;
  upload(id: string, path: string, bytes: Uint8Array, o: UploadOptions): AsyncResult<void>;
  remove(id: string): AsyncResult<void>;
  list(): AsyncResult<readonly WorkspaceInfo[]>;
}

/** a desktop's sandbox: the label the NetworkPolicy "desktop-stream" selects (stream: the TURN server may reach its UDP port) */
export const WORKSPACE_NET_LABEL = 'noema.run/net';
/** the label that tells a workspace from a run's sandbox (both carry SANDBOX_LABEL.partOf) */
export const WORKSPACE_KIND_LABEL = 'noema.run/kind';
export const WORKSPACE_KIND = 'workspace';
/** the runner that made a workspace (NOEMA_RUNNER_INSTANCE, default RUNNER_INSTANCE): list() gives this runner's and the ones
    without the label (made before it existed), so a runner's sweeper never removes another runner's on the same backend
    (two test runs on one Docker daemon; review R2) */
export const WORKSPACE_RUNNER_LABEL = 'noema.run/runner';
export const RUNNER_INSTANCE = 'main';
export const RUNNER_INSTANCE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The API's way to the runner's workspaces (src/adapters/runner-http/workspaces-http.ts, signed HTTP): the operations
 * code.open_workspace and code.close_workspace, and terminal@1's observation. The owner is an HMAC of the person's id under a
 * key derived from the API's secret (ownerKeyer, review R15).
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
    /** a desktop: the streams the API can serve (selkies only where it has a TURN server) */
    readonly streams?: readonly ('selkies' | 'kasmvnc')[];
    /** close it this long after it opened, if sooner than the 2 h cap (the test desktop of Test my connection) */
    readonly capMs?: number;
    /** a desktop: the file its program opens at start (home-relative: workspace.open, phase 5) */
    readonly open?: string;
    /** a desktop: how many files the API will upload after the open (workspace.blobs); its program starts once they are
        there (~/.noema/uploaded, UPLOADED_MARK). 0 or none: at once */
    readonly uploads?: number;
  }): AsyncResult<WorkspaceState>;
  state(id: string, owner: string): AsyncResult<WorkspaceState>;
  close(id: string, owner: string): AsyncResult<void>;
  /** the snapshot (files, history, git; an image with a probe of its own also its parts: blender, wireshark and captures).
      targets: the PUBLISHED task's probe targets (workspace.probe), checked again on the runner (probeTargetsProblem);
      parts: the snapshot's keys the checks read (the image's own probe runs only for its parts: needsImageProbe); hashFirst:
      the files hashed before the others (ProbeOptions) */
  probe(id: string, owner: string, opts?: ProbeOptions): AsyncResult<WorkspaceSnapshot>;
  /** a file into the workspace's home (a task's blob, after the open): its sha256 is checked on the runner too; after the
      open's last one the runner marks the uploads done (UPLOADED_MARK). A path uploaded already with the same sha256 is ok
      (an open that sends the files again: review P8). o.timeoutMs: the call is given up past it (what is left of the open's
      budget, review P10; the adapter's own cap still holds) */
  upload(
    id: string,
    owner: string,
    file: { readonly path: string; readonly sha256: string; readonly bytes: Uint8Array },
    o?: { readonly timeoutMs?: number },
  ): AsyncResult<void>;
}
