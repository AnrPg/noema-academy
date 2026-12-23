/**
 * What the HTTP API and the MCP endpoint of noema-api share (docs/adr/017, 022, 029): who is calling (a bearer token →
 * a Principal), and one traced, rate-limited call of the operation bus. Both transports answer with the same
 * OperationResult; they differ only in how they carry it.
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../kernel/result.ts';
import type { OperationDescriptor } from '../contracts/operations/descriptor.ts';
import type { OperationRegistry } from '../contracts/operations/registry.ts';
import type { OperationResult } from '../contracts/result/operation-result.ts';
import type { CallContext, OperationBus, Principal } from '../features/platform/application/operation-bus.ts';
import type { TokenVerifier, VerifiedToken } from '../ports/auth.ts';
import type { RateDecision, RateLimiter } from '../ports/rate-limit.ts';
import type { Span, Tracer } from '../ports/telemetry.ts';

export interface ServerDeps {
  readonly registry: OperationRegistry;
  readonly bus: OperationBus;
  /** null: no sign-in configured (only public operations answer) */
  readonly verifier: TokenVerifier | null;
  readonly tracer: Tracer;
  readonly limiter: RateLimiter;
  readonly now: () => number;
  readonly newId: () => string;
  /** the scopes of a token that carries none (a signed-in person's Supabase token) */
  readonly defaultScopes: (token: VerifiedToken) => readonly string[];
  /** the server's version (service.version, serverInfo) */
  readonly version: string;
}

/** A caller without a token. */
export const ANONYMOUS: Principal = Object.freeze({ id: 'anonymous', kind: 'learner', scopes: Object.freeze([]) });

/** The principal of an Authorization header; no header → ANONYMOUS; a bad token → auth.not_signed_in / auth.session_expired. */
/**
 * Who calls. A call over MCP is made by an agent (an AI client acting for the token's person), so human oversight
 * applies to it (docs/adr/024); over HTTP it is the person's own app. A service_role token is a service.
 */
export async function principalOf(
  header: string | null,
  d: Pick<ServerDeps, 'verifier' | 'defaultScopes'>,
  transport: 'http' | 'mcp',
): AsyncResult<Principal> {
  if (!header) return ok(ANONYMOUS);
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!m?.[1]) return err(new NoemaError('auth.not_signed_in', 'Authorization must be "Bearer <token>"', { status: 401 }));
  if (!d.verifier) return err(new NoemaError('auth.not_signed_in', 'sign-in is not configured on this server', { status: 401 }));
  const v = await d.verifier.verify(m[1]);
  if (!v.ok) return v;
  const t = v.value;
  const scopes = t.scopes.length ? t.scopes : d.defaultScopes(t);
  return ok({ id: t.subject, kind: t.role === 'service_role' ? 'service' : transport === 'mcp' ? 'agent' : 'learner', scopes });
}

/** The operations this server serves on a transport (declared for it and handled by the bus), by name. */
export function served(d: Pick<ServerDeps, 'registry' | 'bus'>, transport: 'http' | 'mcp'): ReadonlyMap<string, OperationDescriptor> {
  const handled = new Set(d.bus.handled());
  const out = new Map<string, OperationDescriptor>();
  for (const op of d.registry.list()) if (op.transports[transport] && handled.has(op.name)) out.set(op.name, op);
  return out;
}

export interface Invocation {
  readonly op: OperationDescriptor;
  readonly input: unknown;
  readonly principal: Principal;
  readonly transport: 'http' | 'mcp';
  readonly idempotencyKey?: string;
  readonly correlationId?: string;
  /** the caller's W3C traceparent */
  readonly traceparent?: string;
}

export interface Invoked {
  readonly result: Result<OperationResult>;
  readonly rate: RateDecision;
  readonly span: Span;
  readonly correlationId: string;
}

/** One call: rate limit, sign-in for non-public operations, the bus, a server span and two metrics. */
export async function invoke(d: ServerDeps, c: Invocation): Promise<Invoked> {
  const started = d.now();
  const correlationId = c.correlationId ?? d.newId();
  const span = d.tracer.start(`${c.transport} ${c.op.name}`, {
    kind: 'server',
    ...(c.traceparent ? { parent: c.traceparent } : {}),
    attributes: {
      'noema.operation': c.op.name,
      'noema.kind': c.op.kind,
      'noema.transport': c.transport,
      'noema.principal.kind': c.principal.kind,
    },
  });
  const cost = c.op.capabilities.costClass === 'high' ? 10 : c.op.capabilities.costClass === 'medium' ? 3 : 1;
  const rate = await d.limiter.take(c.principal === ANONYMOUS ? 'anonymous' : `p:${c.principal.id}`, cost);
  let result: Result<OperationResult>;
  if (!rate.allowed)
    result = err(
      new NoemaError('rate.limited', `too many calls: try again in ${String(rate.resetSec)} s`, {
        params: { retryAfterMs: rate.resetSec * 1000 },
        retryable: true,
      }),
    );
  else if (c.principal === ANONYMOUS && !c.op.audiences.includes('public'))
    result = err(new NoemaError('auth.not_signed_in', `${c.op.name} needs a signed-in caller`, { status: 401 }));
  else {
    const ctx: CallContext = {
      principal: c.principal,
      correlationId,
      ...(c.idempotencyKey ? { idempotencyKey: c.idempotencyKey } : {}),
    };
    try {
      result = await d.bus.call(c.op.name, c.input, ctx);
    } catch (thrown) {
      result = err(NoemaError.from(thrown));
    }
  }
  const outcome = result.ok ? 'ok' : result.error.code;
  if (!result.ok) span.fail(result.error.code);
  else span.set({ 'noema.events': result.value.receipt.events.length, 'noema.replayed': result.value.receipt.replayed });
  span.end();
  const attributes = { 'noema.operation': c.op.name, 'noema.transport': c.transport, 'noema.outcome': outcome };
  d.tracer.metric('noema.operation.duration', d.now() - started, { kind: 'histogram', unit: 'ms', attributes });
  d.tracer.metric('noema.operation.calls', 1, { attributes });
  return { result, rate, span, correlationId };
}
