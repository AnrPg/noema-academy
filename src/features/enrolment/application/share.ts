/**
 * The share contract on the operation bus (plan E1-SHARE, docs/adr/018): learn.set_share_contract,
 * learn.get_share_contract, learn.share_events, learn.get_shared_events, enrol.portability_preview and
 * enrol.export_my_learning, in the caller's unit of work.
 *
 *  · The five steps: a teacher of the enrolment's class (or a manager) proposes; the learner sees it; the learner accepts
 *    (with their consent to learning_data in force) or declines; the device sends what it covers; the learner, a teacher
 *    or a manager ends it. Its time running out, the enrolment ending or the consent withdrawn stop it too.
 *  · Nothing outside the contract reaches the server: the device filters (src/features/study/domain/share/filter.ts),
 *    and the server checks each event again and refuses a batch with anything it does not cover.
 *  · What the teacher sees, the learner sees: both read the same shared events and the same totals.
 *  · Nobody writes while their erasure is open (ShareStore.writable, first in the unit of work).
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  covers,
  EXPORT_PAGE,
  MAX_EXPORT_PAGE,
  shareState,
  type ShareableType,
  type ShareContract,
  type SharedEvent,
  type ShareDetail,
  type ShareState,
  type ShareStatus,
} from '../../../contracts/share.ts';
import type { ShareTotals } from '../../../ports/share.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { tell } from '../../communication/application/notify.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayEndShare, mayProposeShare, mayReadShares, type ShareRefusal } from '../domain/share.ts';

export interface ShareDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

interface Terms {
  readonly subjects: readonly string[];
  readonly types: readonly ShareableType[];
  readonly detail: ShareDetail;
  readonly from?: string;
  readonly days?: number;
}
interface Outgoing {
  readonly eventId: string;
  readonly type: ShareableType;
  readonly subject?: string;
  readonly item?: string;
  readonly day: string;
  readonly hlc: string;
  readonly data: Record<string, unknown>;
}

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const EVENT_ID = /^[A-Za-z0-9_-]{1,100}$/;
const AGGREGATE_ID = /^agg:(\d{4}-\d{2}-\d{2}):([A-Za-z0-9_.:-]*):([a-z_.]+)$/;
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** Does an event fit the contract: covered by it, in the contract's detail; a daily total names its day, scope and type
 *  in its id and carries counts only (no item, nothing but count, and for answers how many were right). */
function fits(c: ShareContract, e: Outgoing): boolean {
  const agg = AGGREGATE_ID.exec(e.eventId);
  if ((agg !== null) !== (c.detail === 'aggregate')) return false;
  if (!agg) return covers(c, e);
  const [, day, scope, type] = agg;
  if (day !== e.day || type !== e.type || e.item !== undefined || (e.subject !== undefined && e.subject !== scope)) return false;
  // the row names its subject (or Roadmap) in its id: that is what the terms must cover
  if (!covers(c, { type: e.type, subject: scope, hlc: e.hlc })) return false;
  const keys = Object.keys(e.data);
  const n = e.data['count'];
  if (!count(n) || n < 1) return false;
  if (e.type === 'answer.given') {
    const right = e.data['correct'];
    return keys.length === 2 && count(right) && right <= n;
  }
  return keys.length === 1;
}

const totalsView = (t: readonly ShareTotals[]) => t.map(x => ({ type: x.type, count: x.count, lastAt: iso(x.lastAt) }));
const view = (c: ShareContract, state: ShareState, totals: readonly ShareTotals[] | null): Record<string, unknown> => ({
  id: c.id,
  tenantId: c.tenantId,
  enrolmentId: c.enrolmentId,
  personId: c.personId,
  ...(c.classId !== null ? { classId: c.classId } : {}),
  subjects: c.subjects,
  types: c.types,
  detail: c.detail,
  from: iso(c.from),
  ...(c.until !== null ? { until: iso(c.until) } : {}),
  state,
  proposedBy: c.proposedBy,
  proposedAt: iso(c.proposedAt),
  ...(c.acceptedAt !== null ? { acceptedAt: iso(c.acceptedAt) } : {}),
  ...(c.endedAt !== null ? { endedAt: iso(c.endedAt) } : {}),
  ...(totals ? { seen: totalsView(totals) } : {}),
});
const sharedView = (e: SharedEvent): Record<string, unknown> => ({
  contractId: e.contractId,
  enrolmentId: e.enrolmentId,
  eventId: e.eventId,
  type: e.type,
  ...(e.subject !== null ? { subject: e.subject } : {}),
  ...(e.item !== null ? { item: e.item } : {}),
  day: e.day,
  hlc: e.hlc,
  detail: e.detail,
  data: e.data,
  receivedAt: iso(e.receivedAt),
});

