/**
 * Streamed programs in the browser (docs/TOOL_TASKS.md §20, docs/adr/072 "The screens"): what tool-task@1's desktop screen
 * (desktop@1) and Settings › Advanced need from the app.
 *
 *   · StreamGateway — our API: open a desktop workspace (→ its id and the kinds of stream it offers), a one-time ticket and
 *     address for one kind, the ICE servers of WebRTC, close. Adapters: the device's (src/adapters/device/stream-gateway.ts, over
 *     the operations' HTTP transport) and the tests' (src/adapters/memory/stream-gateway.ts).
 *   · StreamClient — one kind of stream drawn into a box: Selkies (WebRTC, src/adapters/stream/selkies.ts) and KasmVNC (RFB
 *     over a WebSocket with noVNC, src/adapters/stream/kasmvnc.ts in build/vnc.js). A client says when it is connected, when
 *     the first picture came, when it ended, and reads its delay and frames a second.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { StreamKind } from '../contracts/streams.ts';

export interface OpenDesktop {
  readonly activityId: string;
  readonly image: string;
  readonly files: Readonly<Record<string, string>>;
  readonly cwd?: string;
  /** Reconnect: this workspace only (workspace.closed when it has closed) */
  readonly workspaceId?: string;
}

export interface OpenedDesktop {
  readonly workspaceId: string;
  /** the kinds of stream the workspace serves, as the server lists them */
  readonly streams: readonly StreamKind[];
  readonly reused?: boolean;
}

/** a one-time address of one stream */
export interface StreamTicket {
  /** the stream's address (wss://…: Selkies' signalling or KasmVNC's WebSocket) */
  readonly url: string;
  /** the one-time ticket (put into the address as ?ticket= unless the address has it) */
  readonly ticket: string;
}

export interface StreamGateway {
  open(input: OpenDesktop): AsyncResult<OpenedDesktop>;
  ticket(workspaceId: string, purpose: StreamKind): AsyncResult<StreamTicket>;
  /** WebRTC's STUN and TURN servers (the TURN credentials are short-lived: the screen asks again before expiresAt) for a
      desktop that offers selkies; no id: the desktop of the last selkies ticket or test (the server refuses any other, R8) */
  ice(workspaceId?: string): AsyncResult<StreamIce>;
  close(workspaceId: string): AsyncResult<void>;
  /** Test my connection: a short test stream of the kind, without a task (the server opens a small test desktop) */
  test?(purpose: StreamKind): AsyncResult<StreamTicket>;
}

/** how a stream ended */
export type StreamEnd = 'failed' | 'closed' | 'lost';

export interface StreamStats {
  /** the round trip in ms, or null when the kind cannot measure it */
  readonly delayMs: number | null;
  /** frames a second, or null */
  readonly fps: number | null;
}

/** code.stream_ice's answer: the servers, and relay when the browser may reach the desktop only through the TURN server */
export interface StreamIce {
  readonly iceServers: readonly RTCIceServer[];
  readonly iceTransportPolicy?: RTCIceTransportPolicy;
  /** the TURN credentials are good until then (the server's epoch ms); left out: they do not expire */
  readonly expiresAt?: number;
}

export interface StreamConnectOptions {
  readonly url: string;
  readonly iceServers?: readonly RTCIceServer[];
  readonly iceTransportPolicy?: RTCIceTransportPolicy;
  /** no input reaches the program (a phone) */
  readonly viewOnly: boolean;
  /** the words of the picture (its accessible name) */
  readonly label: string;
}

/** one stream on the screen */
export interface StreamSession {
  readonly kind: StreamKind;
  /** the connection is up (the picture may not have come yet) */
  onConnected(l: () => void): void;
  /** the first picture is drawn */
  onFirstFrame(l: () => void): void;
  /** the stream ended (failed before it connected, closed by the server, or lost) */
  onEnd(l: (why: StreamEnd) => void): void;
  stats(): Promise<StreamStats>;
  /** WebRTC only (review R4): fresh TURN credentials for the live connection — setConfiguration, then an ICE restart over
      the stream's signalling. true when the desktop answered the restart; false when it could not be done in place (the
      caller then opens a fresh stream with them and swaps it in). A kind without ICE leaves it out. */
  updateIce?(ice: StreamIce): Promise<boolean>;
  setViewOnly(on: boolean): void;
  focus(): void;
  close(): void;
}

export interface StreamClient {
  readonly kind: StreamKind;
  /** draws the stream into box (the client puts its own video or canvas in it) */
  connect(box: HTMLElement, o: StreamConnectOptions): StreamSession;
}
