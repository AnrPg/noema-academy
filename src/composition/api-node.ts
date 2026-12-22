/**
 * noema-api on Node (docs/adr/029, docs/API_SERVER.md): `npm run api` (PORT, default 8787). A node:http server that hands
 * each request to createApi's fetch as a web Request, streams the Response back, and on SIGTERM stops taking requests,
 * lets those under way finish and flushes the telemetry (the Kubernetes rolling update gives it 30 s).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createApi, type ApiEnv } from './api.ts';

const MAX_BODY = 1 << 20;

async function toRequest(req: IncomingMessage, origin: string): Promise<Request> {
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
      // the API answers 413 from the declared length; a body that lies about it is cut here
      if (size > MAX_BODY + 1) break;
      chunks.push(b);
    }
    body = new Uint8Array(Buffer.concat(chunks));
  }
  return new Request(new URL(req.url ?? '/', origin), { method, headers, ...(body ? { body } : {}) });
}

async function send(res: ServerResponse, r: Response): Promise<void> {
  res.statusCode = r.status;
  r.headers.forEach((v, k) => {
    res.setHeader(k, v);
  });
  res.end(r.body ? Buffer.from(await r.arrayBuffer()) : undefined);
}

export function startApi(env: ApiEnv & { readonly PORT?: string }): { close(): Promise<void> } {
  const api = createApi(env);
  const port = Number(env.PORT ?? '8787');
  const origin = `http://localhost:${String(port)}`;
  const server = createServer((req, res) => {
    toRequest(req, origin)
      .then(r => api.fetch(r))
      .then(r => send(res, r))
      .catch((e: unknown) => {
        api.tracer.log('error', 'noema.api.unhandled', { 'error.type': e instanceof Error ? e.name : 'unknown' });
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/problem+json' });
        res.end(JSON.stringify({ type: 'about:blank', title: 'Internal error', status: 500, code: 'internal.unexpected' }));
      });
  });
  server.keepAliveTimeout = 65_000;
  server.listen(port);
  const close = (): Promise<void> =>
    new Promise(done => {
      server.close(() => {
        void api.tracer.flush().finally(done);
      });
      server.closeIdleConnections();
    });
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
