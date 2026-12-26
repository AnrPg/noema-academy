/**
 * The MCP endpoint of noema-api (POST /mcp; docs/adr/017, 029): every operation the server handles that is declared for
 * MCP, as a tool whose structuredContent is the same OperationResult the HTTP API answers with.
 *
 * Protocol 2026-07-28 (stateless): no initialize and no session; each request names its version in MCP-Protocol-Version,
 * its method in Mcp-Method (and a tool call its tool in Mcp-Name); `server/discover` says what the server speaks; every
 * result carries resultType, list results ttlMs and cacheScope, and _meta carries the serverInfo.
 * Older clients (2025-11-25, 2025-06-18, 2025-03-26) keep initialize, notifications/initialized and ping.
 * The trace comes in `_meta.traceparent`; a command's idempotency key in `_meta["noema/idempotencyKey"]`.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { toProblem } from '../../kernel/failure.ts';
import { mcpName, mcpTool } from '../../contracts/operations/transport.ts';
import type { OperationDescriptor } from '../../contracts/operations/descriptor.ts';
import { BODY_BUDGET_RETRY_AFTER_S, bodyLimit, DEFAULT_BODY_LIMITS, readBody, type BodyBudget, type BodyLimits } from '../body.ts';
import { corsFor, rateHeaders } from '../http/api.ts';
import { ANONYMOUS, correlationOf, IDEMPOTENCY_KEY_PATTERN, invoke, principalOf, rateKey, served, type ServerDeps } from '../invoke.ts';

export const MCP_STATELESS = '2026-07-28';
export const MCP_LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const MCP_VERSIONS: readonly string[] = [MCP_STATELESS, ...MCP_LEGACY];
/** what a request without MCP-Protocol-Version speaks (the 2025-06-18 rule) */
const DEFAULT_VERSION = '2025-03-26';
const SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo';
const IDEMPOTENCY_KEY = 'noema/idempotencyKey';
const TOOLS_TTL_MS = 300_000;

const ERR = { parse: -32700, invalid: -32600, method: -32601, params: -32602, internal: -32603, version: -32022 } as const;

interface RpcRequest {
  readonly jsonrpc?: unknown;
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: { readonly [k: string]: unknown };
}
type Id = string | number | null;

export interface McpOptions {
  readonly allowedOrigins: readonly string[];
  readonly instructions?: string;
  /** how much a request may carry, by caller (src/interfaces/body.ts; default DEFAULT_BODY_LIMITS) */
  readonly bodyLimits?: BodyLimits;
  /** the bytes of bodies the process may hold at once, shared with the HTTP API (src/interfaces/body.ts) */
  readonly bodyBudget?: BodyBudget;
}

export interface McpServer {
  handle(req: Request): Promise<Response>;
  /** the tools served, by name */
  tools(): readonly string[];
}

