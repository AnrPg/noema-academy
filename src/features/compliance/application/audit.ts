/**
 * The audit log and human oversight on the server (plan X1-AUD, docs/adr/023, 024).
 *
 *  · `record` appends an entry in the caller's unit of work, so the entry commits with the change it records.
 *  · audit.search and audit.verify_chain read a tenant's log (its managers: authorize() action audit.read).
 *  · `withOversight` wraps the server's bus: an agent's or a service's call to an operation whose descriptor says
 *    `approve` waits in the queue (human.approval_required, with the item's id) until a manager approves that very call;
 *    the next identical call then runs once. `review` runs and leaves an item for a person to see the result first.
 *  · `decideOversight` is how a manager approves or rejects (the screens come in UI-2).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { OperationRegistry } from '../../../contracts/operations/registry.ts';
import type { OperationResult } from '../../../contracts/result/operation-result.ts';
import type { AuditOutcome } from '../../../contracts/audit.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { verifyChain, type AuditEntry } from '../domain/audit.ts';
import { inputHash, oversightOf } from '../domain/oversight.ts';
import { check } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

export interface RecordArgs {
  readonly tenantId: string;
  readonly action: string;
  readonly target?: string | null;
  readonly outcome: AuditOutcome;
  readonly reasons?: readonly string[];
}

/** Append one entry for the person of the unit of work (nothing for an unknown tenant: see AuditStore.append). */
export const record = (tx: TenancyTx, ctx: CallContext, at: number, a: RecordArgs): Promise<AuditEntry | null> =>
  tx.audit.append(
    {
      tenantId: a.tenantId,
      action: a.action,
      target: a.target ?? null,
      outcome: a.outcome,
      reasons: [...(a.reasons ?? [])],
      correlationId: ctx.correlationId ?? null,
    },
    at,
  );

export interface AuditDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
}

const iso = (t: number): string => new Date(t).toISOString();
const view = (e: AuditEntry): Record<string, unknown> => ({
  seq: e.seq,
  at: iso(e.at),
  actorId: e.actorId,
  actorKind: e.actorKind,
  action: e.action,
  ...(e.target !== null ? { target: e.target } : {}),
  outcome: e.outcome,
  reasons: e.reasons,
  ...(e.correlationId !== null ? { correlationId: e.correlationId } : {}),
  prevHash: e.prevHash,
  hash: e.hash,
});
const PAGE = 500;

export function handleAuditOperations(bus: OperationBus, d: AuditDeps): void {
  bus.handle(
    'audit.search',
    async (
      input: { tenantId: string; actorId?: string; action?: string; outcome?: AuditOutcome; afterSeq?: number; limit?: number },
      ctx,
    ) =>
      d.transact(ctx.principal.id, async tx => {
        const allowed = await check(tx, ctx.principal.id, 'audit.read', { tenantId: input.tenantId }, { now: d.now() });
        if (!allowed.ok) return allowed;
        const limit = input.limit ?? 100;
        const rows = await tx.audit.search(input.tenantId, {
          limit: limit + 1,
          ...(input.actorId !== undefined ? { actorId: input.actorId } : {}),
          ...(input.action !== undefined ? { action: input.action } : {}),
          ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
          ...(input.afterSeq !== undefined ? { afterSeq: input.afterSeq } : {}),
        });
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return ok({ data: { entries: page.map(view), ...(rows.length > limit && last ? { next: last.seq } : {}) } });
      }),
  );

  bus.handle('audit.verify_chain', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'audit.read', { tenantId: input.tenantId }, { now: d.now() });
      if (!allowed.ok) return allowed;
      // page through the whole chain, each page checked from where the one before ended
      let from: { seq: number; hash: string } | undefined;
      let checked = 0;
      for (;;) {
        const rows = await tx.audit.search(input.tenantId, { limit: PAGE, ...(from ? { afterSeq: from.seq } : {}) });
        const r = verifyChain(input.tenantId, rows, from);
        checked += r.checked;
        if (!r.ok || rows.length < PAGE) return ok({ data: { ...r, checked } });
        const last = rows.at(-1);
        if (!last) return ok({ data: { ...r, checked } });
        from = { seq: last.seq, hash: last.hash };
      }
    }),
  );
}

