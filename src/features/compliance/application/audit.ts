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
  /**
   * Since when every entry must be anchored (epoch ms; NOEMA_AUDIT_ANCHORED_SINCE, kept outside the database, R2-S1-04).
   * Unset: from the tenant's first anchor (anchors deleted wholesale then go unseen; the worker's log still has them).
   */
  readonly anchoredSince?: number | null;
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

  bus.handle('audit.verify_chain', async (input: { tenantId: string; afterSeq?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const now = d.now();
      const allowed = await check(tx, ctx.principal.id, 'audit.read', { tenantId: input.tenantId }, { now });
      if (!allowed.ok) return allowed;
      // where this call starts: the chain's start, or (S1-27) after the entry a previous call ended with
      let from: { seq: number; hash: string } | undefined;
      if (input.afterSeq !== undefined && input.afterSeq > 0) {
        const at = (await tx.audit.search(input.tenantId, { limit: 1, afterSeq: input.afterSeq - 1 }))[0];
        if (!at || at.seq !== input.afterSeq)
          return ok({ data: { ok: false, checked: 0, head: '0'.repeat(64), broken: { seq: input.afterSeq, problem: 'gap' } } });
        from = { seq: at.seq, hash: at.hash };
      }
      // every anchor, each checked where the walk meets its entry, and each entry anchored in time (R2-S1-04)
      const anchors = await tx.audit.anchors(input.tenantId);
      // entries after this time must be anchored: NOEMA_AUDIT_ANCHORED_SINCE (outside the database), else the tenant's first anchor
      const mustFrom = d.anchoredSince ?? anchors[0]?.at ?? Number.POSITIVE_INFINITY;
      let ai = 0;
      let unanchored: number | null = null;
      let lastAnchor: { seq: number; at: number; ok: boolean } | null = null;
      let checked = 0;
      for (let pages = 0; ; pages++) {
        if (pages >= VERIFY_PAGES && from)
          // a long chain is checked in parts (S1-27): call again with afterSeq = next
          return ok({ data: { ok: true, checked, head: from.hash, next: from.seq, ...(lastAnchor ? { anchor: view2(lastAnchor) } : {}) } });
        const rows = await tx.audit.search(input.tenantId, { limit: PAGE, ...(from ? { afterSeq: from.seq } : {}) });
        const r = verifyChain(input.tenantId, rows, from);
        checked += r.checked;
        if (!r.ok) return ok({ data: { ...r, checked } });
        for (const e of rows) {
          while (ai < anchors.length && (anchors[ai]?.seq ?? 0) < e.seq) ai++;
          const a = anchors[ai];
          if (a && a.seq === e.seq) {
            const holds = anchorHolds(a, e, d.anchorKey ?? null);
            lastAnchor = { seq: a.seq, at: a.at, ok: holds };
            if (!holds)
              return ok({ data: { ...r, ok: false, checked, anchor: view2(lastAnchor), broken: { seq: a.seq, problem: 'anchor' } } });
          }
          // the anchor that covers this entry came within the grace, or none is due yet
          if (unanchored === null && e.at >= mustFrom) {
            const late = a ? a.at > e.at + ANCHOR_GRACE_MS : e.at < now - ANCHOR_GRACE_MS;
            if (late) unanchored = e.seq;
          }
        }
        const last = rows.at(-1);
        if (rows.length < PAGE || !last) {
          const head = r.head;
          if (unanchored !== null)
            return ok({
              data: {
                ok: false,
                checked,
                head,
                ...(lastAnchor ? { anchor: view2(lastAnchor) } : {}),
                broken: { seq: unanchored, problem: 'unanchored' },
              },
            });
          return ok({ data: { ok: true, checked, head, ...(lastAnchor ? { anchor: view2(lastAnchor) } : {}) } });
        }
        from = { seq: last.seq, hash: last.hash };
      }
    }),
  );
}

