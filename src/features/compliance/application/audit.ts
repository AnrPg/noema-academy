/**
 * The audit log and human oversight on the server (plan X1-AUD, docs/adr/023, 024).
 *
 *  · `record` appends an entry in the caller's unit of work, so the entry commits with the change it records.
 *  · audit.search and audit.verify_chain read a tenant's log (its managers: authorize() action audit.read).
 *  · `oversightGuard` is the server bus's guard: an agent's call to an operation whose descriptor says `approve` waits in
 *    the queue (human.approval_required, with the item's id) until a manager approves that very call; the next
 *    identical call then runs once. `review` runs and leaves an item for a person to see the result first.
 *  · `decideOversight` is how a manager approves or rejects (the screens come in UI-2).
 *  · audit.list_oversight and audit.decide_oversight serve the queue to the screens of UI-2 (`handleOversightOperations`).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { AuditAnchor, AuditOutcome } from '../../../contracts/audit.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { anchorHolds, signAnchor, verifyChain, type AuditEntry } from '../domain/audit.ts';
import type { AuditAnchorQueue } from '../../../ports/audit.ts';
import { inputHash, oversightOf } from '../domain/oversight.ts';
import { check } from '../../identity/application/access.ts';
import type { CallContext, CallGuard, OperationBus } from '../../platform/application/operation-bus.ts';
import type { OperationDescriptor } from '../../../contracts/operations/descriptor.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { OversightItem } from '../../../contracts/audit.ts';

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
  /** the key the worker signs the chains' anchors with (NOEMA_AUDIT_ANCHOR_KEY; null: anchors compared by hash only) */
  readonly anchorKey?: string | null;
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
        if (!r.ok) return ok({ data: { ...r, checked } });
        const last = rows.at(-1);
        if (rows.length < PAGE || !last) {
          // the newest anchor (S1-09): a chain rewritten in the database still links, but its anchored entry changed
          const anchor = await tx.audit.latestAnchor(input.tenantId);
          if (!anchor) return ok({ data: { ...r, checked } });
          const at = (await tx.audit.search(input.tenantId, { limit: 1, afterSeq: anchor.seq - 1 }))[0];
          const holds = anchorHolds(anchor, at, d.anchorKey ?? null);
          const seen = { seq: anchor.seq, at: new Date(anchor.at).toISOString(), ok: holds };
          return ok({
            data: holds
              ? { ...r, checked, anchor: seen }
              : { ...r, ok: false, checked, anchor: seen, broken: { seq: anchor.seq, problem: 'anchor' } },
          });
        }
        from = { seq: last.seq, hash: last.hash };
      }
    }),
  );
}

