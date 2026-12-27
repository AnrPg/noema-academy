/**
 * The HTTP API of noema-api (docs/adr/017, 029): every operation the server handles, at the path the generated OpenAPI
 * document names (src/contracts/operations/transport.ts), with web-standard Request → Response, served by
 * src/composition/api-node.ts in the cluster (docs/adr/017).
 *
 *   GET  /v1/<area>/<verb>?input=<JSON>   a query     → 200, ETag (If-None-Match → 304)
 *   POST /v1/<area>/<verb>  body = input  a command   → 200; Idempotency-Key replays the first answer; If-Match → expectedRevision
 *                                         a job       → 202 + Location (jobs.get)
 *   GET  /healthz · /readyz               liveness, readiness
 * Every answer: X-Correlation-Id, traceparent, RateLimit-Policy and RateLimit (IETF draft), Deprecation and Sunset for a
 * deprecated operation (RFC 9745, RFC 8594); every failure: application/problem+json (RFC 9457, src/kernel/failure.ts).
 */
import { sha256Hex, utf8Length } from '../../kernel/bytes.ts';
import { NoemaError } from '../../kernel/errors.ts';
import { toProblem } from '../../kernel/failure.ts';
import { httpMethod, httpPath, inputInUrl } from '../../contracts/operations/transport.ts';
import { BODY_BUDGET_RETRY_AFTER_S, bodyLimit, DEFAULT_BODY_LIMITS, readBody, type BodyBudget, type BodyLimits } from '../body.ts';
import type { OperationDescriptor } from '../../contracts/operations/descriptor.ts';
import { TOOL_CREDENTIAL_LIM, decodeToolCredential } from '../../contracts/tool-task.ts';
import { TOOL_CREDENTIAL_OPERATIONS } from '../../contracts/operations/catalog/tools.ts';
import type { RateDecision } from '../../ports/rate-limit.ts';
import { correlationOf, IDEMPOTENCY_KEY_PATTERN, invoke, principalOf, rateKey, served, type ServerDeps } from '../invoke.ts';

export interface HttpOptions {
  /** origins allowed to call from a browser ('*' = any) */
  readonly allowedOrigins: readonly string[];
  /** how much a body may carry, by caller (src/interfaces/body.ts; default DEFAULT_BODY_LIMITS) */
  readonly bodyLimits?: BodyLimits;
  /** the bytes of bodies the process may hold at once (src/interfaces/body.ts; default: none) */
  readonly bodyBudget?: BodyBudget;
  /** readiness: the database and the queue answer */
  readonly ready?: () => Promise<boolean>;
  /** the client's address of a request, behind the trusted proxies (src/interfaces/client-address.ts; CallContext.client) */
  readonly clientOf?: (req: Request) => string;
}

export interface HttpApi {
  handle(req: Request): Promise<Response>;
  /** the routes served: "GET /v1/ops/describe" … */
  routes(): readonly string[];
}

const EXPOSE = 'x-correlation-id, traceparent, etag, location, ratelimit, ratelimit-policy, retry-after, deprecation, sunset, link';
const ALLOW_HEADERS =
  'authorization, content-type, idempotency-key, if-match, if-none-match, traceparent, x-correlation-id, mcp-protocol-version, mcp-method, mcp-name, noema-tool-credential';

/** CORS headers for a request's Origin (none when the origin is not allowed). */
export function corsFor(origin: string | null, allowed: readonly string[]): Record<string, string> {
  if (!origin || !(allowed.includes('*') || allowed.includes(origin))) return {};
  return { 'access-control-allow-origin': origin, vary: 'Origin', 'access-control-expose-headers': EXPOSE };
}

export function rateHeaders(
  rate: RateDecision,
  policy: { readonly name: string; readonly limit: number; readonly windowSec: number },
): Record<string, string> {
  return {
    'ratelimit-policy': `"${policy.name}";q=${String(policy.limit)};w=${String(policy.windowSec)}`,
    ratelimit: `"${policy.name}";r=${String(rate.remaining)};t=${String(rate.resetSec)}`,
  };
}

