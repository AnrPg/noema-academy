/**
 * How much a request to noema-api may carry (docs/adr/029, "Body limits"): the bytes of a body are counted as they arrive
 * and kept once, never buffered twice, and a body past its limit is refused whole (413) — no prefix of it reaches a
 * handler. The limit depends on the operation and on who calls, known from the path (or MCP's Mcp-Name) and the
 * Authorization header before a byte of the body is read:
 *
 *   any operation, a caller with no token                    1 MiB    NOEMA_MAX_ANONYMOUS_BODY_BYTES
 *   an operation that carries no bulk data, any signed-in caller 1 MiB NOEMA_MAX_SMALL_BODY_BYTES
 *   an operation that carries bulk data (capabilities.bulkBody, BULK_BODY_OPERATIONS):
 *     a person (a learner, a teacher, an agent)              250 MiB  NOEMA_MAX_BODY_BYTES (not on a service-only one)
 *     the platform's service (service_role)                  500 MiB  NOEMA_MAX_SERVICE_BODY_BYTES
 *   an operation a person calls with a limit of its own (capabilities.maxBodyBytes, sized from its schema's bounds):
 *     every signed-in caller                                 its own  assign.submit 2 MiB, learn.share_events 4 MiB
 *
 * A bulk operation for the service only may declare its own limit (capabilities.maxBodyBytes: pedagogy.import_release, a
 * whole catalogue release, docs/adr/055), replaced in turn by NOEMA_OPERATION_BODY_BYTES ("name=bytes,…"); it applies
 * only to the service holding the operation's scopes, everyone else keeps their own. An operation that people call may
 * declare its own limit too (phase-3 review R4-01): its largest valid input with a margin, the limit of every signed-in
 * caller there (NOEMA_OPERATION_BODY_BYTES replaces it as well). Every limit is at most MAX_JSON_BYTES, the longest text
 * the runtime can make of a body to parse it.
 *
 * Every body being read counts against one budget of the process (NOEMA_BODY_BUDGET_BYTES, 1 GiB): a chunk that would
 * pass it is refused (503 with Retry-After), so many slow or large bodies at once cannot exhaust the pod's memory, and
 * one caller holds at most a quarter of it at once (R4-01). The bytes are kept as the chunks that arrived (nothing is
 * allocated from Content-Length) and decoded chunk by chunk, never joined into a second buffer (R4-14).
 */
import { MAX_JSON_BYTES } from '../kernel/bytes.ts';
import type { OperationDescriptor } from '../contracts/operations/descriptor.ts';
import { holds, type Principal } from '../features/platform/application/operation-bus.ts';
import { ANONYMOUS } from './invoke.ts';

const MiB = 1 << 20;
const GiB = 1024 * MiB;

export interface BodyLimits {
  /** a caller with no token, on any operation */
  readonly anonymous: number;
  /** a signed-in caller (a person or the service) on an operation that carries no bulk data */
  readonly small: number;
  /** a signed-in person, over the app or an agent, on an operation that carries bulk data */
  readonly person: number;
  /** the platform's service (a service_role key: operators, the worker, the importer) on an operation that carries bulk data */
  readonly service: number;
  /** an operation's own limit for the service (it replaces the descriptor's capabilities.maxBodyBytes) */
  readonly byOperation?: ReadonlyMap<string, number>;
}

export const DEFAULT_BODY_LIMITS: BodyLimits = { anonymous: MiB, small: MiB, person: 250 * MiB, service: 500 * MiB };

/**
 * The operations whose input carries bulk data, so that a signed-in caller may send them more than the small limit: each
 * declares `bulkBody` (or its own `maxBodyBytes`) in its descriptor; this list is the same set, kept here so a change of
 * it is a change of this file and of docs/adr/029 (a test holds the registry to it).
 *   pedagogy.import_release  a whole catalogue release (the service only, its own 512 MiB)
 *   plan.import_framework    a framework of up to 2000 learning outcomes, imported whole
 *   plan.import_case_framework  a CASE 1.1 package of up to 2000 CFItems and 10 000 CFAssociations (docs/adr/094)
 *   assess.add_items         up to 100 items of an exam bank, each with its stem, options and key (S1-ASM)
 *   assess.record_responses  up to 100 answers to an exam, each text up to 8000 characters (S1-MARK; its own 4 MiB)
 *   assign.submit            a learner's hand-in: their text and the results of every item (its own 2 MiB)
 *   learn.share_events       a batch of up to 500 learning events from the learner's device (its own 4 MiB)
 *   learn.check_tool_task    a probe line of up to 1 MiB from the learner's computer (docs/adr/083; its own 3 MiB)
 * A file (a part of a hand-in, a photo, a recording, up to 250 MiB) never passes through the API: assign.upload_part
 * answers a signed, resumable upload straight to the file store, so its own body is small.
 */
