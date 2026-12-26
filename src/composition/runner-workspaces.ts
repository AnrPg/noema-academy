/**
 * The runner's workspace routes (docs/adr/072 "Phase 4b"), every one signed by the API like POST /v1/run (the signature is
 * over the method, the path WITH its query, the time and the body's hash):
 *
 *   POST   /v1/workspaces                      {owner, activity, image, files?, cwd?, streams?, capMs?} → 200 {workspace}
 *                                              (made or reused; streams and capMs: a desktop's, phase 4c)
 *   GET    /v1/workspaces/{id}?owner=…         → 200 {workspace}; gone or not the owner's: 410 workspace.closed
 *   DELETE /v1/workspaces/{id}?owner=…         → 204 (also when it is gone)
 *   POST   /v1/workspaces/{id}/probe?owner=…   {targets?: {targets, queries?}, parts?, hashFirst?} → 200 {snapshot} (terminal@1's
 *                                              observation; phase 5: the published task's probe targets, the parts its checks
 *                                              read and the files hashed first; body ≤ MAX_PROBE_BODY)
 *   PUT    /v1/workspaces/{id}/files?owner=…&path=…&sha256=…   the raw bytes of one file (phase 5: a task's blob, ≤ 32 MB,
 *                                              at most MAX_UPLOADS read at once on this runner) → 204; signed with an EMPTY
 *                                              body and verified before the body is read (review P6: the signed path names the
 *                                              sha256); the sha256 is checked here and again by noema-put in the sandbox
 *   GET    /v1/workspaces/{id}/terminal?owner=…&cols=…&rows=…   upgraded to a WebSocket: binary frames are the terminal's
 *                                              bytes, text frames JSON control messages (resize, stay; state, closed)
 *   GET    /v1/workspaces/{id}/stream/{selkies|kasmvnc}?owner=…   (phase 4c) upgraded to a WebSocket that is the desktop's
 *                                              own streamer's: the runner opens a tunnel into the sandbox, makes the
 *                                              handshake there (the sub-protocols the caller offered, KasmVNC's Origin),
 *                                              answers the caller's with the protocol chosen inside, then joins the two byte
 *                                              for byte (frames pass unchanged: the caller's masked, the streamer's not)
 * The owner is a keyed hash of the person's id (the API's), so the runner never holds who the learner is.
 * Flow control (review R1): the joined stream pauses the side that writes when the other side's buffer is full, and resumes
 * it when that drains; a terminal's shell waits for a browser that is behind (the manager). So a learner whose browser does
 * not read costs the runner a socket's buffer, not memory without bound.
 * Bodies (review R27): the signature header's form and time are checked before a body is read, a body larger than the route
 * takes is refused unread (its Content-Length) or cut off (the socket is destroyed), never read to its end.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { NoemaError } from '../kernel/errors.ts';
import { toProblem } from '../kernel/failure.ts';
import { WORKSPACE_ID_RE, WORKSPACE_LIM, probeOptionsProblem, readClientMessage, type ProbeTargets } from '../contracts/workspaces.ts';
import type { TerminalSink, WorkspaceManager } from '../features/code-runner/application/workspaces.ts';
import {
  acceptHandshake,
  acceptUpgrade,
  handshakeOver,
  isWebSocketHandshake,
  offeredProtocols,
  refuseUpgrade,
  type WsMessage,
} from '../adapters/websocket/websocket.ts';
import { STREAM_ENDPOINTS, isStreamKind } from '../contracts/desktops.ts';
import { SIGNATURE_HEADER, signatureLooksFresh, verifyRequest, type ReplayCache } from '../adapters/runner-http/signature.ts';

export const WORKSPACES_PATH = '/v1/workspaces';
/** a workspace create body is the task's files (≤ 256 KB) and a little more */
export const MAX_WORKSPACE_BODY = 512 * 1024;
/** a probe's body: the task's probe targets (8 paths) and dissections (5 filters of 200 characters with their fields), the
    parts and the files hashed first (16 paths) */
export const MAX_PROBE_BODY = 16 * 1024;
/** one uploaded file (WORKSPACE_LIM.blobBytes), and how many the runner reads at once (each is held in memory until noema-put
    has it); past that: runner.busy, retryable */
