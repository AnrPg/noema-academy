/**
 * The WorkspaceRunner port over HTTP (docs/adr/072 "Phase 4b"): the API's calls to the runner's /v1/workspaces routes,
 * signed like /v1/run (signature.ts, over the path with its query). `runnerTerminal` opens the runner's terminal WebSocket
 * for the API's proxy: a signed upgrade request, the socket after the 101.
 * A runner that does not answer is runner.unavailable (retryable); its problem details come back as their NoemaError.
 * Time limits (reviews R5, R29): opening a workspace waits OPEN_TIMEOUT_MS, longer than the runner's own worst case (a pod
 * polled 90 s, then its ready check up to 30 s), so the API does not give up on a workspace the runner is still making; the
 * other calls CALL_TIMEOUT_MS; the WebSockets' upgrade is destroyed when the runner does not answer it in time (upgradeVia).
 * NOEMA_RUNNER_URL is an origin only (runnerOrigin, review R26).
 */
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Duplex } from 'node:stream';
import { NoemaError } from '../../kernel/errors.ts';
import { fromProblem } from '../../kernel/failure.ts';
import { err, ok, OK_VOID, type AsyncResult } from '../../kernel/result.ts';
import { WORKSPACE_IMAGES, WORKSPACE_LIM, probeMsOf, type WorkspaceSnapshot, type WorkspaceState } from '../../contracts/workspaces.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';
import { clientHandshake, upgradeVia } from '../websocket/websocket.ts';
import { SIGNATURE_HEADER, signRequest } from './signature.ts';
import { runnerOrigin } from './runner-http.ts';

/** the runner's worst case for a new workspace (kubernetes-workspaces: 90 s for the pod, 30 s for its ready check) and a margin */
export const OPEN_TIMEOUT_MS = 150_000;
/** state, close, the probe (its exec is bounded by WORKSPACE_LIM.probeMs on the runner) */
export const CALL_TIMEOUT_MS = 30_000;
/** a probe: the longest image probe (Blender's 30 s, probeMsOf) and a margin for the runner's side */
export const PROBE_TIMEOUT_MS = Math.max(...Object.values(WORKSPACE_IMAGES).map(probeMsOf)) + 5_000;
/** one file into a workspace (≤ 32 MB inside the cluster, then noema-put: WORKSPACE_LIM.uploadMs on the runner) and a margin */
export const UPLOAD_TIMEOUT_MS = WORKSPACE_LIM.uploadMs + 10_000;
/** the runner's answer to a terminal's upgrade (it answers at once: the shell comes after the 101) */
export const TERMINAL_UPGRADE_MS = 15_000;
/** the runner's answer to a stream's upgrade: its tunnel into the sandbox (15 s) and the handshake there (15 s) first */
export const STREAM_UPGRADE_MS = 45_000;

export interface WorkspacesHttpOptions {
  readonly url: string;
  readonly secret: string;
  readonly now: () => number;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** a workspace's start (default OPEN_TIMEOUT_MS; the other calls: at most CALL_TIMEOUT_MS) */
  readonly timeoutMs?: number;
}

const unavailable = (why: string, cause?: unknown): NoemaError =>
  new NoemaError('runner.unavailable', 'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.', {
    params: { language: 'workspace', detail: why },
    retryable: true,
    ...(cause !== undefined ? { cause } : {}),
  });