export function handleShareOperations(bus: OperationBus, d: ShareDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id: string): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/share',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const notFound = (entity: string, id: string): NoemaError =>
    new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity } });
  const refusal = (action: string, no: ShareRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });
  const constraint = (rule: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule } });

  /** a contract's state now, and whether its enrolment still runs */
  const stateOf = async (tx: TenancyTx, c: ShareContract, now: number): Promise<ShareState> => {
    // every reader of a contract reads its enrolment (the enrolments policy lets the learner, their guardian, the
    // class's teachers and the managers see it); a contract whose enrolment is gone has ended
    const e = await tx.enrolment.enrolment(c.enrolmentId);
    const current = e !== null && e.until === null;
    const consent = await tx.consent.allows(c.tenantId, c.personId, 'learning_data');
    return shareState(c, now, current, consent);
  };
  /** one event per change of status: telling it again is the same event (the outbox writes an id once) */
  const changed = (ctx: CallContext, c: ShareContract, status: ShareStatus): CloudEvent =>
    event(
      ctx,
      'noema.learn.ShareContractChanged.v1',
      c.id,
      c.tenantId,
      { contractId: c.id, tenantId: c.tenantId, enrolmentId: c.enrolmentId, status },
      `ev_${c.id}_${status}`,
    );

  bus.handle(
    'learn.set_share_contract',
    async (
      input: {
        tenantId: string;
        action: 'propose' | 'accept' | 'decline' | 'end';
        enrolmentId?: string;
        contractId?: string;
        terms?: Terms;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const action = 'learn.set_share_contract';
      return d.transact(person, async tx => {
        const writable = await tx.share.writable(input.tenantId);
        const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
        if (!m) return err(noTenant());

        if (input.action === 'propose') {
          if (input.enrolmentId === undefined || input.terms === undefined)
            return err(new NoemaError('input.invalid', 'a proposal names an enrolment and its terms', { params: { field: 'terms' } }));
          const e = await tx.enrolment.enrolment(input.enrolmentId);
          if (!e || e.tenantId !== input.tenantId) {
            await denied(tx, ctx, now, input.tenantId, action, input.enrolmentId, 'not_found');
            return err(notFound('enrolment', input.enrolmentId));
          }
          const standing = e.classId !== null ? await tx.classroom.standing(input.tenantId, e.classId) : null;
          const no = mayProposeShare(person, tenant, m, standing);
          if (no) {
            await denied(tx, ctx, now, input.tenantId, action, e.id, no);
            return err(refusal(action, no));
          }
          if (!writable) {
            await denied(tx, ctx, now, input.tenantId, action, e.id, 'erasing');
            return err(constraint('erasing', 'your data in this tenant is being erased'));
          }
          if (e.role !== 'learner' || e.until !== null)
            return err(constraint('not_a_learner', 'a share contract is for a current learner’s enrolment'));
          const from = input.terms.from !== undefined ? Date.parse(input.terms.from) : now;
          const c: ShareContract = {
            id: safeId('sc_', d.newId()),
            tenantId: e.tenantId,
            enrolmentId: e.id,
            personId: e.personId,
            classId: e.classId,
            subjects: [...new Set(input.terms.subjects)],
            types: [...new Set(input.terms.types)],
            detail: input.terms.detail,
            from,
            until: input.terms.days !== undefined ? from + input.terms.days * DAY : null,
            status: 'proposed',
            proposedBy: person,
            proposedAt: now,
            acceptedAt: null,
            endedBy: null,
            endedAt: null,
          };
          await tx.share.propose(c);
          await audited(tx, ctx, now, c.tenantId, action, c.id, ['propose']);
          await tell(tx, {
            tenantId: c.tenantId,
            kind: 'share.proposed',
            params: { contractId: c.id, enrolmentId: c.enrolmentId },
            source: c.id,
            by: person,
            at: now,
            to: [c.personId],
            newId: d.newId,
          });
          const ev = changed(ctx, c, 'proposed');
          await tx.outbox.append([ev]);
          return ok({ data: view(c, 'proposed', null), events: [ev.id] });
        }

        if (input.contractId === undefined)
          return err(new NoemaError('input.invalid', 'name the contract', { params: { field: 'contractId' } }));
        const c = await tx.share.contract(input.contractId);
        if (!c || c.tenantId !== input.tenantId) {
          await denied(tx, ctx, now, input.tenantId, action, input.contractId, 'not_found');
          return err(notFound('contract', input.contractId));
        }
        const learner = c.personId === person;
        const standing = c.classId !== null ? await tx.classroom.standing(c.tenantId, c.classId) : null;
        const no =
          input.action === 'end' ? mayEndShare(person, tenant, m, c, standing) : learner ? null : ('not_allowed' satisfies ShareRefusal);
        if (no) {
          await denied(tx, ctx, now, c.tenantId, action, c.id, no);
          return err(refusal(action, no));
        }
        if (!writable) {
          await denied(tx, ctx, now, c.tenantId, action, c.id, 'erasing');
          return err(constraint('erasing', 'your data in this tenant is being erased'));
        }
        const target: ShareStatus = input.action === 'accept' ? 'accepted' : input.action === 'decline' ? 'declined' : 'ended';
        if (c.status === target) {
          // asked again: the same answer, the same event
          return ok({ data: view(c, await stateOf(tx, c, now), null), events: [changed(ctx, c, target).id] });
        }
        const from: ShareStatus | null =
          input.action === 'end'
            ? c.status === 'proposed' || c.status === 'accepted'
              ? c.status
              : null
            : c.status === 'proposed'
              ? 'proposed'
              : null;
        if (from === null) return err(constraint('state', `the contract is ${c.status}`));
        if (input.action === 'accept') {
          if (!(await tx.consent.allows(c.tenantId, person, 'learning_data'))) {
            await denied(tx, ctx, now, c.tenantId, action, c.id, 'no_consent');
            return err(constraint('no_consent', 'accepting needs your consent to learning_data first (iam.record_consent)'));
          }
          if ((await stateOf(tx, c, now)) === 'ended') return err(constraint('state', 'the contract’s time or enrolment has ended'));
        }
        if (!(await tx.share.setStatus(c.id, from, target, now))) return err(constraint('state', 'the contract changed meanwhile'));
        const next = (await tx.share.contract(c.id)) ?? c;
        await audited(tx, ctx, now, c.tenantId, action, c.id, [input.action]);
        // ended by a teacher or a manager: the learner is told
        if (target === 'ended' && !learner)
          await tell(tx, {
            tenantId: c.tenantId,
            kind: 'share.ended',
            params: { contractId: c.id, enrolmentId: c.enrolmentId },
            source: c.id,
            by: person,
            at: now,
            to: [c.personId],
            newId: d.newId,
          });
        const ev = changed(ctx, next, target);
        await tx.outbox.append([ev]);
        return ok({ data: view(next, await stateOf(tx, next, now), null), events: [ev.id] });
      });
    },
  );

  bus.handle('learn.get_share_contract', async (input: { tenantId: string; enrolmentId?: string; contractId?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      const no = mayReadShares(person, tenant, m);
      if (no) return err(refusal('learn.get_share_contract', no));
      let list: readonly ShareContract[];
      if (input.contractId !== undefined) {
        const c = await tx.share.contract(input.contractId);
        if (!c || c.tenantId !== input.tenantId) return err(notFound('contract', input.contractId));
        list = [c];
      } else if (input.enrolmentId !== undefined) list = await tx.share.contracts(input.tenantId, input.enrolmentId);
      else list = await tx.share.mine(input.tenantId);
      const contracts = await Promise.all(list.map(async c => view(c, await stateOf(tx, c, now), await tx.share.totals(c.id))));
      return ok({ data: { contracts } });
    });
  });

  bus.handle('learn.share_events', async (input: { tenantId: string; contractId: string; events: readonly Outgoing[] }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const action = 'learn.share_events';
    return d.transact(person, async tx => {
      const writable = await tx.share.writable(input.tenantId);
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      if (!m) return err(noTenant());
      // held until the unit of work ends: an end of the contract waits for this batch, or this batch sees it
      const c = await tx.share.contract(input.contractId, true);
      if (!c || c.tenantId !== input.tenantId || c.personId !== person) {
        await denied(tx, ctx, now, input.tenantId, action, input.contractId, 'not_found');
        return err(notFound('contract', input.contractId));
      }
      const refuse = async (reason: string, message: string) => {
        await denied(tx, ctx, now, c.tenantId, action, c.id, reason);
        return err(constraint(reason, message));
      };
      if (!tenant || tenant.status !== 'active' || !tenant.enabled) return refuse('tenant_suspended', 'the tenant is switched off');
      if (!writable) return refuse('erasing', 'your data in this tenant is being erased');
      const state = await stateOf(tx, c, now);
      if (state !== 'active') return refuse(`contract_${state}`, `the contract is ${state}: nothing is shared`);
      const rows: SharedEvent[] = [];
      for (const [i, e] of input.events.entries()) {
        if (!fits(c, e))
          return refuse('outside_contract', `event ${String(i)} (${e.type}) is not covered by the contract: nothing was kept`);
        rows.push({
          tenantId: c.tenantId,
          contractId: c.id,
          enrolmentId: c.enrolmentId,
          personId: c.personId,
          classId: c.classId,
          eventId: e.eventId,
          type: e.type,
          subject: e.subject ?? null,
          item: e.item ?? null,
          day: e.day,
          hlc: e.hlc,
          detail: c.detail,
          data: e.data,
          receivedAt: now,
        });
      }
      const kept = await tx.share.receive(rows);
      if (kept > 0) await audited(tx, ctx, now, c.tenantId, action, c.id, [String(kept)]);
      // the same batch sent again is the same event
      const ids = rows
        .map(r => r.eventId)
        .sort()
        .join('\n');
      const ev = event(
        ctx,
        'noema.learn.LearningEventsShared.v1',
        c.id,
        c.tenantId,
        { contractId: c.id, tenantId: c.tenantId, kept },
        `ev_shared_${sha256Hex(`${c.id}\n${ids}`).slice(0, 32)}`,
      );
      if (kept > 0) await tx.outbox.append([ev]);
      return ok({ data: { kept, already: rows.length - kept }, events: [ev.id] });
    });
  });

  bus.handle('learn.get_shared_events', async (input: { tenantId: string; contractId: string; cursor?: string; limit?: number }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      const no = mayReadShares(person, tenant, m);
      if (no) return err(refusal('learn.get_shared_events', no));
      const c = await tx.share.contract(input.contractId);
      if (!c || c.tenantId !== input.tenantId) return err(notFound('contract', input.contractId));
      const limit = Math.min(input.limit ?? 100, 500);
      const sep = input.cursor?.indexOf('|') ?? -1;
      const after =
        input.cursor !== undefined && sep > 0 ? { hlc: input.cursor.slice(0, sep), eventId: input.cursor.slice(sep + 1) } : null;
      const page = await tx.share.events(c.id, after, limit + 1);
      const shown = page.slice(0, limit);
      const last = shown.at(-1);
      return ok({
        data: { events: shown.map(sharedView), ...(page.length > limit && last ? { next: `${last.hlc}|${last.eventId}` } : {}) },
      });
    });
  });

  /** what the server holds of the person's learning in a tenant: their enrolments and contracts, and each contract's
   *  totals, read once for all contracts (S2-16) */
  const holding = async (tx: TenancyTx, tenantId: string) => {
    const [enrolments, contracts] = await Promise.all([tx.enrolment.myEnrolments(tenantId), tx.share.mine(tenantId)]);
    const totals = await tx.share.totalsOf(contracts.map(c => c.id));
    return { enrolments, contracts, totals };
  };
  const counted = (totals: ReadonlyMap<string, readonly ShareTotals[]>): number =>
    [...totals.values()].reduce((n, t) => n + t.reduce((m, x) => m + x.count, 0), 0);

  bus.handle('enrol.portability_preview', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      if (!(await tx.tenancy.myMembership(input.tenantId))) return err(noTenant());
      // counted, not read (S2-16): the totals already hold how many events each contract let through
      const h = await holding(tx, input.tenantId);
      return ok({
        data: { enrolments: h.enrolments.length, contracts: h.contracts.length, sharedEvents: counted(h.totals), logStaysOnDevice: true },
      });
    }),
  );

  /**
   * The export in pages (S2-34): every page is a whole document of the same shape (the enrolments and the contracts, and
   * up to `limit` events); the events run through the contracts in the order of their ids, each contract's in time
   * order, and `next` names where the following page starts. The first page (no cursor) is audited and told once.
   */
  bus.handle('enrol.export_my_learning', async (input: { tenantId: string; cursor?: string; limit?: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      if (!(await tx.tenancy.myMembership(input.tenantId))) return err(noTenant());
      const h = await holding(tx, input.tenantId);
      const order = [...h.contracts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const limit = Math.min(input.limit ?? EXPORT_PAGE, MAX_EXPORT_PAGE);
      // the cursor: <the export's event id>|<contract id>|<stamp>|<event id> of the last event given (none of the first
      // three holds "|"); every page's receipt names the export's one event
      let at = 0;
      let after: { hlc: string; eventId: string } | null = null;
      let told: string | null = null;
      if (input.cursor !== undefined) {
        const [exportEvent = '', contractId = '', hlc = '', ...rest] = input.cursor.split('|');
        at = order.findIndex(c => c.id === contractId);
        if (at < 0 || !EVENT_ID.test(exportEvent) || hlc === '' || rest.length === 0)
          return err(new NoemaError('input.invalid', 'not a cursor of this export', { params: { field: 'cursor' } }));
        told = exportEvent;
        after = { hlc, eventId: rest.join('|') };
      }
      const events: SharedEvent[] = [];
      let more = false;
      for (; at < order.length; at++) {
        const c = order[at];
        if (!c) break;
        const page = await tx.share.events(c.id, after, limit - events.length + 1);
        after = null;
        const room = limit - events.length;
        events.push(...page.slice(0, room));
        // one more than room: a page that is full asks the following contracts for one event, to know if there is more
        if (page.length > room) {
          more = true;
          break;
        }
      }
      const states = await Promise.all(h.contracts.map(c => stateOf(tx, c, now)));
      const contracts = h.contracts.map((c, i) => view(c, states[i] ?? 'ended', h.totals.get(c.id) ?? []));
      if (told === null) {
        await audited(tx, ctx, now, input.tenantId, 'enrol.export_my_learning', person, [String(counted(h.totals))]);
        const ev = event(
          ctx,
          'noema.enrol.LearningExportRequested.v1',
          person,
          input.tenantId,
          { tenantId: input.tenantId, personId: person },
          safeId('ev_', d.newId()),
        );
        await tx.outbox.append([ev]);
        told = ev.id;
      }
      const last = events.at(-1);
      const next = more && last ? `${told}|${last.contractId}|${last.hlc}|${last.eventId}` : undefined;
      return ok({
        data: {
          tenantId: input.tenantId,
          exportedAt: iso(now),
          enrolments: h.enrolments.map(e => ({
            id: e.id,
            role: e.role,
            ...(e.classId !== null ? { classId: e.classId } : {}),
            from: iso(e.from),
            ...(e.until !== null ? { until: iso(e.until) } : {}),
          })),
          contracts,
          events: events.map(sharedView),
          ...(next !== undefined ? { next } : {}),
        },
        events: [told],
      });
    });
  });
}