export const BULK_BODY_OPERATIONS: readonly string[] = Object.freeze([
  'assess.add_items',
  'assess.record_responses',
  'assign.submit',
  'learn.check_tool_task',
  // a school's roster: a CSV or OneRoster's CSV files (S1-SSO, docs/adr/079)
  'integ.preview_roster_import',
  'integ.sync_oneroster',
  'learn.share_events',
  'pedagogy.import_release',
  'plan.import_case_framework',
  'plan.import_framework',
]);

/** whether an operation's input may carry bulk data (its descriptor says so) */
export const carriesBulk = (op: OperationDescriptor): boolean =>
  op.capabilities.bulkBody === true || op.capabilities.maxBodyBytes !== undefined;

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
  readonly NOEMA_MAX_SMALL_BODY_BYTES?: string;
  readonly NOEMA_MAX_BODY_BYTES?: string;
  readonly NOEMA_MAX_SERVICE_BODY_BYTES?: string;
  readonly NOEMA_OPERATION_BODY_BYTES?: string;
}): BodyLimits => ({
  anonymous: bytesFrom(env.NOEMA_MAX_ANONYMOUS_BODY_BYTES, DEFAULT_BODY_LIMITS.anonymous),
  small: bytesFrom(env.NOEMA_MAX_SMALL_BODY_BYTES, DEFAULT_BODY_LIMITS.small),
  person: bytesFrom(env.NOEMA_MAX_BODY_BYTES, DEFAULT_BODY_LIMITS.person),
  service: bytesFrom(env.NOEMA_MAX_SERVICE_BODY_BYTES, DEFAULT_BODY_LIMITS.service),
  byOperation: operationLimits(env.NOEMA_OPERATION_BODY_BYTES),
});

/**
 * The most bytes this caller may send to this operation. No token: the anonymous limit everywhere. An operation that is
 * not known before the body (none named) or carries no bulk data: the small limit, for every caller. An operation people
 * call with a limit of its own: that limit, for every signed-in caller. A bulk operation: a person's limit (not on one
 * for the service only) or the service's; a service-only operation's own limit is granted only to the platform's
 * service holding all of the operation's scopes.
 */
export function bodyLimit(l: BodyLimits, who: Principal | null, op?: OperationDescriptor): number {
  const clamp = (n: number): number => Math.min(n, MAX_JSON_BYTES);
  if (!who || who === ANONYMOUS) return clamp(l.anonymous);
  if (!op || !carriesBulk(op)) return clamp(l.small);
  const own = l.byOperation?.get(op.name) ?? op.capabilities.maxBodyBytes;
  const serviceOnly = op.audiences.every(a => a === 'service');
  if (!serviceOnly && own !== undefined) return clamp(own);
  if (who.kind !== 'service') return clamp(serviceOnly ? l.small : l.person);
  const mayOwn = own !== undefined && op.authorization.scopes.required.every(s => holds(who.scopes, s));
  return clamp(mayOwn ? own : l.service);
}

/**
 * The bytes of request bodies being read or parsed, across the process: a body takes its bytes as they arrive and gives
 * them back when it is refused or once its caller has parsed it. A body that would pass `max` is refused (503).
 *
 * One caller (a principal, keyed as the rate limit keys it; every caller with no token is one) holds at most `share` of
 * it at once (phase-3 review R4-01): a quarter of the budget, or the limit of the body being read where that is larger
 * (the service's catalogue release). So one account that sends large bodies and stalls cannot take the budget from
 * everyone else: past its share its next chunk is refused (503), and the others' bodies still fit.
 */
export interface BodyBudget {
  readonly max: number;
  /** the most one caller holds at once, unless the body being read may itself be larger */
  readonly share: number;
  /** the bytes taken now, by everyone or by one caller */
  inFlight(who?: string): number;
  /** take n bytes for a caller, who may hold up to `cap`; false (and nothing taken) when that would pass max or cap */
  take(n: number, who?: string, cap?: number): boolean;
  give(n: number, who?: string): void;
}

export const DEFAULT_BODY_BUDGET = GiB;
/** the share of the budget one caller may hold at once: 1/BODY_SHARE_DIVISOR (phase-3 review R4-01) */
export const BODY_SHARE_DIVISOR = 4;
/** what a 503 for a full budget asks the caller to wait (seconds) */
export const BODY_BUDGET_RETRY_AFTER_S = 5;

