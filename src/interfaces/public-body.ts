/**
 * The public endpoints outside the operation registry that a stranger may POST to (LTI 1.3's login, launch and
 * deep-linking return, docs/adr/092; OID4VCI's token, nonce and credential, docs/adr/104): their bodies are read the way
 * the HTTP API reads its own (src/interfaces/body.ts, docs/adr/029 "Body limits"), counted as they arrive against a small
 * cap of the route and the process's shared budget, and a body over its cap is refused (413) before it is read, never
 * buffered (phase-5 review S1-01). The routes that a stranger could flood (a wallet's token and credential exchange, an
 * offer by reference) also take one call from a per-client rate limit of their own guard; the client is the address the
 * request came from (`x-noema-peer`, set by the Node server from the socket), or the address a trusted proxy names in
 * X-Forwarded-For (NOEMA_TRUSTED_PROXY_HOPS proxies in front of the API; behind the cluster's ingress, 1). Each guard has
 * its own limiter, so one kind of caller never uses up another's (phase-5 review 2 S1-R2-02), and may answer a refusal
 * its own way (the LTI paths with the localized launch page an LMS's frame shows).
 */
import type { RateLimiter } from '../ports/rate-limit.ts';
import { readBody, type BodyBudget } from './body.ts';
import { CLIENT_PEER_HEADER } from './client-address.ts';

/** the header the Node server sets from the socket (an incoming one is dropped first) */
export const PEER_HEADER = CLIENT_PEER_HEADER;
/** every caller with no token shares one budget share, as on the HTTP API */
const ANONYMOUS_KEY = 'anonymous';

export interface PublicRoute {
  /** the most bytes a body may carry here; 0: a body is refused */
  readonly maxBodyBytes: number;
  /** whether a call takes one from the per-client rate limit */
  readonly limited: boolean;
}

export interface PublicGuard {
  /** the route of a path and method; null: the handler answers it as it is (a GET with no body, a 404) */
  readonly route: (path: string, method: string) => PublicRoute | null;
  readonly budget?: BodyBudget;
  readonly limiter?: RateLimiter | null;
  /** proxies in front of the API whose X-Forwarded-For entries are trusted (0: the socket's peer) */
  readonly trustedHops?: number;
  /** the answer to a refused call (default: a JSON problem); code is rate.limited, input.too_large or rate.busy */
  readonly refuse?: (req: Request, status: number, code: RefusalCode, headers: Record<string, string>) => Response;
}

export type RefusalCode = 'rate.limited' | 'input.too_large' | 'rate.busy';

/** the client's address: the socket's peer, or the entry `hops` proxies from the right of X-Forwarded-For */
export function clientOf(req: Request, hops = 0): string {
  const peer = req.headers.get(PEER_HEADER)?.trim() || 'unknown';
  if (hops <= 0) return peer;
  const chain = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return chain[chain.length - hops] ?? peer;
}

const problem = (_req: Request, status: number, code: RefusalCode, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify({ type: 'about:blank', status, code }), {
    status,
    headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });

const HAS_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * A public handler behind its body caps and rate limit: a body is read once under its cap and the shared budget, and
 * the handler gets a request whose body is those bytes (released when it answers); a refused body never reaches it.
 */
export function guardPublic(handler: (req: Request) => Promise<Response>, g: PublicGuard): (req: Request) => Promise<Response> {
  return async req => {
    const r = g.route(new URL(req.url).pathname.replace(/\/+$/, ''), req.method);
    if (!r) return handler(req);
    const refuse = g.refuse ?? problem;
    if (r.limited && g.limiter) {
      const d = await g.limiter.take(clientOf(req, g.trustedHops ?? 0));
      if (!d.allowed) return refuse(req, 429, 'rate.limited', { 'retry-after': String(Math.max(1, d.resetSec)) });
    }
    if (!HAS_BODY.has(req.method)) return handler(req);
    const read = await readBody(req, r.maxBodyBytes, g.budget, ANONYMOUS_KEY);
    if (!read.ok)
      return read.status === 413 ? refuse(req, 413, 'input.too_large', {}) : refuse(req, read.status, 'rate.busy', { 'retry-after': '5' });
    try {
      const headers = new Headers(req.headers);
      headers.delete('content-length');
      return await handler(new Request(req.url, { method: req.method, headers, body: read.size ? read.text() : null }));
    } finally {
      read.release();
    }
  };
}
