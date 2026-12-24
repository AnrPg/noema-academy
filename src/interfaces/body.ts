/**
 * How much a request to noema-api may carry (docs/adr/029, "Body limits"): the bytes of a body are counted as they arrive
 * and kept once, never buffered twice, and a body past its limit is refused whole (413) — no prefix of it reaches a
 * handler. The limit depends on who calls, known from the Authorization header before a byte of the body is read:
 *
 *   anonymous (no token)                      1 MiB    NOEMA_MAX_ANONYMOUS_BODY_BYTES
 *   a person (a learner, a teacher, an agent) 250 MiB  NOEMA_MAX_BODY_BYTES
 *   the platform's service (service_role)     500 MiB  NOEMA_MAX_SERVICE_BODY_BYTES
 *
 * An operation for the service only may declare its own limit (capabilities.maxBodyBytes: pedagogy.import_release, a
 * whole catalogue release, docs/adr/055), replaced in turn by NOEMA_OPERATION_BODY_BYTES ("name=bytes,…"); it applies
 * only to the service holding the operation's scopes, everyone else keeps their own. Every limit is at most
 * MAX_JSON_BYTES, the longest text the runtime can make of a body to parse it.
 */
import { MAX_JSON_BYTES } from '../kernel/bytes.ts';
import type { OperationDescriptor } from '../contracts/operations/descriptor.ts';
import { holds, type Principal } from '../features/platform/application/operation-bus.ts';
import { ANONYMOUS } from './invoke.ts';

const MiB = 1 << 20;

export interface BodyLimits {
  /** a caller with no token */
  readonly anonymous: number;
  /** a signed-in person, over the app or an agent */
  readonly person: number;
  /** the platform's service (a service_role key: operators, the worker, the importer) */
  readonly service: number;
  /** an operation's own limit for the service (it replaces the descriptor's capabilities.maxBodyBytes) */
  readonly byOperation?: ReadonlyMap<string, number>;
}

export const DEFAULT_BODY_LIMITS: BodyLimits = { anonymous: MiB, person: 250 * MiB, service: 500 * MiB };

/** a number of bytes from the environment: a whole number from 1 up to MAX_JSON_BYTES; anything else is the fallback */
export function bytesFrom(value: string | undefined, fallback: number): number {
  const v = value?.trim() ?? '';
  const n = /^\d{1,12}$/.test(v) ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_JSON_BYTES) : fallback;
}

/** NOEMA_OPERATION_BODY_BYTES: "pedagogy.import_release=536870888,…"; an entry that is not name=bytes is skipped */
export function operationLimits(value: string | undefined): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const part of (value ?? '').split(',')) {
    const m = /^\s*([a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*)\s*=\s*(\d{1,12})\s*$/.exec(part);
    if (m?.[1] && m[2]) out.set(m[1], bytesFrom(m[2], 0));
  }
  for (const [k, v] of out) if (v < 1) out.delete(k);
  return out;
}

/** the limits of the environment, the defaults where it says nothing */
export const bodyLimitsOf = (env: {
  readonly NOEMA_MAX_ANONYMOUS_BODY_BYTES?: string;
  readonly NOEMA_MAX_BODY_BYTES?: string;
  readonly NOEMA_MAX_SERVICE_BODY_BYTES?: string;
  readonly NOEMA_OPERATION_BODY_BYTES?: string;
}): BodyLimits => ({
  anonymous: bytesFrom(env.NOEMA_MAX_ANONYMOUS_BODY_BYTES, DEFAULT_BODY_LIMITS.anonymous),
  person: bytesFrom(env.NOEMA_MAX_BODY_BYTES, DEFAULT_BODY_LIMITS.person),
  service: bytesFrom(env.NOEMA_MAX_SERVICE_BODY_BYTES, DEFAULT_BODY_LIMITS.service),
  byOperation: operationLimits(env.NOEMA_OPERATION_BODY_BYTES),
});

/**
 * The most bytes this caller may send to this operation (none named: the caller's own limit). An operation's own limit
 * is granted only to the platform's service holding all of the operation's scopes.
 */
export function bodyLimit(l: BodyLimits, who: Principal | null, op?: OperationDescriptor): number {
  const clamp = (n: number): number => Math.min(n, MAX_JSON_BYTES);
  if (!who || who === ANONYMOUS) return clamp(l.anonymous);
  if (who.kind !== 'service') return clamp(l.person);
  const own = op ? (l.byOperation?.get(op.name) ?? op.capabilities.maxBodyBytes) : undefined;
  const mayOwn = own !== undefined && op !== undefined && op.authorization.scopes.required.every(s => holds(who.scopes, s));
  return clamp(mayOwn ? own : l.service);
}

/**
 * A request's body, read once as it arrives, or null when it passes `limit` bytes (answered 413). A body whose
 * Content-Length is over the limit is refused before a byte of it is read; one that arrives in chunks is counted as it
 * comes. A refused body's stream is cancelled: on Node the rest is read and thrown away (src/composition/api-node.ts),
 * so the 413 is written before the socket closes.
 */
export async function readBody(req: Request, limit: number): Promise<Uint8Array | null> {
  const header = req.headers.get('content-length')?.trim() ?? '';
  const declared = /^\d{1,16}$/.test(header) ? Number(header) : undefined;
  const refuse = async (): Promise<null> => {
    await req.body?.cancel().catch(() => undefined);
    return null;
  };
  if (declared !== undefined && declared > limit) return refuse();
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  // a declared length is the one buffer the body fills; without one, the chunks are joined once at the end
  let whole: Uint8Array | null = declared !== undefined ? new Uint8Array(declared) : null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    if (whole && size + value.byteLength <= whole.byteLength) whole.set(value, size);
    else {
      // longer than it said (no Node server lets that through): kept as chunks from here on
      if (whole) chunks.push(whole.subarray(0, size));
      whole = null;
      chunks.push(value);
    }
    size += value.byteLength;
  }
  if (whole) return size === whole.byteLength ? whole : whole.subarray(0, size);
  if (chunks.length === 1 && chunks[0]) return chunks[0];
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
