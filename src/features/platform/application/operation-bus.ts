/**
 * The operation bus (docs/adr/011, 012): how the app, the connector and (phase 2) the HTTP API call an operation.
 *
 *   call(name, input, ctx) → OperationResult
 *     1. the operation exists (ops.unknown);
 *     2. the principal holds its scopes (auth.missing_scope) — "area:*" holds every scope of the area;
 *     3. the input matches its schema (input.invalid, params.path);
 *     4. a repeated idempotency key with the same input answers the first receipt (replayed), also while the first call
 *        is still running (it waits for it: the handler runs once); with another input, idempotency.key_conflict;
 *     5. the handler runs; a command or a job that emitted no event is a bug (invariant.failed), unless it says it
 *        changed nothing (noop: the reason `noop`);
 *     6. the answer is wrapped: data, receipt (operation, version, key, correlation id, time, events), reasons, next actions,
 *        warnings, provenance.
 * Handlers are registered per operation name by the features (settings, plugins, decision records …).
 *
 * A handler, guard or adapter that throws is answered as its error (NoemaError.from) and never kept as the key's answer,
 * so a retry with the same key runs again. The receipts are held for `receiptTtlMs` (24 h) and at most `maxReceipts`
 * keys (least recently used first out), per process: a durable store comes with a second API replica (docs/adr/029).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import type { OperationRegistry } from '../../../contracts/operations/registry.ts';
import type { OperationDescriptor } from '../../../contracts/operations/descriptor.ts';
import { checkValue } from '../../../contracts/operations/schema-check.ts';
import type { OperationResult, Reason, Warning } from '../../../contracts/result/operation-result.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { ToolCredential } from '../../../ports/tool.ts';

export interface Principal {
  readonly id: string;
  readonly kind: 'learner' | 'teacher' | 'admin' | 'agent' | 'service' | 'guardian';
  readonly scopes: readonly string[];
}
export interface CallContext {
  readonly principal: Principal;
  readonly correlationId?: string;
  readonly idempotencyKey?: string;
  /**
   * The learner's own key for a tool (docs/adr/057), for this call only: it is never part of the input, so the bus never keeps it
   * with a receipt, and the handler that reads it (learn.check_tool_task) uses it for one observation and drops it.
   */
  readonly toolCredential?: ToolCredential;
  /**
   * The address the call came from (HTTP: the client's address behind the trusted proxies), for the handlers that count a
   * caller's failures on their own (iam.child_sign_in: phase-4 review S1-19); never part of the input, never kept as is.
   */
  readonly client?: string;
}
export interface HandlerOutput<T = unknown> {
  readonly data: T;
  /** the ids of the events it emitted */
  readonly events?: readonly string[];
  readonly reasons?: readonly Reason[];
  readonly warnings?: readonly Warning[];
  readonly provenance?: { readonly [component: string]: string };
  /**
   * The command changed nothing (it was already so: a relation that was not there, a member already gone), so it
   * emits no event; the bus then answers the reason `noop` instead of invariant.failed (phase-2 review R2-S1-11).
   */
  readonly noop?: boolean;
  /**
   * The ref of what the call produced, made by the server (a draft's: docs/adr/041, 061), for the review item human
   * oversight leaves (docs/adr/024). Without one the item names the call's correlation id, which the client may choose:
   * nothing is ever settled by that (phase-3 review S1-02).
   */
  readonly oversightRef?: string;
  /**
   * What a replay of this call answers instead of `data`: a reduced copy without what was read from someone's account
   * (learn.check_tool_task: ok and found per assertion, never `got`; docs/adr/057 "The token rule", review T28). The first
   * answer, and a concurrent duplicate waiting on it, get `data`; the receipt kept for replays holds only this, marked
   * `receipt.reduced`. Absent: a replay answers `data`.
   */
  readonly replayData?: unknown;
}
export type OperationHandler = (input: never, ctx: CallContext) => AsyncResult<HandlerOutput>;