export function workspacesHttp(o: WorkspacesHttpOptions): WorkspaceRunner {
  const base = runnerOrigin(o.url);
  const f = o.fetch ?? ((u: string, init: RequestInit) => fetch(u, init));
  const openTimeout = o.timeoutMs ?? OPEN_TIMEOUT_MS;
  const callTimeout = Math.min(openTimeout, CALL_TIMEOUT_MS);
  async function call(method: string, path0: string, body?: unknown, timeout = callTimeout, signBytes = false): AsyncResult<unknown> {
    // n: a fresh value in every signed address, so the same call twice in one second is not taken for a replay
    const path = `${path0}${path0.includes('?') ? '&' : '?'}n=${randomBytes(12).toString('hex')}`;
    // raw bytes (an upload) go as they are; anything else as JSON
    const raw = body instanceof Uint8Array ? body : null;
    const text = raw ?? (body === undefined ? '' : JSON.stringify(body));
    let res: Response;
    try {
      res = await f(base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }),
          // an upload is signed with an empty body: the runner verifies it before reading the bytes, whose sha256 the signed
          // path names (review P6); signBytes: over its bytes, as a runner of the release before verifies it (review 2 Q5)
          [SIGNATURE_HEADER]: signRequest(o.secret, method, path, raw && !signBytes ? '' : text, o.now()),
        },
        ...(body === undefined ? {} : { body: raw ? (raw as Uint8Array<ArrayBuffer>) : (text as string) }),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      return err(unavailable(e instanceof Error ? e.message : 'no connection', e));
    }
    if (res.status === 204) return ok(null);
    const t = await res.text().catch(() => '');
    let parsed: unknown = null;
    try {
      parsed = t ? JSON.parse(t) : null;
    } catch {
      parsed = null;
    }
    const p = parsed as { code?: unknown } | null;
    if (res.ok) return ok(parsed);
    if (p && typeof p.code === 'string') return err(fromProblem(p as Parameters<typeof fromProblem>[0]));
    return err(unavailable(`HTTP ${String(res.status)}`));
  }
  const q = (owner: string): string => `?owner=${encodeURIComponent(owner)}`;
  return {
    async open(input) {
      const r = await call('POST', '/v1/workspaces', input, openTimeout);
      return r.ok ? ok((r.value as { workspace: WorkspaceState }).workspace) : r;
    },
    async state(id, owner) {
      const r = await call('GET', `/v1/workspaces/${encodeURIComponent(id)}${q(owner)}`);
      return r.ok ? ok((r.value as { workspace: WorkspaceState }).workspace) : r;
    },
    async close(id, owner) {
      const r = await call('DELETE', `/v1/workspaces/${encodeURIComponent(id)}${q(owner)}`);
      return r.ok ? OK_VOID : r;
    },
    async probe(id, owner, opts = {}) {
      const body = {
        ...(opts.targets ? { targets: opts.targets } : {}),
        ...(opts.parts ? { parts: opts.parts } : {}),
        ...(opts.hashFirst?.length ? { hashFirst: opts.hashFirst } : {}),
      };
      const r = await call(
        'POST',
        `/v1/workspaces/${encodeURIComponent(id)}/probe${q(owner)}`,
        Object.keys(body).length ? body : undefined,
        Math.min(openTimeout, PROBE_TIMEOUT_MS),
      );
      return r.ok ? ok((r.value as { snapshot: WorkspaceSnapshot }).snapshot) : r;
    },
    async upload(id, owner, file, o = {}) {
      const path = `/v1/workspaces/${encodeURIComponent(id)}/files${q(owner)}&path=${encodeURIComponent(file.path)}&sha256=${encodeURIComponent(file.sha256)}`;
      const left = o.timeoutMs !== undefined && o.timeoutMs > 0 ? o.timeoutMs : UPLOAD_TIMEOUT_MS;
      const budget = Math.min(openTimeout, UPLOAD_TIMEOUT_MS, left);
      const t0 = Date.now();
      const r = await call('PUT', path, file.bytes, budget);
      if (r.ok) return OK_VOID;
      // review 2 Q5, for one release: a runner of the release before verifies an upload over its bytes and refuses the
      // empty-body signature. Within what is left of the time, the upload is sent once more signed that way (the API is
      // deployed before the runner: cloud/runner/README.md "Deploy order"); remove once every runner verifies before reading
      const rest = budget - (Date.now() - t0);
      if (r.error.code !== 'runner.signature' || r.error.params['why'] !== 'bad signature' || rest <= 0) return r;
      const again = await call('PUT', path, file.bytes, rest, true);
      return again.ok ? OK_VOID : again;
    },
  };
}