export const MAX_UPLOAD_BODY = WORKSPACE_LIM.blobBytes;
export const MAX_UPLOADS = 4;
const ROUTE = /^\/v1\/workspaces(?:\/([a-z0-9]{20})(?:\/(probe|files|terminal|stream\/(?:selkies|kasmvnc)))?)?$/;

export interface WorkspaceRoutes {
  /** true when the request was a workspace route (answered here) */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void;
}

export function workspaceRoutes(o: {
  readonly manager: WorkspaceManager;
  readonly secret: string;
  readonly seen: ReplayCache;
  readonly now: () => number;
  readonly draining: () => boolean;
  readonly log: (level: 'info' | 'warn' | 'error', event: string, attrs?: Record<string, string | number | boolean>) => void;
}): WorkspaceRoutes {
  const send = (res: ServerResponse, status: number, body?: unknown, type = 'application/json'): void => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const problem = (res: ServerResponse, e: NoemaError): void => {
    const p = toProblem(e);
    send(res, p.status, p, 'application/problem+json');
  };
  const signed = (req: IncomingMessage, body: Buffer) => {
    const h = req.headers[SIGNATURE_HEADER];
    return verifyRequest(
      o.secret,
      Array.isArray(h) ? h[0] : h,
      { method: req.method ?? 'GET', path: req.url ?? '/', body },
      o.now(),
      o.seen,
    );
  };
  const limitOf = (req: IncomingMessage, sub: string | undefined): number =>
    sub === 'files' && req.method === 'PUT' ? MAX_UPLOAD_BODY : sub === 'probe' ? MAX_PROBE_BODY : MAX_WORKSPACE_BODY;
  let uploading = 0;
  const ownerOf = (url: URL): string => url.searchParams.get('owner') ?? '';

  async function answer(req: IncomingMessage, res: ServerResponse, m: RegExpExecArray, url: URL): Promise<void> {
    // not the API's (no signature of a fresh time): refused before its body is read
    const h = req.headers[SIGNATURE_HEADER];
    const early = signatureLooksFresh(Array.isArray(h) ? h[0] : h, o.now());
    if (!early.ok) {
      o.log('warn', 'noema.runner.refused', { why: String(early.error.params['why'] ?? '') });
      refuseUnread(req, res, early.error);
      return;
    }
    const upload = m[2] === 'files' && req.method === 'PUT';
    // an upload is signed over its method and path with an empty body (the path names the bytes' sha256, which the manager
    // and noema-put check): it is verified whole before its body is read or a slot is taken (review P6), so a caller without
    // the secret never holds an upload slot nor the runner's memory
    if (upload) {
      const v = signed(req, Buffer.alloc(0));
      if (!v.ok) {
        o.log('warn', 'noema.runner.refused', { why: String(v.error.params['why'] ?? '') });
        refuseUnread(req, res, v.error);
        return;
      }
    }
    if (upload && uploading >= MAX_UPLOADS) {
      refuseUnread(
        req,
        res,
        new NoemaError('runner.busy', 'the runner is taking other files: try again in a moment', {
          retryable: true,
          params: { retryAfterMs: 2000 },
        }),
      );
      return;
    }
    if (upload) uploading++;
    try {
      await answerBody(req, res, m, url, upload);
    } finally {
      if (upload) uploading--;
    }
  }

  async function answerBody(req: IncomingMessage, res: ServerResponse, m: RegExpExecArray, url: URL, verified: boolean): Promise<void> {
    const body = await readBounded(req, limitOf(req, m[2]));
    if (!body) {
      refuseUnread(req, res, new NoemaError('input.invalid', 'body too large', { params: { path: '/' }, status: 413 }));
      return;
    }
    const s = verified ? { ok: true as const } : signed(req, body);
    if (!s.ok) {
      o.log('warn', 'noema.runner.refused', { why: String(s.error.params['why'] ?? '') });
      problem(res, s.error);
      return;
    }
    const id = m[1];
    const sub = m[2];
    if (!id && req.method === 'POST') {
      if (o.draining()) {
        problem(res, new NoemaError('runner.busy', 'the runner is stopping: try again', { retryable: true }));
        return;
      }
      let input: {
        owner?: unknown;
        activity?: unknown;
        image?: unknown;
        files?: unknown;
        cwd?: unknown;
        streams?: unknown;
        capMs?: unknown;
        open?: unknown;
        uploads?: unknown;
      };
      try {
        input = JSON.parse(body.toString('utf8')) as typeof input;
      } catch {
        problem(res, new NoemaError('input.invalid', 'the body is not JSON', { params: { path: '/' } }));
        return;
      }
      const r = await o.manager.open({
        owner: typeof input.owner === 'string' ? input.owner : '',
        activity: typeof input.activity === 'string' ? input.activity : '',
        image: typeof input.image === 'string' ? input.image : '',
        ...(input.files && typeof input.files === 'object' ? { files: input.files as Record<string, string> } : {}),
        ...(typeof input.cwd === 'string' ? { cwd: input.cwd } : {}),
        ...(Array.isArray(input.streams) ? { streams: input.streams.filter(isStreamKind) } : {}),
        ...(typeof input.capMs === 'number' && Number.isInteger(input.capMs) && input.capMs > 0 ? { capMs: input.capMs } : {}),
        ...(typeof input.open === 'string' ? { open: input.open } : {}),
        ...(typeof input.uploads === 'number' ? { uploads: input.uploads } : {}),
      });
      if (!r.ok) {
        // the backend's own words stay here, in the log: the API and the learner get a fixed text (review R14)
        o.log(r.error.code === 'sandbox.failed' ? 'error' : 'info', 'noema.runner.workspace_failed', {
          'error.code': r.error.code,
          message: r.error.message.slice(0, 300),
        });
        problem(res, r.error);
        return;
      }
      o.log('info', 'noema.runner.workspace', { image: r.value.image, open: o.manager.load().open });
      send(res, 200, { workspace: r.value });
      return;
    }
    if (!id) {
      problem(res, new NoemaError('state.not_found', 'no such route', { status: 404 }));
      return;
    }
    const owner = ownerOf(url);
    if (!sub && req.method === 'GET') {
      const r = o.manager.state(id, owner);
      if (r.ok) send(res, 200, { workspace: r.value });
      else problem(res, r.error);
      return;
    }
    if (!sub && req.method === 'DELETE') {
      await o.manager.close(id, owner);
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (sub === 'probe' && req.method === 'POST') {
      // the published task's probe targets (the manager checks them again: probeTargetsProblem, wiresharkQueriesProblem)
      let targets: ProbeTargets | undefined;
      let more: { parts?: readonly string[]; hashFirst?: readonly string[] } = {};
      if (body.length) {
        let input: { targets?: { targets?: unknown; queries?: unknown } | null; parts?: unknown; hashFirst?: unknown } | null;
        try {
          input = JSON.parse(body.toString('utf8')) as typeof input;
        } catch {
          problem(res, new NoemaError('input.invalid', 'the body is not JSON', { params: { path: '/' } }));
          return;
        }
        const t = input?.targets;
        if (t !== undefined) {
          if (!t || typeof t !== 'object' || !Array.isArray(t.targets) || !t.targets.every(x => typeof x === 'string')) {
            problem(res, new NoemaError('input.invalid', 'targets is {targets: [path…], queries?}', { params: { path: '/targets' } }));
            return;
          }
          targets = {
            targets: t.targets,
            ...(t.queries !== undefined ? { queries: t.queries as NonNullable<ProbeTargets['queries']> } : {}),
          };
        }
        // the parts the checks read and the files hashed first (the manager checks them: probeOptionsProblem)
        const opt = { parts: input?.parts, hashFirst: input?.hashFirst };
        const why = probeOptionsProblem(opt);
        if (why) {
          problem(res, new NoemaError('input.invalid', why, { params: { path: '/parts' } }));
          return;
        }
        more = {
          ...(Array.isArray(opt.parts) ? { parts: opt.parts as string[] } : {}),
          ...(Array.isArray(opt.hashFirst) ? { hashFirst: opt.hashFirst as string[] } : {}),
        };
      }
      const r = await o.manager.probe(id, owner, { ...(targets ? { targets } : {}), ...more });
      if (r.ok) send(res, 200, { snapshot: r.value });
      else {
        if (r.error.code === 'workspace.probe')
          o.log('warn', 'noema.runner.probe_refused', { reason: String(r.error.params['reason'] ?? '') });
        problem(res, r.error);
      }
      return;
    }
    if (sub === 'files' && req.method === 'PUT') {
      const path = url.searchParams.get('path') ?? '';
      const sha256 = url.searchParams.get('sha256') ?? '';
      const r = await o.manager.upload(id, owner, { path, sha256, bytes: new Uint8Array(body.buffer, body.byteOffset, body.length) });
      if (r.ok) {
        res.writeHead(204, { 'cache-control': 'no-store' });
        res.end();
      } else {
        o.log(r.error.code === 'sandbox.failed' ? 'error' : 'info', 'noema.runner.upload_failed', {
          'error.code': r.error.code,
          message: r.error.message.slice(0, 300),
        });
        problem(res, r.error);
      }
      return;
    }
    problem(res, new NoemaError('state.not_found', 'no such route', { status: 404 }));
  }

  /** a desktop's stream: the tunnel, the handshake inside, then the caller's 101 and the two joined */
  function stream(req: IncomingMessage, socket: Duplex, head: Buffer, id: string, kind: string, url: URL): void {
    if (!isStreamKind(kind) || !WORKSPACE_ID_RE.test(id) || !isWebSocketHandshake(req)) {
      refuseUpgrade(socket, 400, 'a WebSocket handshake of a stream (selkies, kasmvnc) was expected');
      return;
    }
    const s = signed(req, Buffer.alloc(0));
    if (!s.ok) {
      o.log('warn', 'noema.runner.refused', { why: String(s.error.params['why'] ?? '') });
      refuseUpgrade(socket, 401, s.error.message, 'runner.signature');
      return;
    }
    socket.on('error', () => {
      socket.destroy();
    });
    void (async () => {
      const t = await o.manager.stream(id, ownerOf(url), kind);
      if (!t.ok) {
        const st = t.error.code === 'workspace.closed' ? 410 : t.error.code === 'input.invalid' ? 400 : 502;
        refuseUpgrade(socket, st, t.error.message, t.error.code);
        return;
      }
      const tunnel = t.value;
      const ep = STREAM_ENDPOINTS[kind];
      const offered = offeredProtocols(req);
      const inside = await handshakeOver(tunnel, {
        path: ep.path,
        ...(ep.origin ? { origin: ep.origin } : {}),
        ...(offered.length ? { protocols: offered } : {}),
      });
      if (!inside.ok || socket.destroyed) {
        tunnel.close();
        if (!inside.ok) o.log('warn', 'noema.runner.stream_failed', { kind, status: inside.status });
        refuseUpgrade(socket, 502, 'the desktop’s stream did not answer', 'sandbox.failed');
        return;
      }
      if (acceptHandshake(req, socket, inside.protocol ? [inside.protocol] : []) === false) {
        tunnel.close();
        return;
      }
      o.log('info', 'noema.runner.stream', { kind });
      if (inside.head.length) socket.write(inside.head);
      if (head.length) tunnel.write(head);
      // each side is paused while the other cannot take more (the browser behind: the streamer waits; the streamer behind:
      // the browser's bytes wait in the kernel's buffers)
      tunnel.onData(b => {
        if (!socket.destroyed && !socket.write(b)) tunnel.pause();
      });
      socket.on('drain', () => {
        tunnel.resume();
      });
      socket.on('data', (c: Buffer) => {
        if (!tunnel.write(c)) socket.pause();
      });
      tunnel.onDrain(() => {
        socket.resume();
      });
      let closed = false;
      const done = (): void => {
        if (closed) return;
        closed = true;
        tunnel.close();
        socket.destroy();
      };
      tunnel.onEnd(done);
      socket.on('close', done);
      socket.on('end', done);
    })().catch(() => {
      socket.destroy();
    });
  }

  return {
    handle(req, res) {
      const url = new URL(req.url ?? '/', 'http://runner');
      const m = ROUTE.exec(url.pathname);
      if (!m || m[2] === 'terminal' || m[2]?.startsWith('stream/')) return false;
      answer(req, res, m, url).catch((e: unknown) => {
        const ne = NoemaError.from(e);
        o.log('error', 'noema.runner.unhandled', { 'error.code': ne.code });
        if (!res.headersSent) problem(res, ne);
        else res.end();
      });
      return true;
    },

    upgrade(req, socket, head) {
      const url = new URL(req.url ?? '/', 'http://runner');
      const m = ROUTE.exec(url.pathname);
      const id = m?.[1];
      if (m && id && m[2]?.startsWith('stream/')) {
        stream(req, socket, head, id, m[2].slice('stream/'.length), url);
        return;
      }
      if (!m || m[2] !== 'terminal' || !id || !WORKSPACE_ID_RE.test(id)) {
        refuseUpgrade(socket, 404, 'no such route', 'state.not_found');
        return;
      }
      const s = signed(req, Buffer.alloc(0));
      if (!s.ok) {
        o.log('warn', 'noema.runner.refused', { why: String(s.error.params['why'] ?? '') });
        refuseUpgrade(socket, 401, s.error.message, 'runner.signature');
        return;
      }
      const owner = ownerOf(url);
      const st = o.manager.state(id, owner);
      if (!st.ok) {
        refuseUpgrade(socket, 410, 'this workspace has closed', 'workspace.closed');
        return;
      }
      const num = (k: string, lo: number, hi: number, d: number): number => {
        const v = Number(url.searchParams.get(k));
        return Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d;
      };
      const size = {
        cols: num('cols', WORKSPACE_LIM.minCols, WORKSPACE_LIM.maxCols, 80),
        rows: num('rows', WORKSPACE_LIM.minRows, WORKSPACE_LIM.maxRows, 24),
      };
      const up = acceptUpgrade(req, socket, head, { maxBytes: WORKSPACE_LIM.frameBytes });
      if (!up) return;
      const { conn } = up;
      // what comes before the shell is there waits for it
      let sink: TerminalSink | null = null;
      const early: WsMessage[] = [];
      let gone = false;
      const take = (msg: WsMessage): void => {
        if (!sink) {
          if (early.length < 256) early.push(msg);
          return;
        }
        if (msg.kind === 'binary') sink.input(new Uint8Array(msg.bytes));
        else {
          const c = readClientMessage(msg.text);
          if (c) sink.message(c);
        }
      };
      conn.onMessage(take);
      conn.onClose(() => {
        gone = true;
        sink?.gone();
      });
      void o.manager
        .connect(
          id,
          owner,
          {
            sendBytes: b => conn.sendBinary(b),
            onDrain: l => {
              conn.onDrain(l);
            },
            sendMessage: msg => {
              conn.sendText(JSON.stringify(msg));
            },
            close: (code, reason) => {
              conn.close(code, reason);
            },
            // the shell's TTY takes no more input: the browser's socket is read no more until it drains (review 2 S2)
            pause: () => {
              conn.pause();
            },
            resume: () => {
              conn.resume();
            },
          },
          size,
        )
        .then(r => {
          if (!r.ok) {
            conn.sendText(JSON.stringify({ t: 'closed', why: 'failed' }));
            conn.close(4000, r.error.code);
            return;
          }
          sink = r.value;
          if (gone) {
            sink.gone();
            return;
          }
          for (const msg of early.splice(0)) take(msg);
        });
    },
  };
}

/** a body of at most `max` bytes, or null: one that says it is larger is not read at all, one that grows past it stops
    being read (the caller answers and the socket is destroyed) */
export function readBounded(req: IncomingMessage, max: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const said = Number(req.headers['content-length'] ?? '0');
    if (Number.isFinite(said) && said > max) {
      resolve(null);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on('data', (c: Buffer) => {
      if (done) return;
      size += c.length;
      if (size > max) {
        done = true;
        req.pause();
        resolve(null);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks, size));
    });
    req.on('error', e => {
      if (done) return;
      done = true;
      reject(e);
    });
  });
}

/** the refusal of a request whose body is not read (to its end): the answer, then the connection is closed */
export function refuseUnread(req: IncomingMessage, res: ServerResponse, e: NoemaError): void {
  const p = toProblem(e);
  res.writeHead(p.status, { 'content-type': 'application/problem+json', 'cache-control': 'no-store', connection: 'close' });
  res.end(JSON.stringify(p), () => {
    req.socket.destroy();
  });
  // a peer that does not read the answer either is not waited for
  setTimeout(() => {
    req.socket.destroy();
  }, 5000).unref();
}
