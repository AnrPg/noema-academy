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
import { refuseUpgrade } from '../adapters/websocket/websocket.ts';

const MAX_BODY = 1 << 20;
/** what all the headers of one request may take (Node's default is 16 KB): a tool check carries the learner's key in
    Noema-Tool-Credential, up to TOOL_CREDENTIAL_LIM.header (14.5 KB with every field at its largest: a delegated Entra
    token and an AWS SSO session token, review U18), beside a Supabase JWT in Authorization and the browser's own headers */
export const MAX_HEADER_BYTES = 32 * 1024;

/** The web Request of a Node request, or null when its body passes MAX_BODY (answered 413, never dispatched). */
async function toRequest(req: IncomingMessage, origin: string): Promise<Request | null> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const method = req.method ?? 'GET';
  let body: Uint8Array<ArrayBuffer> | null = null;
  if (method !== 'GET' && method !== 'HEAD') {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const b = chunk as Buffer;
      size += b.length;
      // a body too large (chunked, or lying about its length) is refused whole: no prefix of it reaches a handler. The
      // rest is read and thrown away rather than the stream destroyed, which would close the socket before the 413 is
      // written (the ingress caps how much a client can send)
      if (size <= MAX_BODY) chunks.push(b);
    }
    if (size > MAX_BODY) return null;
    body = new Uint8Array(Buffer.concat(chunks));
  }
  return new Request(new URL(req.url ?? '/', origin), { method, headers, ...(body ? { body } : {}) });
}

const tooLarge = (): Response =>
  new Response(
    JSON.stringify({ type: 'about:blank', title: 'input.invalid', status: 413, code: 'input.invalid', detail: 'body too large' }),
    { status: 413, headers: { 'content-type': 'application/problem+json', connection: 'close' } },
  );

async function send(res: ServerResponse, r: Response): Promise<void> {
  res.statusCode = r.status;
  r.headers.forEach((v, k) => {
    res.setHeader(k, v);
  });
  res.end(r.body ? Buffer.from(await r.arrayBuffer()) : undefined);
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
  const server = createServer({ maxHeaderSize: MAX_HEADER_BYTES }, (req, res) => {
    toRequest(req, origin)
      .then(r => (r ? api.fetch(r) : tooLarge()))
      .then(r => send(res, r))
      .catch((e: unknown) => {
        api.tracer.log('error', 'noema.api.unhandled', { 'error.type': e instanceof Error ? e.name : 'unknown' });
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/problem+json' });
        res.end(JSON.stringify({ type: 'about:blank', title: 'Internal error', status: 500, code: 'internal.unexpected' }));
      });
  });
  server.keepAliveTimeout = 65_000;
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