export function createMcpServer(d: ServerDeps, o: McpOptions): McpServer {
  const ops = served(d, 'mcp');
  const byTool = new Map<string, OperationDescriptor>();
  for (const op of ops.values()) byTool.set(mcpName(op), op);
  const tools = [...ops.values()].map(mcpTool).sort((a, b) => (a.name < b.name ? -1 : 1));
  const serverInfo = { name: 'noema-api', title: 'noema-academy API', version: d.version };
  const limits = o.bodyLimits ?? DEFAULT_BODY_LIMITS;

  const reply = (status: number, body: unknown, headers: Record<string, string>): Response =>
    new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { ...(body === null ? {} : { 'content-type': 'application/json' }), 'cache-control': 'no-store', ...headers },
    });
  const rpcError = (id: Id, code: number, message: string, data?: unknown): unknown => ({
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  });
  /** a 2026 result: resultType and the serverInfo in _meta */
  const complete = (v: string, result: { readonly [k: string]: unknown }): unknown =>
    v === MCP_STATELESS ? { ...result, resultType: 'complete', _meta: { [SERVER_INFO_KEY]: serverInfo } } : result;
  const discover = (): unknown => ({
    supportedVersions: MCP_VERSIONS,
    capabilities: { tools: { listChanged: false } },
    serverInfo,
    ...(o.instructions ? { instructions: o.instructions } : {}),
  });

  return {
    tools: () => tools.map(t => t.name),
    async handle(req) {
      const cors = corsFor(req.headers.get('origin'), o.allowedOrigins);
      const correlationId = correlationOf(req.headers.get('x-correlation-id'), d.newId);
      const base = { ...cors, 'x-correlation-id': correlationId };
      if (req.method === 'OPTIONS')
        return new Response(null, {
          status: 204,
          headers: {
            ...cors,
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-method, mcp-name, traceparent',
            'access-control-max-age': '600',
          },
        });
      // stateless: no GET stream and no session to end
      if (req.method !== 'POST') return reply(405, null, { ...base, allow: 'POST, OPTIONS' });

      // who calls, from the Authorization header before a byte of the body is read, and the tool, named by Mcp-Name (which
      // 2026-07-28 holds to the tool the body calls, checked below): the small limit, or for a tool that carries bulk data
      // a person's, the service's or the tool's own (src/interfaces/body.ts); a tool not named gets the small limit
      const caller = await principalOf(req.headers.get('authorization'), d, 'mcp');
      const named = req.headers.get('mcp-protocol-version') === MCP_STATELESS ? byTool.get(req.headers.get('mcp-name') ?? '') : undefined;
      const read = await readBody(
        req,
        bodyLimit(limits, caller.ok ? caller.value : null, named),
        o.bodyBudget,
        rateKey(caller.ok ? caller.value : ANONYMOUS),
      );
      if (!read.ok)
        return read.status === 413
          ? reply(413, rpcError(null, ERR.invalid, 'request too large'), base)
          : reply(503, rpcError(null, ERR.internal, 'the server is receiving too much at once: send it again in a few seconds'), {
              ...base,
              'retry-after': String(BODY_BUDGET_RETRY_AFTER_S),
            });
      let m: RpcRequest;
      try {
        const raw: unknown = JSON.parse(read.text());
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
          return reply(400, rpcError(null, ERR.invalid, 'one JSON-RPC message per request'), base);
        m = raw;
      } catch {
        return reply(400, rpcError(null, ERR.parse, 'not JSON'), base);
      } finally {
        // parsed (or refused): its bytes leave the budget
        read.release();
      }
      const id: Id = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null;
      const method = typeof m.method === 'string' ? m.method : '';
      if (m.jsonrpc !== '2.0' || !method) return reply(400, rpcError(id, ERR.invalid, 'not a JSON-RPC 2.0 request'), base);
      const params = m.params ?? {};
      // a notification (no id) is acknowledged, never answered
      if (m.id === undefined) return reply(202, null, base);

      // the protocol version: initialize negotiates it (older clients); every other request names it in the header
      if (method === 'initialize') {
        const want = typeof params['protocolVersion'] === 'string' ? params['protocolVersion'] : '';
        const version = (MCP_LEGACY as readonly string[]).includes(want) ? want : MCP_LEGACY[0];
        return reply(
          200,
          {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: version,
              capabilities: { tools: { listChanged: false } },
              serverInfo,
              ...(o.instructions ? { instructions: o.instructions } : {}),
            },
          },
          { ...base, 'mcp-protocol-version': version },
        );
      }
      const version = req.headers.get('mcp-protocol-version') ?? DEFAULT_VERSION;
      if (!MCP_VERSIONS.includes(version))
        return reply(
          400,
          rpcError(id, ERR.version, `unsupported protocol version ${version}`, { supported: MCP_VERSIONS, requested: version }),
          base,
        );
      if (version === MCP_STATELESS) {
        const named = req.headers.get('mcp-method');
        if (named !== method) return reply(400, rpcError(id, ERR.invalid, 'the Mcp-Method header must name the request method'), base);
        const tool = req.headers.get('mcp-name');
        if (method === 'tools/call' && tool !== params['name'])
          return reply(400, rpcError(id, ERR.invalid, 'the Mcp-Name header must name the tool'), base);
      }
      const ok = (result: { readonly [k: string]: unknown }, headers: Record<string, string> = {}): Response =>
        reply(200, { jsonrpc: '2.0', id, result: complete(version, result) }, { ...base, ...headers });

      switch (method) {
        case 'server/discover':
          return ok(discover() as { readonly [k: string]: unknown });
        case 'ping':
          return version === MCP_STATELESS ? reply(200, rpcError(id, ERR.method, 'ping is not part of 2026-07-28'), base) : ok({});
        case 'tools/list': {
          const who = caller;
          if (!who.ok)
            return reply(401, rpcError(id, ERR.invalid, who.error.message), { ...base, 'www-authenticate': 'Bearer realm="noema-api"' });
          // listing counts against the caller's rate as a call does (S1-28)
          const rate = await d.limiter.take(rateKey(who.value), 1);
          if (!rate.allowed)
            return reply(429, rpcError(id, ERR.invalid, `too many calls: try again in ${String(rate.resetSec)} s`), {
              ...base,
              ...rateHeaders(rate, d.limiter.policy),
              'retry-after': String(rate.resetSec),
            });
          return ok(version === MCP_STATELESS ? { tools, ttlMs: TOOLS_TTL_MS, cacheScope: 'public' } : { tools });
        }
        case 'tools/call': {
          const name = typeof params['name'] === 'string' ? params['name'] : '';
          const op = byTool.get(name);
          if (!op) return reply(200, rpcError(id, ERR.params, `unknown tool ${name}`), base);
          const who = caller;
          if (!who.ok)
            return reply(401, rpcError(id, ERR.invalid, who.error.message), { ...base, 'www-authenticate': 'Bearer realm="noema-api"' });
          const meta = (params['_meta'] && typeof params['_meta'] === 'object' ? params['_meta'] : {}) as { readonly [k: string]: unknown };
          const traceparent = typeof meta['traceparent'] === 'string' ? meta['traceparent'] : null;
          const key = typeof meta[IDEMPOTENCY_KEY] === 'string' ? meta[IDEMPOTENCY_KEY] : null;
          // the same rule as HTTP's Idempotency-Key (S1-28)
          if (key !== null && !IDEMPOTENCY_KEY_PATTERN.test(key))
            return reply(200, rpcError(id, ERR.params, 'the idempotency key must be 1–255 visible ASCII characters'), base);
          const call = await invoke(d, {
            op,
            input: params['arguments'] ?? {},
            principal: who.value,
            transport: 'mcp',
            correlationId,
            ...(traceparent ? { traceparent } : {}),
            ...(key ? { idempotencyKey: key } : {}),
          });
          const headers = { traceparent: call.span.traceparent, ...rateHeaders(call.rate, d.limiter.policy) };
          if (!call.result.ok) {
            const p = toProblem(call.result.error, { correlationId });
            return ok({ content: [{ type: 'text', text: JSON.stringify(p) }], isError: true }, headers);
          }
          const result = call.result.value;
          return ok({ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: false }, headers);
        }
        default:
          return reply(200, rpcError(id, ERR.method, `method ${method} is not served here`), base);
      }
    },
  };
}

/** For tests and clients: the error of a refused call as a NoemaError again. */
export const mcpProblemCode = (text: string): string => {
  try {
    const p = JSON.parse(text) as { code?: unknown };
    return typeof p.code === 'string' ? p.code : '';
  } catch {
    return new NoemaError('internal.unexpected', 'unreadable').code;
  }
};