export interface OversightDeps {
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

const AUTOMATED: ReadonlySet<string> = new Set(['agent', 'service']);

/** how long a manager's rejection stands before the same call may be queued again (phase-2 review S1-25) */
export const REJECTION_COOL_OFF_MS = 24 * 3_600_000;

/**
 * Human oversight as the server bus's guard (docs/adr/024): it runs after the bus checked the scopes and the input and
 * answered replays of an idempotency key, so a retry of an approved call gets its receipt and an invalid call queues
 * nothing.
 *
 *  · approve: an agent's call waits in the queue until a manager approves that very call (operation + input hash);
 *    the next identical call then runs once. One item per open call: the store takes a lock on the call's fingerprint.
 *  · review: it runs, and an item that names its result (the receipt's correlation id) waits for a person; publishing
 *    such a result to a learner waits for that item (the first review operation brings its gate).
 *  · A service principal is not a member of the tenant, so it has no queue of its own yet: its call waits, and a
 *    person makes it.
 */
export function oversightGuard(d: OversightDeps): CallGuard {
  const newItem = (
    tenantId: string,
    kind: 'approve' | 'review',
    desc: OperationDescriptor,
    hash: string,
    person: string,
    resultRef: string | null,
  ) => ({
    id: `ov_${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`,
    tenantId,
    kind,
    operation: desc.name,
    inputHash: hash,
    requestedBy: person,
    status: 'pending' as const,
    decidedBy: null,
    createdAt: d.now(),
    decidedAt: null,
    resultRef,
  });
  // the approval a call spent, given back when its run fails (S1-25)
  const spent = new WeakMap<object, { readonly id: string; readonly person: string }>();
  return {
    async failed(_desc, _input, ctx) {
      const s = spent.get(ctx);
      if (!s) return;
      spent.delete(ctx);
      await d.transact(s.person, tx => tx.oversight.restore(s.id));
    },
    async before(desc, input, ctx) {
      const kind = oversightOf(desc, ctx.principal.kind);
      if (!kind) return ok(undefined);
      const tenantId = tenantOf(input);
      // a call that names no tenant has no one to approve it: it does not run for an agent or a service
      if (!tenantId) return err(waiting(desc.name, null, 'no tenant to ask'));
      if (ctx.principal.kind === 'service') return err(waiting(desc.name, null, 'a service has no queue; a person makes this call'));
      if (kind === 'review') return ok(undefined);
      const person = ctx.principal.id;
      const hash = inputHash(desc.name, input);
      const decided = await d.transact(person, async tx => {
        const own = await tx.oversight.findOwn(tenantId, desc.name, hash);
        if (own?.status === 'approved' && (await tx.oversight.use(own.id))) return { run: true as const, id: own.id };
        if (own?.status === 'pending') return { run: false as const, id: own.id };
        // a manager said no: the same call is not queued again until the cooling-off ends
        const no = await tx.oversight.lastRejected(tenantId, desc.name, hash);
        if (no?.decidedAt != null && d.now() - no.decidedAt < REJECTION_COOL_OFF_MS)
          return { run: false as const, id: no.id, rejected: true as const };
        const item = newItem(tenantId, 'approve', desc, hash, person, null);
        await tx.oversight.enqueue(item);
        await record(tx, ctx, d.now(), { tenantId, action: desc.name, target: item.id, outcome: 'queued', reasons: ['approve'] });
        return { run: false as const, id: item.id };
      });
      if (decided.run) {
        spent.set(ctx, { id: decided.id, person });
        return ok(undefined);
      }
      if ('rejected' in decided)
        return err(
          new NoemaError('auth.forbidden', `${desc.name}: a manager rejected this call; it is not queued again for a day`, {
            params: { action: desc.name, reason: 'oversight_rejected', itemId: decided.id },
          }),
        );
      return err(waiting(desc.name, decided.id, 'approve'));
    },
    async after(desc, input, ctx, result) {
      const tenantId = tenantOf(input);
      if (oversightOf(desc, ctx.principal.kind) !== 'review' || !tenantId) return;
      const person = ctx.principal.id;
      await d.transact(person, async tx => {
        const item = newItem(tenantId, 'review', desc, inputHash(desc.name, input), person, result.receipt.correlationId);
        await tx.oversight.enqueue(item);
        await record(tx, ctx, d.now(), { tenantId, action: desc.name, target: item.id, outcome: 'queued', reasons: ['review'] });
      });
    },
  };
}

/**
 * A manager approves or rejects a waiting item of their tenant; the decision is audited. Only a person decides. With
 * `newId`, the decision is also told as the event OversightDecided (in the same unit of work).
 */
export async function decideOversight(
  d: Pick<OversightDeps, 'transact' | 'now'> & { readonly newId?: () => string },
  ctx: CallContext,
  tenantId: string,
  itemId: string,
  status: 'approved' | 'rejected',
): Promise<Result<true>> {
  const r = await decide(d, ctx, tenantId, itemId, status);
  return r.ok ? ok(true as const) : r;
}

/** decideOversight's work; → the ids of the events it told */
async function decide(
  d: Pick<OversightDeps, 'transact' | 'now'> & { readonly newId?: () => string },
  ctx: CallContext,
  tenantId: string,
  itemId: string,
  status: 'approved' | 'rejected',
): Promise<Result<readonly string[]>> {
  if (AUTOMATED.has(ctx.principal.kind))
    return err(new NoemaError('auth.forbidden', 'only a person decides an oversight item', { params: { action: 'oversight.decide' } }));
  const person = ctx.principal.id;
  return d.transact(person, async tx => {
    const allowed = await check(tx, person, 'oversight.decide', { tenantId }, { now: d.now() }, 'oversight_item');
    if (!allowed.ok) return allowed;
    const done = await tx.oversight.decide(tenantId, itemId, status, d.now());
    if (!done)
      return err(new NoemaError('state.not_found', `no pending item ${itemId}`, { params: { entity: 'oversight_item', id: itemId } }));
    await record(tx, ctx, d.now(), { tenantId, action: 'oversight.decide', target: itemId, outcome: 'ok', reasons: [status] });
    if (d.newId) {
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/audit',
        type: 'noema.audit.OversightDecided.v1',
        subject: itemId,
        time: iso(d.now()),
        datacontenttype: 'application/json',
        tenantid: tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId, itemId, decision: status },
      };
      await tx.outbox.append([e]);
      return ok([e.id]);
    }
    return ok([]);
  });
}

const itemView = (i: OversightItem): Record<string, unknown> => ({
  id: i.id,
  kind: i.kind,
  operation: i.operation,
  requestedBy: i.requestedBy,
  createdAt: iso(i.createdAt),
  ...(i.resultRef !== null ? { resultRef: i.resultRef } : {}),
});

/** The oversight queue for the screens (UI-2): a member lists what waits (managers all, anyone else their own); a manager decides. */
export function handleOversightOperations(bus: OperationBus, d: OversightDeps): void {
  bus.handle('audit.list_oversight', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.read', { tenantId: input.tenantId }, { now: d.now() });
      if (!allowed.ok) return allowed;
      return ok({ data: { items: (await tx.oversight.pending(input.tenantId)).map(itemView) } });
    }),
  );
  bus.handle('audit.decide_oversight', async (input: { tenantId: string; itemId: string; decision: 'approved' | 'rejected' }, ctx) => {
    const r = await decide(d, ctx, input.tenantId, input.itemId, input.decision);
    return r.ok ? ok({ data: { itemId: input.itemId, decision: input.decision }, events: [...r.value] }) : r;
  });
}

/**
 * The worker's anchoring (hourly; S1-09): every tenant whose head has no anchor yet gets one, signed with the key, and
 * each anchor kept is told to `told` (the worker logs its MAC outside the database, so anchors deleted there can be
 * found missing). The number anchored.
 */
export async function anchorChains(
  q: AuditAnchorQueue,
  key: string,
  now: number,
  limit = 500,
  told: (a: AuditAnchor) => void = () => undefined,
): Promise<number> {
  let n = 0;
  for (const h of await q.unanchored(limit)) {
    const a = signAnchor(key, { ...h, at: now });
    if (await q.put(a)) {
      n++;
      told(a);
    }
  }
  return n;
}
