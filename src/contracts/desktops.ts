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
  /** a browser's TURN credentials are good until the desktop's closesAt and this much longer (review R4/R8: coturn checks the
      username's time on every Refresh and CreatePermission, so they must outlive the stream; and one username per desktop
      makes coturn's user-quota count per person) */
  iceMarginMs: 10 * 60_000,
  /** and never longer than this from the moment they are minted (a desktop's 2 hours and the margin) */
  iceMaxMs: 2 * 60 * 60_000 + 10 * 60_000,
  /** streams one person may hold at once on one API (a page and a reconnect) */
  streamsPerPerson: 2,
  /** the test desktop of Test my connection closes this long after it opened at the latest (review R11: a test takes
      seconds; the runner's start is not inside the browser's 8 s per kind, code.stream_test answers once it is up) */
  testMs: 3 * 60_000,
  /** and this long after its last stream went away, once it had one (the browser's test is over) */
  testGraceMs: 20_000,
  /** the test desktop is lighter than a task's (review R11): what a test pattern and the two streamers need, and it is not
      counted in the person's rate of new workspaces (code.stream_test has a bucket of its own) */
  testCpus: 1,
  testMemoryMb: 1024,
  testHomeMb: 64,
  /** what the browser sends on a stream keeps the desktop open (as typing keeps a terminal): counted once in this long */
  activityThrottleMs: 5_000,
});

/** which desktops the API opens (NOEMA_RUNNER_DESKTOPS, review R7): a desktop is 2 CPUs and 2 GB with a shell, so by
    default only for a task of a published pack the API reads itself (`published`); `all` also for a local pack's task (the
    API cannot check it: only the person's caps bound it); `off` none, Test my connection included. Terminal workspaces are
    not affected */
export type DesktopPolicy = 'off' | 'published' | 'all';
export const desktopPolicy = (setting: string | undefined): DesktopPolicy =>
  setting === 'off' || setting === 'all' ? setting : 'published';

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