/** an anchor as audit.verify_chain shows it */
const view2 = (a: { seq: number; at: number; ok: boolean }): Record<string, unknown> => ({
  seq: a.seq,
  at: new Date(a.at).toISOString(),
  ok: a.ok,
});
/** the worker anchors hourly: an entry's anchor may come this much later before it counts as missing (R2-S1-04) */
export const ANCHOR_GRACE_MS = 6 * 3_600_000;
/** pages of PAGE entries one call checks before it answers `next` (S1-27) */
const VERIFY_PAGES = 20;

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

/**
 * What the person who approves an `approve` call reads of it (review S2-R2-05): the input's fields its descriptor names
 * (`risk.approverReads`: whom a message goes to and its text), as given; null when it names none, so the item is the
 * managers' alone.
 */
export function approverCopy(desc: Pick<OperationDescriptor, 'risk'>, input: unknown): Record<string, unknown> | null {
  const fields = desc.risk?.approverReads;
  if (!fields?.length) return null;
  const from = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const f of fields) if (from[f] !== undefined) out[f] = from[f];
  return out;
}

/** how long a manager's rejection stands before the same call may be queued again (phase-2 review S1-25) */
export const REJECTION_COOL_OFF_MS = 24 * 3_600_000;

/**
 * Human oversight as the server bus's guard (docs/adr/024): it runs after the bus checked the scopes and the input and
 * answered replays of an idempotency key, so a retry of an approved call gets its receipt and an invalid call queues
 * nothing.
 *
 *  · approve: an agent's call waits in the queue until a manager approves that very call (operation + input hash) — or,
 *    for an operation whose approver reads the call (`risk.approverReads`: a message), the person the agent acted for;
 *    the next identical call then runs once. One item per open call: the store takes a lock on the call's fingerprint.
 *  · review: it runs, and an item that names its result (the ref the handler made for it, else the receipt's
 *    correlation id) waits for a person; publishing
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
    input: unknown = null,
  ): OversightItem => {
    const copy = kind === 'approve' ? approverCopy(desc, input) : null;
    return {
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
      ...(copy ? { decider: 'requester' as const, copy } : {}),
    };
  };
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
        const item = newItem(tenantId, 'approve', desc, hash, person, null, input);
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
    async after(desc, input, ctx, result, ref) {
      const tenantId = tenantOf(input);
      if (oversightOf(desc, ctx.principal.kind) !== 'review' || !tenantId) return;
      const person = ctx.principal.id;
      await d.transact(person, async tx => {
        // a draft already waiting for review under this ref, from this person, is not queued twice: an agent that makes a
        // plan and then changes it leaves one item, which publishing or discarding the draft settles (S1R2-08)
        if (
          ref !== undefined &&
          (await tx.oversight.pending(tenantId)).some(i => i.kind === 'review' && i.resultRef === ref && i.requestedBy === person)
        )
          return;
        // the server's ref of what the call produced (a draft's) when it gives one; else the call's correlation id, which
        // the client may choose, so nothing settles an item by it (phase-3 review S1-02)
        const item = newItem(tenantId, 'review', desc, inputHash(desc.name, input), person, ref ?? result.receipt.correlationId);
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
    // the person an agent acted for decides the items of theirs whose approver reads the call (an agent's message: review
    // S2-R2-05), as a manager does; every other item is the managers'
    const own = (await tx.oversight.pending(tenantId)).find(i => i.id === itemId && i.requestedBy === person && i.decider === 'requester');
    if (!own) {
      const allowed = await check(tx, person, 'oversight.decide', { tenantId }, { now: d.now() }, 'oversight_item');
      if (!allowed.ok) return allowed;
    }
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
  // what the approver approves (review S2-R2-05): whom an agent's message goes to and its text, and who may decide it
  ...(i.copy ? { input: i.copy } : {}),
  ...(i.decider === 'requester' ? { requesterDecides: true } : {}),
});

/**
 * The oversight queue for the screens (UI-2): a member lists what waits (managers all, anyone else their own), with what
 * an approver reads of a message; a manager decides, and the person an agent acted for decides their agent's messages.
 */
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
