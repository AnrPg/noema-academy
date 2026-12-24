/**
 * The WorkspaceRunner port over HTTP (docs/adr/072 "Phase 4b"): the API's calls to the runner's /v1/workspaces routes,
 * signed like /v1/run (signature.ts, over the path with its query). `runnerTerminal` opens the runner's terminal WebSocket
 * for the API's proxy: a signed upgrade request, the socket after the 101.
 * A runner that does not answer is runner.unavailable (retryable); its problem details come back as their NoemaError.
 */
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Duplex } from 'node:stream';
import { NoemaError } from '../../kernel/errors.ts';
import { fromProblem } from '../../kernel/failure.ts';
import { err, ok, OK_VOID, type AsyncResult } from '../../kernel/result.ts';
import type { WorkspaceSnapshot, WorkspaceState } from '../../contracts/workspaces.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';
import { clientHandshake, upgradeVia } from '../websocket/websocket.ts';
import { SIGNATURE_HEADER, signRequest } from './signature.ts';

export interface WorkspacesHttpOptions {
  readonly url: string;
  readonly secret: string;
  readonly now: () => number;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** a workspace's start (the image is pulled ahead) and a probe (default 90 s) */
  readonly timeoutMs?: number;
}

const unavailable = (why: string, cause?: unknown): NoemaError =>
  new NoemaError('runner.unavailable', 'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.', {
    params: { language: 'bash', detail: why },
    retryable: true,
    ...(cause !== undefined ? { cause } : {}),
  });

export function workspacesHttp(o: WorkspacesHttpOptions): WorkspaceRunner {
  const base = o.url.replace(/\/+$/, '');
  const f = o.fetch ?? ((u: string, init: RequestInit) => fetch(u, init));
  const timeout = o.timeoutMs ?? 90_000;
  async function call(method: string, path0: string, body?: unknown): AsyncResult<unknown> {
    // n: a fresh value in every signed address, so the same call twice in one second is not taken for a replay
    const path = `${path0}${path0.includes('?') ? '&' : '?'}n=${randomBytes(12).toString('hex')}`;
    const text = body === undefined ? '' : JSON.stringify(body);
    let res: Response;
    try {
      res = await f(base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          [SIGNATURE_HEADER]: signRequest(o.secret, method, path, text, o.now()),
        },
        ...(body === undefined ? {} : { body: text }),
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
      const r = await call('POST', '/v1/workspaces', input);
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
    async probe(id, owner) {
      const r = await call('POST', `/v1/workspaces/${encodeURIComponent(id)}/probe${q(owner)}`);
      return r.ok ? ok((r.value as { snapshot: WorkspaceSnapshot }).snapshot) : r;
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

export function runnerTerminal(o: { readonly url: string; readonly secret: string; readonly now: () => number }): RunnerTerminal {
  const base = new URL(o.url);
  const make = base.protocol === 'https:' ? httpsRequest : request;
  return async (id, owner, size) => {
    const path = `${base.pathname.replace(/\/+$/, '')}/v1/workspaces/${encodeURIComponent(id)}/terminal?owner=${encodeURIComponent(owner)}&cols=${String(size.cols)}&rows=${String(size.rows)}&n=${randomBytes(12).toString('hex')}`; // n: two connects in the same second sign differently (the replay cache)
    const r = await clientHandshake(
      upgradeVia(headers =>
        make({
          protocol: base.protocol,
          hostname: base.hostname.replace(/^\[|\]$/g, ''),
          port: base.port || (base.protocol === 'https:' ? 443 : 80),
          method: 'GET',
          path,
          headers: { ...headers, [SIGNATURE_HEADER]: signRequest(o.secret, 'GET', path, '', o.now()) },
          agent: false,
          timeout: 15_000,
        }),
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

export function runnerStream(o: { readonly url: string; readonly secret: string; readonly now: () => number }): RunnerStream {
  const base = new URL(o.url);
  const make = base.protocol === 'https:' ? httpsRequest : request;
  return async (id, owner, kind, protocols) => {
    // n: two connects in the same second sign differently (the replay cache)
    const path = `${base.pathname.replace(/\/+$/, '')}/v1/workspaces/${encodeURIComponent(id)}/stream/${kind}?owner=${encodeURIComponent(owner)}&n=${randomBytes(12).toString('hex')}`;
    const r = await clientHandshake(
      upgradeVia(headers =>
        make({
          protocol: base.protocol,
          hostname: base.hostname.replace(/^\[|\]$/g, ''),
          port: base.port || (base.protocol === 'https:' ? 443 : 80),
          method: 'GET',
          path,
          headers: { ...headers, [SIGNATURE_HEADER]: signRequest(o.secret, 'GET', path, '', o.now()) },
          agent: false,
          timeout: 30_000,
        }),
      ),
      protocols.length ? { protocols } : {},
    );
    return 'socket' in r
      ? { ok: true, socket: r.socket, head: r.head, protocol: r.protocol }
      : { ok: false, status: r.status, body: r.body };
  };
}