/** Deprecation (RFC 9745: "@" epoch seconds) and Sunset (RFC 8594: an HTTP date) of a deprecated operation. */
export function deprecationHeaders(op: OperationDescriptor): Record<string, string> {
  const dep = op.deprecation;
  if (!dep) return {};
  const since = Date.parse(dep.since);
  const sunset = Date.parse(dep.sunset);
  return {
    ...(Number.isFinite(since) ? { deprecation: `@${String(Math.floor(since / 1000))}` } : {}),
    ...(Number.isFinite(sunset) ? { sunset: new Date(sunset).toUTCString() } : {}),
    link: `<${httpPath({ name: dep.replacement })}>; rel="successor-version"`,
  };
}

export function createHttpApi(d: ServerDeps, o: HttpOptions): HttpApi {
  const limits = o.bodyLimits ?? DEFAULT_BODY_LIMITS;
  const ops = served(d, 'http');
  const byPath = new Map<string, OperationDescriptor>();
  for (const op of ops.values()) byPath.set(httpPath(op), op);

  const json = (status: number, body: unknown, headers: Record<string, string>): Response =>
    new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { ...(body === null ? {} : { 'content-type': 'application/json' }), 'cache-control': 'no-store', ...headers },
    });
  const problem = (e: NoemaError, headers: Record<string, string>, correlationId: string, instance: string): Response => {
    const p = toProblem(e, { correlationId, instance });
    const retry = p.retryAfterMs !== undefined ? { 'retry-after': String(Math.max(1, Math.ceil(p.retryAfterMs / 1000))) } : {};
    const auth = p.status === 401 ? { 'www-authenticate': 'Bearer realm="noema-api"' } : {};
    return new Response(JSON.stringify(p), {
      status: p.status,
      headers: {
        'content-type': 'application/problem+json',
        'cache-control': 'no-store',
        'x-correlation-id': correlationId,
        ...retry,
        ...auth,
        ...headers,
      },
    });
  };

  const tooLarge = (): NoemaError =>
    new NoemaError('input.invalid', 'body too large', { status: 413, params: { path: '/', rule: 'maxBytes' } });
  // the process holds as many bodies as it may (NOEMA_BODY_BUDGET_BYTES): the same call again, a little later
  const busy = (): NoemaError =>
    new NoemaError('dependency.unavailable', 'the server is receiving too much at once: send it again in a few seconds', {
      status: 503,
      retryable: true,
      params: { rule: 'bodyBudget', retryAfterMs: BODY_BUDGET_RETRY_AFTER_S * 1000 },
    });
  const readInput = async (req: Request, op: OperationDescriptor, url: URL, maxBody: number, who: string): Promise<unknown> => {
    if (inputInUrl(op)) {
      const raw = url.searchParams.get('input');
      if (raw === null) return {};
      if (utf8Length(raw) > maxBody)
        throw new NoemaError('input.invalid', 'input too large', { status: 413, params: { path: '/', rule: 'maxBytes' } });
      return JSON.parse(raw) as unknown;
    }
    // the limit is in bytes: counted on the raw body as it arrives, before it is decoded, and kept once
    // `who` holds at most its share of the process's budget (R4-01)
    const read = await readBody(req, maxBody, o.bodyBudget, who);
    if (!read.ok) throw read.status === 413 ? tooLarge() : busy();
    // the body's bytes stay counted in the budget until it is parsed (a body of a bulk operation may take a while)
    try {
      const text = read.text();
      if (!text.trim()) return {};
      const type = req.headers.get('content-type') ?? '';
      if (!/^application\/(.+\+)?json\b/i.test(type))
        throw new NoemaError('input.invalid', 'the body must be application/json', {
          status: 415,
          params: { path: '/', rule: 'contentType' },
        });
      return JSON.parse(text) as unknown;
    } finally {
      read.release();
    }
  };

  return {
    routes: () => [...ops.values()].map(op => `${httpMethod(op)} ${httpPath(op)}`).sort(),
    async handle(req) {
      const url = new URL(req.url);
      const cors = corsFor(req.headers.get('origin'), o.allowedOrigins);
      const correlationId = correlationOf(req.headers.get('x-correlation-id'), d.newId);
      const base = { ...cors, 'x-correlation-id': correlationId };

      if (req.method === 'OPTIONS')
        return new Response(null, {
          status: 204,
          headers: {
            ...cors,
            'access-control-allow-methods': 'GET, POST, OPTIONS',
            'access-control-allow-headers': ALLOW_HEADERS,
            'access-control-max-age': '600',
          },
        });
      if (url.pathname === '/healthz') return json(200, { status: 'ok', version: d.version }, base);
      if (url.pathname === '/readyz') {
        const ready = o.ready ? await o.ready().catch(() => false) : true;
        return json(ready ? 200 : 503, { status: ready ? 'ready' : 'not_ready' }, base);
      }

      const op = byPath.get(url.pathname.replace(/\/+$/, ''));
      if (!op)
        return problem(
          new NoemaError('ops.unknown', `no operation at ${url.pathname}`, { params: { name: url.pathname } }),
          base,
          correlationId,
          url.pathname,
        );
      const method = httpMethod(op);
      const head = req.method === 'HEAD' && method === 'GET';
      if (req.method !== method && !head)
        return problem(
          new NoemaError('input.invalid', `${op.name} is called with ${method}`, { status: 405, params: { path: '/', rule: 'method' } }),
          { ...base, allow: method },
          correlationId,
          url.pathname,
        );

      const who = await principalOf(req.headers.get('authorization'), d, 'http');
      if (!who.ok) return problem(who.error, base, correlationId, url.pathname);

      let input: unknown;
      try {
        // the operation's and the caller's limit: the small one, or for a bulk operation a person's, the service's or the
        // operation's own (src/interfaces/body.ts)
        input = await readInput(req, op, url, bodyLimit(limits, who.value, op), rateKey(who.value));
      } catch (thrown) {
        const e =
          thrown instanceof NoemaError
            ? thrown
            : new NoemaError('input.invalid', 'the input is not JSON', { params: { path: '/', rule: 'json' } });
        return problem(e, base, correlationId, url.pathname);
      }
      // If-Match carries the revision a command expects (optimistic concurrency, S1-05): the number the data's `revision`
      // showed, as "3", W/"3" or 3. It fills the input's `revision` (the field every such command names); a body that
      // already says another revision is a conflict (412), and an If-Match that is no revision is refused.
      const ifMatch = req.headers.get('if-match');
      if (ifMatch && op.concurrency?.expectedRevision && input && typeof input === 'object' && !Array.isArray(input)) {
        // the ETag of a query whose data has a revision ("3-…", R2-S1-10) is taken back as that revision
        const tag = ifMatch
          .trim()
          .replace(/^W\//, '')
          .replace(/^"|"$/g, '')
          .replace(/^(\d{1,15})-[0-9a-f]{24}$/, '$1');
        if (!/^\d{1,15}$/.test(tag))
          return problem(
            new NoemaError('input.invalid', 'If-Match must be the revision you read, e.g. "3"', {
              params: { path: '/If-Match', rule: 'pattern' },
            }),
            base,
            correlationId,
            url.pathname,
          );
        const expected = Number(tag);
        const body = input as Record<string, unknown>;
        if (body['revision'] !== undefined && body['revision'] !== expected)
          return problem(
            new NoemaError('state.stale_revision', 'If-Match and the body name different revisions', { params: { revision: expected } }),
            base,
            correlationId,
            url.pathname,
          );
        input = { ...body, revision: expected };
      }

      const key = req.headers.get('idempotency-key');
      if (key !== null && !IDEMPOTENCY_KEY_PATTERN.test(key))
        return problem(
          new NoemaError('input.invalid', 'Idempotency-Key must be 1–255 visible ASCII characters', {
            params: { path: '/Idempotency-Key', rule: 'pattern' },
          }),
          base,
          correlationId,
          url.pathname,
        );
      // the learner's own key for a tool (docs/adr/057): only for the operations that take one, used for that call and dropped
      const credHeader = req.headers.get('noema-tool-credential');
      const toolCredential = credHeader === null ? null : decodeToolCredential(credHeader);
      if (credHeader !== null && (!TOOL_CREDENTIAL_OPERATIONS.has(op.name) || !toolCredential))
        return problem(
          new NoemaError(
            'input.invalid',
            TOOL_CREDENTIAL_OPERATIONS.has(op.name)
              ? `Noema-Tool-Credential must be base64url of {kind, id?, secret, session?, tenant?}, at most ${String(TOOL_CREDENTIAL_LIM.header)} characters`
              : `${op.name} takes no tool credential`,
            { params: { path: '/Noema-Tool-Credential', rule: 'pattern' } },
          ),
          base,
          correlationId,
          url.pathname,
        );
      const traceparent = req.headers.get('traceparent');
      const call = await invoke(d, {
        op,
        input,
        principal: who.value,
        transport: 'http',
        correlationId,
        ...(key ? { idempotencyKey: key } : {}),
        ...(traceparent ? { traceparent } : {}),
        ...(toolCredential ? { toolCredential } : {}),
        ...(o.clientOf ? { client: o.clientOf(req) } : {}),
      });
      const headers = {
        ...base,
        traceparent: call.span.traceparent,
        ...rateHeaders(call.rate, d.limiter.policy),
        ...deprecationHeaders(op),
      };
      if (!call.result.ok) return problem(call.result.error, headers, correlationId, url.pathname);
      const result = call.result.value;

      if (op.kind === 'query' && op.sensitiveInput) {
        // a secret's answer is kept nowhere (S1-21)
        const body = head ? null : result;
        return new Response(body === null ? null : JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json', ...headers, 'cache-control': 'no-store' },
        });
      }
      if (op.kind === 'query') {
        // a weak validator over everything a client may cache (the receipt changes on every call and is left out)
        const cached = [result.data, result.reasons, result.nextActions, result.warnings, result.provenance];
        // data with a revision gets a strong tag that starts with it ("<revision>-<hash>"): a client that follows HTTP
        // sends it back as If-Match on the command that changes it (R2-S1-10); anything else a weak content tag
        const digest = sha256Hex(JSON.stringify(cached));
        const revision = (result.data as { revision?: unknown } | null)?.revision;
        const etag =
          typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0
            ? `"${String(revision)}-${digest.slice(0, 24)}"`
            : `W/"${digest.slice(0, 32)}"`;
        const opaque = (t: string): string => t.trim().replace(/^W\//, '');
        const none = req.headers.get('if-none-match');
        if (none && none.split(',').some(t => opaque(t) === opaque(etag) || t.trim() === '*'))
          return new Response(null, { status: 304, headers: { ...headers, etag, 'cache-control': 'private, no-cache' } });
        const body = head ? null : result;
        return new Response(body === null ? null : JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json', ...headers, etag, 'cache-control': 'private, no-cache' },
        });
      }
      if (op.kind === 'job') {
        const data = result.data as { id?: unknown } | null;
        const id = data && typeof data.id === 'string' ? data.id : null;
        return json(
          202,
          result,
          id ? { ...headers, location: `/v1/jobs/get?input=${encodeURIComponent(JSON.stringify({ id }))}` } : headers,
        );
      }
      return json(200, result, headers);
    },
  };
}
