/**
 * noema-api on Node (docs/adr/029, docs/API_SERVER.md): `npm run api` (PORT, default 8787). A node:http server that hands
 * each request to createApi's fetch as a web Request, streams the Response back, and on SIGTERM stops taking requests,
 * lets those under way finish and flushes the telemetry (the Kubernetes rolling update gives it 30 s).
 * A WebSocket upgrade of GET /v1/workspaces/terminal is the terminal of a workspace (docs/adr/072 "Phase 4b",
 * src/composition/api-terminal.ts): its ticket taken, it is joined to the runner's terminal; any other upgrade is refused.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { createApi, type ApiEnv } from './api.ts';
import { terminalProxy } from './api-terminal.ts';
import { runnerStream, runnerTerminal } from '../adapters/runner-http/workspaces-http.ts';
import { streamProxy } from './api-stream.ts';
import { MIN_SECRET_CHARS } from '../adapters/runner-http/signature.ts';
import { PEER_HEADER } from '../interfaces/public-body.ts';
import { refuseUpgrade } from '../adapters/websocket/websocket.ts';

/** what all the headers of one request may take (Node's default is 16 KB): a tool check carries the learner's key in
    Noema-Tool-Credential, up to TOOL_CREDENTIAL_LIM.header (14.5 KB with every field at its largest: a delegated Entra
    token and an AWS SSO session token, review U18), beside a Supabase JWT in Authorization and the browser's own headers */
export const MAX_HEADER_BYTES = 32 * 1024;

/**
 * The web Request of a Node request, its body streamed, never buffered here: the HTTP API and the MCP endpoint count it as
 * it arrives and keep it once, against the operation's and the caller's limit (src/interfaces/body.ts). A body they
 * refuse (413, 503) is no longer read: `discard` stops the stream, and the answer closes the connection
 * (`closeUnread`), so a refused body is never read to its end (phase-3 review S1R3-11).
 */
export function toRequest(req: IncomingMessage, origin: string): { readonly request: Request; readonly discard: () => void } {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  // the client's address as the socket knows it, never as a caller claims it (src/interfaces/public-body.ts)
  headers.set(PEER_HEADER, req.socket.remoteAddress ?? 'unknown');
  const method = req.method ?? 'GET';
  const url = new URL(req.url ?? '/', origin);
  let open = true;
  const discard = (): void => {
    if (!open) return;
    open = false;
    // stop taking chunks: the socket stays paused until the answer is written (closeUnread)
    req.removeAllListeners('data');
    req.pause();
  };
  if (method === 'GET' || method === 'HEAD') return { request: new Request(url, { method, headers }), discard };
  const body = new ReadableStream<Uint8Array>(
    {
      start(c) {
        req.on('data', (b: Buffer) => {
          if (!open) return;
          c.enqueue(new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
          if ((c.desiredSize ?? 0) <= 0) req.pause();
        });
        req.once('end', () => {
          if (open) c.close();
          open = false;
        });
        req.once('error', e => {
          if (open) c.error(e);
          open = false;
        });
        req.pause();
      },
      pull() {
        if (open) req.resume();
      },
      cancel: discard,
    },
    { highWaterMark: 1 },
  );
  // a streamed body needs duplex 'half' (Fetch); the DOM types do not name it yet
  return { request: new Request(url, { method, headers, body, duplex: 'half' } as RequestInit), discard };
}

/** after an answer to a request whose body was not read to its end: how long, and how much more, it is read and thrown away */
export const UNREAD_GRACE: { readonly ms: number; readonly bytes: number } = { ms: 2000, bytes: 1 << 20 };

/**
 * An answer written before its request's body arrived whole (a 413, a 503 for a full budget, a 401 or 404 that never
 * read it) closes the connection: `Connection: close`, then what the client still sends is read and thrown away for a
 * short grace (UNREAD_GRACE: 2 s or 1 MiB), so the client reads the answer rather than a reset, and the socket is
 * destroyed, never kept reading for the whole requestTimeout.
 */
export function closeUnread(
  req: IncomingMessage,
  res: ServerResponse,
  grace: { readonly ms: number; readonly bytes: number } = UNREAD_GRACE,
): void {
  const socket = req.socket;
  res.setHeader('connection', 'close');
  let seen = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const destroy = (): void => {
    if (timer) clearTimeout(timer);
    socket.destroy();
  };
  // Node ends a "Connection: close" socket once the answer is written and destroys it at once; with unread bytes in its
  // buffer that is a reset, which may reach the client before the answer: this socket only half-closes, the grace ends it
  socket.destroySoon = (): void => {
    if (!socket.writableEnded) socket.end();
  };
  res.once('finish', () => {
    timer = setTimeout(destroy, grace.ms);
    timer.unref();
    req.on('data', (b: Buffer) => {
      seen += b.byteLength;
      if (seen > grace.bytes) destroy();
    });
    req.resume();
  });
  socket.once('close', () => {
    if (timer) clearTimeout(timer);
  });
}

/** a Response written to Node's response; a request whose body was not read to its end closes its connection */
export async function send(req: IncomingMessage, res: ServerResponse, r: Response): Promise<void> {
  res.statusCode = r.status;
  r.headers.forEach((v, k) => {
    res.setHeader(k, v);
  });
  const payload = r.body ? Buffer.from(await r.arrayBuffer()) : undefined;
  if (!req.complete) closeUnread(req, res);
  res.end(payload);
}

/** the Node request handler of an API's fetch: each request streamed in as a web Request, its Response written back */
export function nodeHandler(
  fetch: (req: Request) => Promise<Response>,
  origin: string,
  onError: (e: unknown) => void = () => undefined,
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const { request, discard } = toRequest(req, origin);
    fetch(request)
      .then(r => {
        // what the API did not read is no longer taken from the stream
        discard();
        return send(req, res, r);
      })
      .catch((e: unknown) => {
        onError(e);
        discard();
        if (!req.complete) closeUnread(req, res);
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/problem+json' });
        res.end(JSON.stringify({ type: 'about:blank', title: 'Internal error', status: 500, code: 'internal.unexpected' }));
      });
  };
}

