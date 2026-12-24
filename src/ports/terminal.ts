/**
 * The browser's terminal of a workspace (docs/adr/072 "Phase 4b", docs/TOOL_TASKS.md §19): what tool-task@1's terminal
 * screen needs from the app. Opening asks our API (code.open_workspace: the workspace and a one-time ticket); the terminal
 * itself is a WebSocket of the API at the answer's path (binary frames are the shell's bytes, text frames the small JSON
 * messages of src/contracts/workspaces.ts). Adapters: the device's (src/composition/tools-piece.ts, over the operations'
 * HTTP transport and the page's WebSocket) and the tests' fakes.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { TerminalClientMessage, TerminalServerMessage, WorkspaceState } from '../contracts/workspaces.ts';

export interface OpenWorkspace {
  readonly activityId: string;
  readonly image: string;
  readonly files: Readonly<Record<string, string>>;
  readonly cwd?: string;
  /** Reconnect: this workspace only (workspace.closed when it has closed) */
  readonly workspaceId?: string;
}

export interface OpenedWorkspace {
  readonly workspace: WorkspaceState;
  readonly reused: boolean;
  readonly ticket: string;
  /** the WebSocket's path on the API, with the ticket */
  readonly path: string;
  readonly expiresAt: number;
}

/** one terminal connection */
export interface TerminalSocket {
  /** what the learner typed (the shell's input) */
  input(text: string): void;
  send(m: TerminalClientMessage): void;
  onOpen(l: () => void): void;
  /** the shell's output */
  onOutput(l: (bytes: Uint8Array) => void): void;
  onMessage(l: (m: TerminalServerMessage) => void): void;
  /** the connection ended (its close code: 4000 the workspace closed, 4001 another window took it, 1006 the network) */
  onClose(l: (code: number) => void): void;
  close(): void;
}

export interface TerminalGateway {
  open(input: OpenWorkspace): AsyncResult<OpenedWorkspace>;
  close(workspaceId: string): AsyncResult<void>;
  connect(path: string, size: { readonly cols: number; readonly rows: number }): TerminalSocket;
}