/** the runner's terminal of a workspace, for the API's proxy: the socket after the 101, or the runner's refusal */
export type RunnerTerminal = (
  id: string,
  owner: string,
  size: { readonly cols: number; readonly rows: number },
) => Promise<
  | { readonly ok: true; readonly socket: Duplex; readonly head: Buffer }
  | { readonly ok: false; readonly status: number; readonly body: string }
>;

export function runnerTerminal(o: {
  readonly url: string;
  readonly secret: string;
  readonly now: () => number;
  readonly timeoutMs?: number;
}): RunnerTerminal {
  const base = new URL(runnerOrigin(o.url));
  const make = base.protocol === 'https:' ? httpsRequest : request;
  return async (id, owner, size) => {
    const path = `/v1/workspaces/${encodeURIComponent(id)}/terminal?owner=${encodeURIComponent(owner)}&cols=${String(size.cols)}&rows=${String(size.rows)}&n=${randomBytes(12).toString('hex')}`; // n: two connects in the same second sign differently (the replay cache)
    const r = await clientHandshake(
      upgradeVia(
        headers =>
          make({
            protocol: base.protocol,
            hostname: base.hostname.replace(/^\[|\]$/g, ''),
            port: base.port || (base.protocol === 'https:' ? 443 : 80),
            method: 'GET',
            path,
            headers: { ...headers, [SIGNATURE_HEADER]: signRequest(o.secret, 'GET', path, '', o.now()) },
            agent: false,
            timeout: o.timeoutMs ?? TERMINAL_UPGRADE_MS,
          }),
        { timeoutMs: o.timeoutMs ?? TERMINAL_UPGRADE_MS },
      ),
    );
    return 'socket' in r ? { ok: true, socket: r.socket, head: r.head } : { ok: false, status: r.status, body: r.body };
  };
}

/** a desktop's stream on the runner (phase 4c), for the API's proxy: the socket after the 101 and the sub-protocol chosen
    inside the desktop, or the runner's refusal */
export type RunnerStream = (
  id: string,
  owner: string,
  kind: 'selkies' | 'kasmvnc',
  protocols: readonly string[],
) => Promise<
  | { readonly ok: true; readonly socket: Duplex; readonly head: Buffer; readonly protocol: string | null }
  | { readonly ok: false; readonly status: number; readonly body: string }
>;

export function runnerStream(o: {
  readonly url: string;
  readonly secret: string;
  readonly now: () => number;
  readonly timeoutMs?: number;
}): RunnerStream {
  const base = new URL(runnerOrigin(o.url));
  const make = base.protocol === 'https:' ? httpsRequest : request;
  return async (id, owner, kind, protocols) => {
    // n: two connects in the same second sign differently (the replay cache)
    const path = `/v1/workspaces/${encodeURIComponent(id)}/stream/${kind}?owner=${encodeURIComponent(owner)}&n=${randomBytes(12).toString('hex')}`;
    const r = await clientHandshake(
      upgradeVia(
        headers =>
          make({
            protocol: base.protocol,
            hostname: base.hostname.replace(/^\[|\]$/g, ''),
            port: base.port || (base.protocol === 'https:' ? 443 : 80),
            method: 'GET',
            path,
            headers: { ...headers, [SIGNATURE_HEADER]: signRequest(o.secret, 'GET', path, '', o.now()) },
            agent: false,
            timeout: o.timeoutMs ?? STREAM_UPGRADE_MS,
          }),
        { timeoutMs: o.timeoutMs ?? STREAM_UPGRADE_MS },
      ),
      protocols.length ? { protocols } : {},
    );
    return 'socket' in r
      ? { ok: true, socket: r.socket, head: r.head, protocol: r.protocol }
      : { ok: false, status: r.status, body: r.body };
  };
}