/** NOEMA_DRAIN_MS: a whole number of ms from 0 to 120 000; anything else is 5000 (R2-S1-18: never NaN, never 1 ms). */
export function drainMs(value: string | undefined): number {
  const v = value?.trim() ?? '';
  const n = /^\d{1,6}$/.test(v) ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n <= 120_000 ? n : 5000;
}

export function startApi(env: ApiEnv & { readonly PORT?: string; readonly NOEMA_DRAIN_MS?: string }): { close(): Promise<void> } {
  const api = createApi(env);
  const port = Number(env.PORT ?? '8787');
  const origin = `http://localhost:${String(port)}`;
  const server = createServer(
    { maxHeaderSize: MAX_HEADER_BYTES },
    nodeHandler(
      req => api.fetch(req),
      origin,
      e => {
        api.tracer.log('error', 'noema.api.unhandled', { 'error.type': e instanceof Error ? e.name : 'unknown' });
      },
    ),
  );
  server.keepAliveTimeout = 65_000;
  // a 500 MiB body (the service's limit on a bulk operation, docs/adr/029) may take longer than Node's 300 s to arrive; a
  // refused one is not read for that long (closeUnread)
  server.requestTimeout = 600_000;
  // the terminals of workspaces: the browser's WebSocket joined to the runner's (docs/adr/072 "Phase 4b")
  const terminal = terminalProxy({
    tickets: api.tickets,
    connect:
      env.NOEMA_RUNNER_URL && env.NOEMA_RUNNER_SECRET && env.NOEMA_RUNNER_SECRET.length >= MIN_SECRET_CHARS
        ? runnerTerminal({ url: env.NOEMA_RUNNER_URL, secret: env.NOEMA_RUNNER_SECRET, now: Date.now })
        : null,
    origins: (env.NOEMA_API_ORIGINS ?? '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean),
    log: (event, attrs) => {
      api.tracer.log('warn', event, attrs);
    },
  });
  // the streams of desktops (docs/adr/072 "Phase 4c"): the same way, with a ticket of the stream's own kind
  const runnerSet = !!env.NOEMA_RUNNER_URL && !!env.NOEMA_RUNNER_SECRET && env.NOEMA_RUNNER_SECRET.length >= MIN_SECRET_CHARS;
  const streams = streamProxy({
    tickets: api.tickets,
    connect: runnerSet ? runnerStream({ url: env.NOEMA_RUNNER_URL ?? '', secret: env.NOEMA_RUNNER_SECRET ?? '', now: Date.now }) : null,
    origins: (env.NOEMA_API_ORIGINS ?? '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean),
    log: (event, attrs) => {
      api.tracer.log('warn', event, attrs);
    },
  });
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    // Node takes its own 'error' listener off an upgraded socket: a reset one must not throw in the process (review 2 S1)
    socket.on('error', () => {
      socket.destroy();
    });
    if (!terminal(req, socket, head) && !streams(req, socket, head)) refuseUpgrade(socket, 404, 'no such route', 'state.not_found');
  });
  // telemetry leaves at least every 10 s, however little traffic there is
  const ticker = setInterval(() => void api.tracer.flush(), 10_000);
  ticker.unref();
  server.listen(port);
  // SIGTERM: /readyz says 503 first, so the Service stops sending new requests, then the server closes (S1-24)
  const close = (): Promise<void> =>
    new Promise(done => {
      api.drain();
      setTimeout(done, drainMs(env.NOEMA_DRAIN_MS)).unref();
    }).then(
      () =>
        new Promise<void>(done => {
          clearInterval(ticker);
          server.close(() => {
            void api.tracer.flush().finally(done);
          });
          server.closeIdleConnections();
        }),
    );
  return { close };
}

// `node --experimental-strip-types src/composition/api-node.ts` starts it
if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const running = startApi(process.env);
  const stop = (): void => {
    void running.close().then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
