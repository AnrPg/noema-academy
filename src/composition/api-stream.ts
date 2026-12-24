/**
 * The streams of desktops on the API (docs/adr/072 "Phase 4c: streamed programs"): GET /v1/workspaces/stream/{selkies|
 * kasmvnc}?ticket=…, upgraded by the Node server (src/composition/api-node.ts). The one-time ticket of code.stream_ticket
 * (30 s, bound to the person, the workspace and the stream's kind) is in the address, as the terminal's is. Then:
 *
 *   1. the Origin must be one of NOEMA_API_ORIGINS when that is set;
 *   2. the ticket is checked for this kind (workspace.ticket 401 otherwise: a terminal's ticket or another kind's opens
 *      nothing here), the person may hold DESKTOP_LIM.streamsPerPerson streams at once (429, the ticket stays good), then
 *      the ticket is taken; a browser that goes while the runner is asked frees its place at once;
 *   3. the runner's stream is opened first, signed, with the sub-protocols the browser offered (KasmVNC's client offers
 *      "binary"): a closed workspace is 410 workspace.closed before any 101;
 *   4. the browser gets its 101 with the sub-protocol the desktop's streamer chose, and the two sockets are joined byte for
 *      byte (no extension on either side; the browser's frames stay masked, the streamer's unmasked).
 * The media of Selkies do not come this way: they go over WebRTC through the TURN server (code.stream_ice).
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { DESKTOP_LIM, isStreamKind } from '../contracts/desktops.ts';
import type { Tickets } from '../features/code-runner/application/ticket.ts';
import { STREAM_PATH } from '../features/code-runner/application/workspace-ops.ts';
import { acceptHandshake, isWebSocketHandshake, offeredProtocols, refuseUpgrade } from '../adapters/websocket/websocket.ts';
import type { RunnerStream } from '../adapters/runner-http/workspaces-http.ts';
import { EARLY_BYTES } from './api-terminal.ts';

export interface StreamProxyDeps {
  readonly tickets: Tickets | null;
  readonly connect: RunnerStream | null;
  /** NOEMA_API_ORIGINS: when not empty, the Origin of the WebSocket must be one of them */
  readonly origins: readonly string[];
  readonly perPerson?: number;
  readonly log?: (event: string, attrs: Record<string, string | number>) => void;
}

const ROUTE = new RegExp(`^${STREAM_PATH}/([a-z]+)$`);

/** the Node server's upgrade handler; false when the path is not a stream's (the caller tries the next) */
export function streamProxy(d: StreamProxyDeps): (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean {
  const open = new Map<string, number>();
  const most = Math.max(1, d.perPerson ?? DESKTOP_LIM.streamsPerPerson);
  const log = d.log ?? ((): void => undefined);
  return (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://api');
    const m = ROUTE.exec(url.pathname);
    if (!m) return false;
    const kind = m[1];
    // review 2 S1: Node takes its own 'error' listener off a socket it hands to 'upgrade'. Without one, a browser that
    // resets its connection (an RST) at any moment below, while the runner is asked, would throw in the whole process
    socket.on('error', () => {
      socket.destroy();
    });
    void (async () => {
      if (!isStreamKind(kind)) {
        refuseUpgrade(socket, 404, 'no such stream (selkies, kasmvnc)', 'state.not_found');
        return;
      }
      if (!isWebSocketHandshake(req)) {
        refuseUpgrade(socket, 400, 'a WebSocket handshake (version 13) was expected');
        return;
      }
      const origin = req.headers.origin;
      if (d.origins.length && !(typeof origin === 'string' && d.origins.includes(origin))) {
        refuseUpgrade(socket, 403, 'this origin may not open a stream', 'auth.forbidden');
        return;
      }
      if (!d.tickets || !d.connect) {
        refuseUpgrade(socket, 503, 'Programs run on our code server, which cannot be reached right now.', 'runner.unavailable');
        return;
      }
      // the ticket is checked, the person's count, and only then the ticket is taken: a 429 leaves it good (review R18)
      const ticket = url.searchParams.get('ticket') ?? '';
      const checked = d.tickets.check(ticket, kind);
      if (!checked.ok) {
        log('noema.api.stream_refused', { why: String(checked.error.params['why'] ?? '') });
        refuseUpgrade(socket, 401, checked.error.message, 'workspace.ticket');
        return;
      }
      if ((open.get(checked.value.owner) ?? 0) >= most) {
        refuseUpgrade(socket, 429, 'two streams are open already', 'rate.limited');
        return;
      }
      const taken = d.tickets.take(ticket, kind);
      if (!taken.ok) {
        log('noema.api.stream_refused', { why: String(taken.error.params['why'] ?? '') });
        if (taken.error.code === 'rate.limited') refuseUpgrade(socket, 429, taken.error.message, 'rate.limited');
        else refuseUpgrade(socket, 401, taken.error.message, 'workspace.ticket');
        return;
      }
      const { owner, workspace } = taken.value;
      open.set(owner, (open.get(owner) ?? 0) + 1);
      let counted = true;
      const release = (): void => {
        if (!counted) return;
        counted = false;
        const n = (open.get(owner) ?? 1) - 1;
        if (n > 0) open.set(owner, n);
        else open.delete(owner);
      };
      // a browser that goes while the runner is asked frees its place at once (review R5). The socket of an upgrade is
      // half-open and not read: it is read now (a browser sends nothing before its 101; what comes is kept for the runner,
      // at most EARLY_BYTES of it: past that the socket is destroyed, review 2 S1)
      const gone = (): void => {
        release();
        socket.destroy();
      };
      const early: Buffer[] = [];
      let earlyBytes = 0;
      const keep = (c: Buffer): void => {
        earlyBytes += c.length;
        if (earlyBytes > EARLY_BYTES) {
          early.length = 0;
          gone();
          return;
        }
        early.push(c);
      };
      socket.on('data', keep);
      socket.once('end', gone);
      socket.once('close', release);
      const r = await d.connect(workspace, owner, kind, offeredProtocols(req)).catch((e: unknown) => ({
        ok: false as const,
        status: 0,
        body: e instanceof Error ? e.message : 'no connection',
      }));
      if (!r.ok) {
        release();
        log('noema.api.stream_runner', { status: r.status, kind });
        if (r.status === 410) refuseUpgrade(socket, 410, 'this workspace has closed', 'workspace.closed');
        else if (r.status === 400) refuseUpgrade(socket, 400, 'this workspace serves no such stream', 'input.invalid');
        else refuseUpgrade(socket, 502, 'the code server did not open the stream', 'runner.unavailable');
        return;
      }
      const runner = r.socket;
      if (socket.destroyed || acceptHandshake(req, socket, r.protocol ? [r.protocol] : []) === false) {
        release();
        runner.destroy();
        return;
      }
      socket.off('data', keep);
      socket.off('end', gone);
      if (head.length) runner.write(head);
      for (const c of early) runner.write(c);
      if (r.head.length) socket.write(r.head);
      socket.pipe(runner);
      runner.pipe(socket);
      const done = (): void => {
        release();
        socket.destroy();
        runner.destroy();
      };
      for (const s of [socket, runner]) {
        s.on('close', done);
        s.on('error', done);
      }
    })().catch(() => {
      socket.destroy();
    });
    return true;
  };
}
