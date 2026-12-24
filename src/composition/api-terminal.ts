/**
 * The terminal's WebSocket on the API (docs/adr/072 "Phase 4b"): GET /v1/workspaces/terminal?ticket=…&cols=…&rows=…,
 * upgraded by the Node server (src/composition/api-node.ts). A browser cannot put the learner's token on a WebSocket, so
 * the address carries the one-time ticket of code.open_workspace (30 s, bound to the person and the workspace). Then:
 *
 *   1. the Origin must be one of NOEMA_API_ORIGINS when that is set (a page of another site cannot use a ticket it stole);
 *   2. the ticket is checked (workspace.ticket 401 otherwise), the person may hold two terminals at once (429, and the ticket
 *      stays good), then the ticket is taken (once);
 *   3. the runner's terminal is opened first, signed (a closed workspace: 410 workspace.closed, before any 101), within 15 s
 *      (runnerTerminal: a runner that does not answer is 502 runner.unavailable); a browser that goes meanwhile frees its
 *      place at once;
 *   4. the browser gets its 101, and the two sockets are joined byte for byte: neither side negotiates an extension, the
 *      browser's frames are masked as a client's must be and the runner's are not, so frames pass through unchanged and the
 *      runner checks them (frame sizes, control messages).
 * Closing either side closes the other.
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WORKSPACE_LIM } from '../contracts/workspaces.ts';
import type { Tickets } from '../features/code-runner/application/ticket.ts';
import { TERMINAL_PATH } from '../features/code-runner/application/workspace-ops.ts';
import { acceptHandshake, isWebSocketHandshake, refuseUpgrade } from '../adapters/websocket/websocket.ts';
import type { RunnerTerminal } from '../adapters/runner-http/workspaces-http.ts';

/** what a browser may send before its 101 is kept up to this (it sends nothing; review 2 S1) */
export const EARLY_BYTES = 64 * 1024;

export interface TerminalProxyDeps {
  readonly tickets: Tickets | null;
  readonly connect: RunnerTerminal | null;
  /** NOEMA_API_ORIGINS: when not empty, the Origin of the WebSocket must be one of them */
  readonly origins: readonly string[];
  /** terminals one person may hold at once (default 2) */
  readonly perPerson?: number;
  readonly log?: (event: string, attrs: Record<string, string | number>) => void;
}

/** the Node server's upgrade handler; false when the path is not the terminal's (the caller refuses it) */
export function terminalProxy(d: TerminalProxyDeps): (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean {
  const open = new Map<string, number>();
  const most = Math.max(1, d.perPerson ?? 2);
  const log = d.log ?? ((): void => undefined);
  return (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://api');
    if (url.pathname !== TERMINAL_PATH) return false;
    // review 2 S1: Node takes its own 'error' listener off a socket it hands to 'upgrade'. Without one, a browser that
    // resets its connection (an RST) at any moment below, while the runner is asked, would throw in the whole process
    socket.on('error', () => {
      socket.destroy();
    });
    void (async () => {
      if (!isWebSocketHandshake(req)) {
        refuseUpgrade(socket, 400, 'a WebSocket handshake (version 13) was expected');
        return;
      }
      const origin = req.headers.origin;
      if (d.origins.length && !(typeof origin === 'string' && d.origins.includes(origin))) {
        refuseUpgrade(socket, 403, 'this origin may not open a terminal', 'auth.forbidden');
        return;
      }
      if (!d.tickets || !d.connect) {
        refuseUpgrade(socket, 503, 'Workspaces run on our code server, which cannot be reached right now.', 'runner.unavailable');
        return;
      }
      // the ticket is checked, the person's count, and only then the ticket is taken: a 429 leaves it good (review R18)
      const ticket = url.searchParams.get('ticket') ?? '';
      const checked = d.tickets.check(ticket);
      if (!checked.ok) {
        log('noema.api.terminal_refused', { why: String(checked.error.params['why'] ?? '') });
        refuseUpgrade(socket, 401, checked.error.message, 'workspace.ticket');
        return;
      }
      if ((open.get(checked.value.owner) ?? 0) >= most) {
        refuseUpgrade(socket, 429, 'two terminals are open already', 'rate.limited');
        return;
      }
      const taken = d.tickets.take(ticket);
      if (!taken.ok) {
        log('noema.api.terminal_refused', { why: String(taken.error.params['why'] ?? '') });
        if (taken.error.code === 'rate.limited') refuseUpgrade(socket, 429, taken.error.message, 'rate.limited');
        else refuseUpgrade(socket, 401, taken.error.message, 'workspace.ticket');
        return;
      }
      const { owner, workspace } = taken.value;
      const num = (k: string, lo: number, hi: number, dflt: number): number => {
        const v = Number(url.searchParams.get(k));
        return Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
      };
      const size = {
        cols: num('cols', WORKSPACE_LIM.minCols, WORKSPACE_LIM.maxCols, 80),
        rows: num('rows', WORKSPACE_LIM.minRows, WORKSPACE_LIM.maxRows, 24),
      };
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
      const r = await d.connect(workspace, owner, size).catch((e: unknown) => ({
        ok: false as const,
        status: 0,
        body: e instanceof Error ? e.message : 'no connection',
      }));
      if (!r.ok) {
        release();
        log('noema.api.terminal_runner', { status: r.status });
        if (r.status === 410) refuseUpgrade(socket, 410, 'this workspace has closed', 'workspace.closed');
        else refuseUpgrade(socket, 502, 'the code server did not open the terminal', 'runner.unavailable');
        return;
      }
      const runner = r.socket;
      if (socket.destroyed) {
        release();
        runner.destroy();
        return;
      }
      if (acceptHandshake(req, socket) === false) {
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