export interface OperationBus {
  handle(name: string, handler: OperationHandler): void;
  call<T = unknown>(name: string, input: unknown, ctx: CallContext): AsyncResult<OperationResult<T>>;
  /** the operations that have a handler on this bus */
  handled(): readonly string[];
}

/** whether these scopes hold one scope (an exact one, `area:*` or `*`) */
export const holds = (scopes: readonly string[], need: string): boolean =>
  scopes.includes(need) || scopes.includes(`${need.split(':')[0] ?? ''}:*`) || scopes.includes('*');

/**
 * A check every call passes once it is known to be a valid, new call (scopes held, input valid, not a replay of a key
 * already answered or running), right before its handler; and a step after it succeeded. Human oversight is one
 * (src/features/compliance/application/audit.ts).
 */
export interface CallGuard {
  /** An error stops the call with it (it is not kept as the key's answer). */
  before(d: OperationDescriptor, input: unknown, ctx: CallContext): AsyncResult<void>;
  /** `ref`: the handler's oversightRef (HandlerOutput), the ref a review item names. */
  after(d: OperationDescriptor, input: unknown, ctx: CallContext, result: OperationResult, ref?: string): Promise<void>;
  /** The call was let through but its handler failed (an error, or a throw): undo what `before` spent. Never fails the call. */
  failed?(d: OperationDescriptor, input: unknown, ctx: CallContext, error: NoemaError): Promise<void>;
}

