/**
 * What the HTTP API and the MCP endpoint of noema-api share (docs/adr/017, 022, 029): who is calling (a bearer token →
 * a Principal), and one traced, rate-limited call of the operation bus. Both transports answer with the same
 * OperationResult; they differ only in how they carry it.
 */
import { NoemaError } from '../kernel/errors.ts';
import { failureOf } from '../kernel/failure.ts';
import { err, ok, type AsyncResult, type Result } from '../kernel/result.ts';
import type { OperationDescriptor } from '../contracts/operations/descriptor.ts';
import type { OperationRegistry } from '../contracts/operations/registry.ts';
import type { OperationResult } from '../contracts/result/operation-result.ts';
import type { CallContext, OperationBus, Principal } from '../features/platform/application/operation-bus.ts';
import type { TokenVerifier, VerifiedToken } from '../ports/auth.ts';
import type { RateDecision, RateLimiter } from '../ports/rate-limit.ts';
import type { Attributes, Span, Tracer } from '../ports/telemetry.ts';
import type { ToolCredential } from '../ports/tool.ts';

/** FNV-1a of a text, as 8 hex digits */
const fnv = (text: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

/**
 * What the log may say about an error (phase-2 review S1-14): its code, the type of what was thrown, the database's
 * SQLSTATE and a fingerprint of the stack's frames (never the message, which may hold personal data). Errors of the
 * same place share a fingerprint, so a production 500 can be found again in the code.
 */
export function errorAttributes(e: NoemaError): Attributes {
  const cause = e.cause;
  const root = cause instanceof Error ? cause : e;
  const state = e.params['sqlstate'] ?? (cause && typeof cause === 'object' ? (cause as { code?: unknown }).code : undefined);
  const frames = (root.stack ?? '')
    .split('\n')
    .filter(l => /^\s+at /.test(l))
    .map(l => l.trim())
    .join('\n');
  return {
    'error.code': e.code,
    'error.type': cause instanceof Error ? cause.name : cause === undefined ? e.name : typeof cause,
    ...(typeof state === 'string' && /^[0-9A-Z]{5}$/.test(state) ? { 'db.sqlstate': state } : {}),
    ...(frames ? { 'error.fingerprint': fnv(frames) } : {}),
  };
}

/** An internal failure (failure class internal.*): logged and counted, as the caller sees only a generic detail. */
export const isInternal = (e: NoemaError): boolean => failureOf(e.code).failureClass.startsWith('internal.');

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
  /**
   * The OAuth clients that are agents (NOEMA_AGENT_CLIENTS): a token issued to one is an agent's on every transport, so
   * human oversight follows the token, not the path it came by (S1-07, docs/adr/024).
   */
  readonly agentClients?: ReadonlySet<string>;
  /**
   * The OAuth clients that are the app's own (NOEMA_PERSON_CLIENTS). A token that names any other client is an agent's
   * (R2-S1-16: oversight fails closed; the app's own sign-in tokens name no client at all).
   */
  readonly personClients?: ReadonlySet<string>;
  /** Runs a call with the caller's kind known to the audit log's adapters (S1-08: an agent's entries say so). */
  readonly asCaller?: <T>(kind: Principal['kind'], run: () => Promise<T>) => Promise<T>;
}

/** A caller without a token. */
export const ANONYMOUS: Principal = Object.freeze({ id: 'anonymous', kind: 'learner', scopes: Object.freeze([]) });
/** The rate-limit counter of a caller, the same on every path (R2-S1-18: MCP's tools/list counts with the calls). */
export const rateKey = (p: Principal): string => (p === ANONYMOUS ? 'anonymous' : `p:${p.id}`);

/** The principal of an Authorization header; no header → ANONYMOUS; a bad token → auth.not_signed_in / auth.session_expired. */
/**
 * Who calls. A call over MCP is made by an agent (an AI client acting for the token's person), so human oversight
 * applies to it (docs/adr/024); over HTTP it is the person's own app. A service_role token is a service.
 * A token issued to an agent's OAuth client (agentClients), or one that carries the scope `agent`, is an agent's on
 * HTTP too (S1-07): an agent cannot leave oversight behind by calling the HTTP path with its token. Any OAuth client
 * that is not one of the app's own (personClients) counts as an agent's (R2-S1-16).
 */
export async function principalOf(
  header: string | null,
  d: Pick<ServerDeps, 'verifier' | 'defaultScopes' | 'agentClients' | 'personClients'>,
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
  // an OAuth client that is not the app's own is an agent's, listed or not (R2-S1-16: fails closed)
  const client = t.client;
  const agentClient = client !== undefined && (d.agentClients?.has(client) === true || d.personClients?.has(client) !== true);
  const agent = transport === 'mcp' || t.scopes.includes('agent') || agentClient;
  const service = t.role === 'service_role';
  // only a service_role key speaks as the platform's service (R2-S1-01): no person's token may name itself so
  if (!service && t.subject.startsWith('service:'))
    return err(new NoemaError('auth.not_signed_in', 'not a person’s subject', { status: 401 }));
  return ok({ id: t.subject, kind: service ? 'service' : agent ? 'agent' : 'learner', scopes });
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
  /** the learner's tool key (HTTP: Noema-Tool-Credential), only for the operations that take one (docs/adr/057) */
  readonly toolCredential?: ToolCredential;
  /** the caller's address (HTTP: HttpOptions.clientOf), for the handlers that count a caller's failures (CallContext.client) */
  readonly client?: string;
}

export interface Invoked {
  readonly result: Result<OperationResult>;
  readonly rate: RateDecision;
  readonly span: Span;
  readonly correlationId: string;
}

/** what a client may name a call's correlation by (X-Correlation-Id; MCP the same header) */
export const CORRELATION_ID = /^[A-Za-z0-9._:-]{1,128}$/;
/** an idempotency key, the same for both transports (Idempotency-Key; MCP _meta) */
export const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;
/** the caller's correlation id when it is well formed, else a new one (both transports: phase-2 review S1-28) */
export const correlationOf = (given: string | null, newId: () => string): string => (given && CORRELATION_ID.test(given) ? given : newId());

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
  const rate = await d.limiter.take(rateKey(c.principal), cost);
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
      ...(c.toolCredential ? { toolCredential: c.toolCredential } : {}),
      ...(c.client !== undefined ? { client: c.client } : {}),
    };
    try {
      const call = () => d.bus.call(c.op.name, c.input, ctx);
      result = await (d.asCaller ? d.asCaller(c.principal.kind, call) : call());
    } catch (thrown) {
      result = err(NoemaError.from(thrown));
    }
  }
  const outcome = result.ok ? 'ok' : result.error.code;
  if (!result.ok && (isInternal(result.error) || result.error.params['sqlstate'] !== undefined)) {
    const internal = isInternal(result.error);
    d.tracer.log(
      internal ? 'error' : 'warn',
      'noema.operation.failed',
      { 'noema.operation': c.op.name, ...errorAttributes(result.error) },
      span,
    );
    if (internal) d.tracer.metric('noema.operation.internal_errors', 1, { attributes: { 'noema.operation': c.op.name } });
  }
  if (!result.ok) span.fail(result.error.code);
  else span.set({ 'noema.events': result.value.receipt.events.length, 'noema.replayed': result.value.receipt.replayed });
  span.end();
  const attributes = { 'noema.operation': c.op.name, 'noema.transport': c.transport, 'noema.outcome': outcome };
  d.tracer.metric('noema.operation.duration', d.now() - started, { kind: 'histogram', unit: 'ms', attributes });
  d.tracer.metric('noema.operation.calls', 1, { attributes });
  return { result, rate, span, correlationId };
}
