/* noema-academy — the server's side of streamed programs (docs/adr/072 "Phase 4c: streamed programs"): what the runner, the
   API and the tests share about a desktop workspace. Pure (no I/O). The browser's side (the stream kinds, the setting
   Auto / Selkies / KasmVNC, the order it tries them) is src/contracts/streams.ts.

   A desktop workspace runs the image cloud/runner/images/desktop: one X display (KasmVNC's X server) with two streamers on
   it, both listening on the sandbox's loopback only. The runner reaches them through an exec of `socat STDIO
   TCP:127.0.0.1:<port>` inside the sandbox (Workspaces.tunnel), so a desktop needs no ingress at all; the bytes go browser ⇄
   API ⇄ runner ⇄ sandbox, each hop a WebSocket joined byte for byte after its handshake.
     · kasmvnc — RFB over KasmVNC's own WebSocket (127.0.0.1:6901, path /websockify, sub-protocol "binary"); TCP only, the
       fallback that gets through any proxy that passes a WebSocket;
     · selkies — Selkies' signalling WebSocket (127.0.0.1:8080, /api/webrtc/signaling); the media go over WebRTC: the
       browser through our TURN server (time-limited credentials of the TURN REST scheme, code.stream_ice), the TURN server
       to the desktop's single UDP port (SELKIES_UDP_PORT). The desktop itself holds no TURN credentials. */
import type { StreamKind } from './streams.ts';

/** what a stream's tunnel opens inside the sandbox, and the WebSocket request the runner makes there */
export interface StreamEndpoint {
  readonly port: number;
  readonly path: string;
  /** the Origin the runner sends (KasmVNC refuses a WebSocket without one; Selkies takes none as a non-browser client) */
  readonly origin?: string;
}
export const STREAM_ENDPOINTS: Readonly<Record<StreamKind, StreamEndpoint>> = Object.freeze({
  kasmvnc: Object.freeze({ port: 6901, path: '/websockify', origin: 'http://127.0.0.1' }),
  selkies: Object.freeze({ port: 8080, path: '/api/webrtc/signaling' }),
});

/** a tunnel's command (Workspaces.tunnel): socat between its stdio and the port on the sandbox's loopback */
export const tunnelCommand = (port: number): readonly string[] => ['socat', 'STDIO', `TCP:127.0.0.1:${String(port)}`];

/** Selkies' one UDP port of ICE (its UDP mux): the only port of a desktop the TURN server may reach */
export const SELKIES_UDP_PORT = 59000;

/** the desktop image's main process, and the file it writes once both streamers answer */
export const DESKTOP_MAIN: readonly string[] = Object.freeze(['/usr/local/bin/noema-desktop']);
export const DESKTOP_READY = '/tmp/noema-desktop/ready';

/** what a one-time ticket opens: a workspace's terminal, or one of its streams */
export type TicketPurpose = 'terminal' | StreamKind;
export const TICKET_PURPOSES: readonly TicketPurpose[] = Object.freeze(['terminal', 'selkies', 'kasmvnc']);
export const isStreamKind = (v: unknown): v is StreamKind => v === 'selkies' || v === 'kasmvnc';

/** an ICE server as RTCPeerConnection takes it */
export interface IceServer {
  readonly urls: readonly string[];
  readonly username?: string;
  readonly credential?: string;
}

export const DESKTOP_LIM = Object.freeze({
  /** a browser's TURN credentials are good this long */
  iceMs: 10 * 60_000,
  /** streams one person may hold at once on one API (a page and a reconnect) */
  streamsPerPerson: 2,
  /** the test desktop of Test my connection closes this long after it opened */
  testMs: 10 * 60_000,
  /** what the browser sends on a stream keeps the desktop open (as typing keeps a terminal): counted once in this long */
  activityThrottleMs: 5_000,
});

/** the activity of Test my connection (a desktop that belongs to no task) */
export const STREAM_TEST_ACTIVITY = 'stream-connection-test';

/** TURN URLs as an administrator writes them: "turn:host:3478?transport=udp,turns:host:443?transport=tcp" → the list;
    anything that is not a turn:, turns: or stun: URL is left out */
export function turnUrls(setting: string | undefined): readonly string[] {
  return (setting ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^(?:turns?|stun):[A-Za-z0-9.[\]:-]+(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/.test(s));
}