export interface OversightDeps {
  readonly registry: OperationRegistry;
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const tenantOf = (input: unknown): string | null => {
  const t = input && typeof input === 'object' ? (input as Record<string, unknown>)['tenantId'] : undefined;
  return typeof t === 'string' ? t : null;
};
const waiting = (operation: string, itemId: string | null, why: string): NoemaError =>
  new NoemaError('human.approval_required', `${operation} waits for a person to approve it (${why})`, {
    params: { operation, ...(itemId ? { itemId } : {}) },
  });

/** The server's bus with human oversight in front of it (docs/adr/024). */
export function withOversight(inner: OperationBus, d: OversightDeps): OperationBus {
  return {
    handle: (name, handler) => {
      inner.handle(name, handler);
    },
    handled: () => inner.handled(),
    async call<T = unknown>(name: string, input: unknown, ctx: CallContext): Promise<Result<OperationResult<T>>> {
      const desc = d.registry.describe(name);
      const kind = desc.ok ? oversightOf(desc.value, ctx.principal.kind) : null;
      if (!kind) return inner.call<T>(name, input, ctx);
      const tenantId = tenantOf(input);
      // a call that names no tenant has no one to approve it: it does not run for an agent or a service
      if (!tenantId) return err(waiting(name, null, 'no tenant to ask'));
      const person = ctx.principal.id;
      const hash = inputHash(name, input);
      if (kind === 'approve') {
        const decided = await d.transact(person, async tx => {
          const own = await tx.oversight.findOwn(tenantId, name, hash);
          if (own?.status === 'approved' && (await tx.oversight.use(own.id))) return { run: true as const, id: own.id };
          if (own?.status === 'pending') return { run: false as const, id: own.id };
          const id = `ov_${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`;
          await tx.oversight.enqueue({
            id,
            tenantId,
            kind,
            operation: name,
            inputHash: hash,
            requestedBy: person,
            status: 'pending',
            decidedBy: null,
            createdAt: d.now(),
            decidedAt: null,
          });
          await record(tx, ctx, d.now(), { tenantId, action: name, target: id, outcome: 'queued', reasons: ['approve'] });
          return { run: false as const, id };
        });
        return decided.run ? inner.call<T>(name, input, ctx) : err(waiting(name, decided.id, 'approve'));
      }
      // review: it runs, and its result waits for a person before a learner sees it
      const r = await inner.call<T>(name, input, ctx);
      if (r.ok)
        await d.transact(person, async tx => {
          const id = `ov_${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`;
          await tx.oversight.enqueue({
            id,
            tenantId,
            kind,
            operation: name,
            inputHash: hash,
            requestedBy: person,
            status: 'pending',
            decidedBy: null,
            createdAt: d.now(),
            decidedAt: null,
          });
          await record(tx, ctx, d.now(), { tenantId, action: name, target: id, outcome: 'queued', reasons: ['review'] });
        });
      return r;
    },
  };
}

/** A manager approves or rejects a waiting item; the decision is audited. */
export async function decideOversight(
  d: Pick<OversightDeps, 'transact' | 'now'>,
  ctx: CallContext,
  tenantId: string,
  itemId: string,
  status: 'approved' | 'rejected',
): Promise<Result<true>> {
  const person = ctx.principal.id;
  return d.transact(person, async tx => {
    const allowed = await check(tx, person, 'oversight.decide', { tenantId }, { now: d.now() }, 'oversight_item');
    if (!allowed.ok) return allowed;
    const done = await tx.oversight.decide(itemId, status, d.now());
    if (!done)
      return err(new NoemaError('state.not_found', `no pending item ${itemId}`, { params: { entity: 'oversight_item', id: itemId } }));
    await record(tx, ctx, d.now(), { tenantId, action: 'oversight.decide', target: itemId, outcome: 'ok', reasons: [status] });
    return ok(true as const);
  });
}