export function bodyBudget(max: number): BodyBudget {
  let used = 0;
  const byWho = new Map<string, number>();
  return {
    max,
    share: Math.floor(max / BODY_SHARE_DIVISOR),
    inFlight: who => (who === undefined ? used : (byWho.get(who) ?? 0)),
    take(n, who, cap = Number.POSITIVE_INFINITY) {
      if (used + n > max) return false;
      const mine = who === undefined ? 0 : (byWho.get(who) ?? 0);
      if (who !== undefined && mine + n > cap) return false;
      used += n;
      if (who !== undefined) byWho.set(who, mine + n);
      return true;
    },
    give(n, who) {
      used = Math.max(0, used - n);
      if (who === undefined) return;
      const left = (byWho.get(who) ?? 0) - n;
      if (left > 0) byWho.set(who, left);
      else byWho.delete(who);
    },
  };
}

/**
 * NOEMA_BODY_BUDGET_BYTES: a whole number of bytes from 1, default 1 GiB; anything else keeps the default. It should be
 * above the largest limit (512 MiB, a catalogue release), and a quarter of it above a person's (250 MiB): a body larger
 * than the budget is refused with 413, as it could never fit, and a person's body larger than their share with 503 only
 * while it waits beside their other bodies (phase-3 review R4-14).
 */
export function bodyBudgetOf(env: { readonly NOEMA_BODY_BUDGET_BYTES?: string }): BodyBudget {
  const v = env.NOEMA_BODY_BUDGET_BYTES?.trim() ?? '';
  const n = /^\d{1,14}$/.test(v) ? Number(v) : Number.NaN;
  return bodyBudget(Number.isFinite(n) && n >= 1 ? n : DEFAULT_BODY_BUDGET);
}

/**
 * A body read whole (its bytes stay taken from the budget until `release`), or why it was refused. `text()` decodes it
 * once, chunk by chunk, dropping each chunk as it is decoded, so the bytes are never joined into a second buffer and
 * bytes and text are not held whole together (phase-3 review R4-14).
 */
export type BodyRead =
  | { readonly ok: true; readonly size: number; readonly text: () => string; readonly release: () => void }
  | { readonly ok: false; readonly status: 413 | 503 };

const UNLIMITED: BodyBudget = {
  max: Number.POSITIVE_INFINITY,
  share: Number.POSITIVE_INFINITY,
  inFlight: () => 0,
  take: () => true,
  give: () => undefined,
};

/**
 * A request's body, read once as it arrives: 413 when it passes `limit` bytes, or the whole budget (it could never fit);
 * 503 when the process's budget is full, or the caller `who` already holds its share of it (a quarter of the budget, or
 * `limit` where that is larger). A body whose Content-Length is over its limit is refused before a byte of it is read;
 * nothing is allocated from the declared length: the chunks are kept as they come. A refused body's stream is cancelled
 * at once; on Node the connection is then closed after the answer (src/composition/api-node.ts), never read to its end.
 */
export async function readBody(req: Request, limit: number, budget: BodyBudget = UNLIMITED, who?: string): Promise<BodyRead> {
  const header = req.headers.get('content-length')?.trim() ?? '';
  const declared = /^\d{1,16}$/.test(header) ? Number(header) : undefined;
  // a body larger than the whole budget never fits, however long the caller waits: 413, not 503 (R4-14)
  const most = Math.min(limit, budget.max);
  const cap = Math.max(budget.share, limit);
  let taken = 0;
  const refuse = async (status: 413 | 503): Promise<BodyRead> => {
    budget.give(taken, who);
    taken = 0;
    await req.body?.cancel().catch(() => undefined);
    return { ok: false, status };
  };
  if (declared !== undefined && declared > most) return refuse(413);
  if (!req.body) return { ok: true, size: 0, text: () => '', release: () => undefined };
  const reader = req.body.getReader();
  const chunks: (Uint8Array | null)[] = [];
  const stop = async (status: 413 | 503): Promise<BodyRead> => {
    chunks.length = 0;
    budget.give(taken, who);
    taken = 0;
    await reader.cancel().catch(() => undefined);
    return { ok: false, status };
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (taken + value.byteLength > most) return await stop(413);
      if (!budget.take(value.byteLength, who, cap)) return await stop(503);
      taken += value.byteLength;
      chunks.push(value);
    }
  } catch (e) {
    budget.give(taken, who);
    taken = 0;
    throw e;
  }
  const size = taken;
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    chunks.length = 0;
    budget.give(size, who);
  };
  let decoded: string | null = null;
  const text = (): string => {
    if (decoded !== null) return decoded;
    const dec = new TextDecoder('utf-8');
    let out = '';
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (!c) continue;
      out += dec.decode(c, { stream: true });
      chunks[i] = null;
    }
    out += dec.decode();
    chunks.length = 0;
    decoded = out;
    return out;
  };
  return { ok: true, size, text, release };
}