export function createOperationBus(deps: {
  readonly registry: OperationRegistry;
  readonly clock: Pick<Clock, 'now'>;
  readonly newId: () => string;
  readonly guard?: CallGuard;
  /** how long a receipt answers a replay (default 24 h) */
  readonly receiptTtlMs?: number;
  /** how many receipts are kept at most (default 10 000; the least recently used goes first) */
  readonly maxReceipts?: number;
}): OperationBus {
  const handlers = new Map<string, OperationHandler>();
  const ttl = deps.receiptTtlMs ?? 24 * 3600_000;
  const max = Math.max(1, deps.maxReceipts ?? 10_000);
  // insertion order is the LRU order: a read moves the key to the end
  const receipts = new Map<string, { readonly input: string; readonly result: OperationResult; readonly at: number }>();
  const receipt = (key: string): { readonly input: string; readonly result: OperationResult } | null => {
    const seen = receipts.get(key);
    if (!seen) return null;
    receipts.delete(key);
    if (deps.clock.now() - seen.at > ttl) return null;
    receipts.set(key, seen);
    return seen;
  };
  const keep = (key: string, input: string, result: OperationResult): void => {
    receipts.delete(key);
    receipts.set(key, { input, result, at: deps.clock.now() });
    while (receipts.size > max) {
      const oldest = receipts.keys().next();
      if (oldest.done) break;
      receipts.delete(oldest.value);
    }
  };
  /** a call's answer, and what its receipt keeps for a replay (the same, or reduced: HandlerOutput.replayData) */
  type Answered = { readonly result: OperationResult; readonly kept: OperationResult };
  const running = new Map<string, { readonly input: string; readonly done: AsyncResult<Answered> }>();
  const replay = <T>(r: OperationResult): OperationResult<T> => ({ ...r, receipt: { ...r.receipt, replayed: true } }) as OperationResult<T>;
  return {
    handle(name, handler) {
      handlers.set(name, handler);
    },
    handled: () => [...handlers.keys()].sort(),
    async call<T>(name: string, input: unknown, ctx: CallContext): AsyncResult<OperationResult<T>> {
      const found = deps.registry.describe(name);
      if (!found.ok) return found;
      const d = found.value;
      const need = d.authorization.scopes;
      const missing = need.required.filter(s => !holds(ctx.principal.scopes, s));
      if (need.match === 'all' ? missing.length > 0 : missing.length === need.required.length)
        return err(new NoemaError('auth.missing_scope', `${name} needs ${missing.join(', ')}`, { params: { scope: missing[0] ?? '' } }));
      const issues = checkValue(d.input, input);
      if (issues.length)
        return err(
          new NoemaError('input.invalid', `${name}: ${issues[0]?.rule ?? ''} at ${issues[0]?.path ?? ''}`, {
            params: { path: issues[0]?.path ?? '/', rule: issues[0]?.rule ?? '' },
          }),
        );
      const key = ctx.idempotencyKey && d.kind !== 'query' ? `${ctx.principal.id}|${name}|${ctx.idempotencyKey}` : null;
      const body = JSON.stringify(input);
      const conflict = (): Result<never> => err(new NoemaError('idempotency.key_conflict', `${name}: the key was used with another input`));
      if (key) {
        const seen = receipt(key);
        if (seen) return seen.input === body ? ok(replay<T>(seen.result)) : conflict();
        const first = running.get(key);
        if (first) {
          if (first.input !== body) return conflict();
          const r = await first.done;
          return r.ok ? ok(replay<T>(r.value.result)) : r;
        }
      }
      const attempt = async (): AsyncResult<Answered> => {
        const handler = handlers.get(name);
        if (!handler) return err(new NoemaError('dependency.unavailable', `${name} is not available here`, { params: { name } }));
        if (deps.guard) {
          const allowed = await deps.guard.before(d, input, ctx);
          if (!allowed.ok) return allowed;
        }
        // a failed run gives back what the guard spent (an approval: phase-2 review S1-25)
        const failed = async (e: NoemaError): Promise<void> => {
          await deps.guard?.failed?.(d, input, ctx, e).catch(() => undefined);
        };
        let out: Result<HandlerOutput>;
        try {
          out = await handler(input as never, ctx);
        } catch (thrown) {
          await failed(NoemaError.from(thrown));
          throw thrown;
        }
        if (!out.ok) {
          await failed(out.error);
          return out;
        }
        const events = out.value.events ?? [];
        const noop = out.value.noop === true && events.length === 0;
        if (d.kind !== 'query' && events.length === 0 && !noop) {
          const broken = new NoemaError('invariant.failed', `invariant failed: ${name} emitted no event`);
          // the approval it spent is given back, as for any failed run (R2-S1-17)
          await failed(broken);
          return err(broken);
        }
        const result: OperationResult = Object.freeze({
          data: out.value.data,
          receipt: Object.freeze({
            operation: d.name,
            version: d.version,
            ...(ctx.idempotencyKey ? { idempotencyKey: ctx.idempotencyKey } : {}),
            correlationId: ctx.correlationId ?? deps.newId(),
            at: new Date(deps.clock.now()).toISOString(),
            events: Object.freeze([...events]),
            replayed: false,
          }),
          reasons: noop ? [...(out.value.reasons ?? []), { code: 'noop' }] : (out.value.reasons ?? []),
          nextActions: d.nextActions ?? [],
          warnings: out.value.warnings ?? [],
          provenance: out.value.provenance ?? {},
        });
        const reduce = (r: OperationResult): Answered =>
          out.value.replayData === undefined
            ? { result: r, kept: r }
            : {
                result: r,
                kept: Object.freeze({ ...r, data: out.value.replayData, receipt: Object.freeze({ ...r.receipt, reduced: true }) }),
              };
        if (deps.guard) {
          // the handler's change is committed: a failing after-step must not answer an error for it
          try {
            await deps.guard.after(d, input, ctx, result, out.value.oversightRef);
          } catch {
            return ok(reduce(Object.freeze({ ...result, warnings: [...result.warnings, { code: 'oversight.not_recorded' }] })));
          }
        }
        return ok(reduce(result));
      };
      const run = async (): AsyncResult<Answered> => {
        try {
          return await attempt();
        } catch (thrown) {
          return err(NoemaError.from(thrown));
        }
      };
      if (!key) {
        const r = await run();
        return (r.ok ? ok(r.value.result) : r) as Result<OperationResult<T>>;
      }
      const done = run();
      running.set(key, { input: body, done });
      try {
        const r = await done;
        // the receipt map keeps the reduced answer only (never what was read from someone's account)
        if (r.ok) keep(key, body, r.value.kept);
        return (r.ok ? ok(r.value.result) : r) as Result<OperationResult<T>>;
      } finally {
        running.delete(key);
      }
    },
  };
}
