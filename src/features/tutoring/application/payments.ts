/**
 * A tutor's money with each client on the operation bus (plan T1-TUT, docs/adr/043; TD-15): tutor.record_charge,
 * tutor.add_package, tutor.record_payment, tutor.refund and tutor.get_balance, in the caller's unit of work.
 *
 *  · The ledger is append-only: charges (a lesson, a late cancelling, a package, other), payments and refunds, in
 *    integer minor units. The balance is worked out from it (src/features/tutoring/domain/ledger.ts).
 *  · A lesson charged with no amount is covered by the client's package that expires first, at no money; a late
 *    cancelling with no amount is the tutor's policy's share of the lesson's price.
 *  · Payments and refunds go through a PaymentProvider of the registry (`manual` until the owner subscribes to a
 *    vendor): settled, the entry is written; pending, nothing is written yet (the vendor's notification will settle it,
 *    TD-15); failed, it is refused. The provider is called between two units of work, never inside one, with the
 *    entry's id (from the caller's Idempotency-Key) as its reference.
 *  · Only the client's tutor writes; the tutor, the client's learner, a paying guardian and the tenant's managers read.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { LedgerEntry, LessonPackage, PaymentMethod } from '../../../contracts/payments.ts';
import type { Client } from '../../../contracts/tutoring.ts';
import type { PaymentProviders, ProviderResult } from '../../../ports/payments.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayReadTutoring, mayTutor } from '../domain/access.ts';
import { balances, coveringPackage, lateCharge, lessonsLeft, refundable } from '../domain/ledger.ts';

export interface PaymentsDeps {
  readonly transact: TenancyUnitOfWork;
  readonly providers: PaymentProviders;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

export const entryView = (e: LedgerEntry): Record<string, unknown> => ({
  id: e.id,
  clientId: e.clientId,
  kind: e.kind,
  category: e.category,
  amount: e.amount,
  currency: e.currency,
  ...(e.bookingId !== null ? { bookingId: e.bookingId } : {}),
  ...(e.packageId !== null ? { packageId: e.packageId } : {}),
  ...(e.paymentId !== null ? { paymentId: e.paymentId } : {}),
  provider: e.provider,
  ...(e.providerRef !== null ? { providerRef: e.providerRef } : {}),
  ...(e.description ? { description: e.description } : {}),
  recordedBy: e.recordedBy,
  recordedAt: iso(e.recordedAt),
});
const packageView = (p: LessonPackage, left: number): Record<string, unknown> => ({
  id: p.id,
  clientId: p.clientId,
  lessons: p.lessons,
  left,
  amount: p.amount,
  currency: p.currency,
  boughtAt: iso(p.boughtAt),
  ...(p.expiresAt !== null ? { expiresAt: iso(p.expiresAt) } : {}),
});

type ChargeInput = {
  tenantId: string;
  clientId: string;
  for: 'lesson' | 'late_cancel' | 'other';
  bookingId?: string;
  amount?: number;
  currency?: string;
  lessonPrice?: number;
  description?: string;
};

export function handlePaymentOperations(bus: OperationBus, d: PaymentsDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/tutor',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClient = (id: string): NoemaError => new NoemaError('state.not_found', `no client ${id}`, { params: { entity: 'client' } });
  const noBooking = (id: string): NoemaError => new NoemaError('state.not_found', `no booking ${id}`, { params: { entity: 'booking' } });
  const noPayment = (id: string): NoemaError => new NoemaError('state.not_found', `no payment ${id}`, { params: { entity: 'payment' } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

  /** the person as the tutor of their own client, able to write: refused and audited otherwise */
  const ownClient = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    action: string,
    tenantId: string,
    clientId: string,
  ): Promise<{ error: NoemaError } | { client: Client }> => {
    const person = ctx.principal.id;
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    const no = mayTutor(person, tenant, m);
    if (no === 'not_member') return { error: noTenant() };
    const deny = async (reason: string) =>
      tx.audit.append(
        { tenantId, action, target: clientId, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
        now,
      );
    if (no) {
      await deny(no);
      return { error: new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } }) };
    }
    const c = await tx.tutoring.client(clientId);
    if (!c || c.tenantId !== tenantId || c.tutorId !== person) return { error: noClient(clientId) };
    if (!(await tx.classroom.writable(tenantId))) {
      await deny('erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') };
    }
    return { client: c };
  };
  const entry = (
    c: Client,
    person: string,
    now: number,
    x: Partial<LedgerEntry> & Pick<LedgerEntry, 'kind' | 'category' | 'amount' | 'currency'>,
  ): LedgerEntry => ({
    id: safeId('le_', d.newId()),
    tenantId: c.tenantId,
    tutorId: c.tutorId,
    clientId: c.id,
    learnerId: c.learnerId,
    bookingId: null,
    packageId: null,
    paymentId: null,
    provider: 'manual',
    providerRef: null,
    description: '',
    recordedBy: person,
    recordedAt: now,
    ...x,
  });
  const recorded = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    action: string,
    e: LedgerEntry,
    type: string,
    extra: string[] = [],
  ) => {
    await tx.ledger.append([e]);
    await audited(tx, ctx, now, e.tenantId, action, e.id, [e.clientId, ...extra]);
    // the event's id follows the entry's, so a replay of a payment or a refund names the same event
    const ev = event(ctx, type, e.clientId, e.tenantId, { entryId: e.id, clientId: e.clientId, tenantId: e.tenantId }, `ev_${e.id}`);
    await tx.outbox.append([ev]);
    return ev;
  };

  bus.handle('tutor.record_charge', async (input: ChargeInput, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await ownClient(tx, ctx, now, 'tutor.record_charge', input.tenantId, input.clientId);
      if ('error' in run) return err(run.error);
      const c = run.client;
      const entries = await tx.ledger.entries(c.id);
      if (input.amount !== undefined && input.currency === undefined) return err(rule('currency', 'an amount comes with its currency'));
      let charge: LedgerEntry;
      if (input.for === 'other') {
        if (input.amount === undefined || input.currency === undefined || input.amount === 0)
          return err(rule('amount', 'a charge for something else has an amount and a currency'));
        charge = entry(c, person, now, { kind: 'charge', category: 'other', amount: input.amount, currency: input.currency });
      } else {
        if (input.bookingId === undefined) return err(rule('booking', 'a lesson or a late cancelling names its booking'));
        const b = await tx.tutoring.booking(input.bookingId);
        if (!b || b.clientId !== c.id) return err(noBooking(input.bookingId));
        if (input.for === 'lesson' && b.status !== 'confirmed') return err(rule('not_confirmed', 'the lesson was cancelled'));
        if (input.for === 'late_cancel' && !(b.status === 'cancelled' && b.late))
          return err(rule('not_late', 'only a booking cancelled late is charged for its cancelling'));
        if (entries.some(e => e.kind === 'charge' && e.bookingId === b.id && (e.category === 'lesson' || e.category === 'late_cancel')))
          return err(rule('charged', 'this booking is charged already'));
        const base = { kind: 'charge' as const, category: input.for, bookingId: b.id };
        if (input.amount !== undefined && input.currency !== undefined) {
          if (input.amount === 0) return err(rule('amount', 'a charge has an amount; a lesson of a package is charged with none'));
          charge = entry(c, person, now, { ...base, amount: input.amount, currency: input.currency });
        } else if (input.for === 'lesson') {
          const p = coveringPackage(await tx.ledger.packages(c.id), entries, now);
          if (!p) return err(rule('no_package', 'no package of the client has a lesson left: give an amount'));
          charge = entry(c, person, now, { ...base, amount: 0, currency: p.currency, packageId: p.id });
        } else {
          if (input.lessonPrice === undefined || input.currency === undefined)
            return err(rule('amount', 'give the amount, or the lesson’s price and its currency'));
          // the share fixed on the booking when it was cancelled, not the policy of today
          const amount = lateCharge(input.lessonPrice, b.chargePercent);
          if (amount === 0) return err(rule('amount', 'your policy charges nothing for a late cancelling'));
          charge = entry(c, person, now, { ...base, amount, currency: input.currency });
        }
      }
      if (input.description) charge = { ...charge, description: input.description };
      const ev = await recorded(tx, ctx, now, 'tutor.record_charge', charge, 'noema.tutor.ChargeRecorded.v1');
      let left: number | undefined;
      if (charge.packageId !== null) {
        const p = (await tx.ledger.packages(c.id)).find(x => x.id === charge.packageId);
        if (p) left = lessonsLeft(p, [...entries, charge], now);
      }
      return ok({ data: { ...entryView(charge), ...(left !== undefined ? { packageLeft: left } : {}) }, events: [ev.id] });
    });
  });

  bus.handle(
    'tutor.add_package',
    async (input: { tenantId: string; clientId: string; lessons: number; amount: number; currency: string; expiresAt?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const run = await ownClient(tx, ctx, now, 'tutor.add_package', input.tenantId, input.clientId);
        if ('error' in run) return err(run.error);
        const c = run.client;
        const expiresAt = input.expiresAt === undefined ? null : Date.parse(input.expiresAt);
        if (expiresAt !== null && !(expiresAt > now)) return err(rule('expires', 'a package expires in the future'));
        const p: LessonPackage = {
          id: safeId('pk_', d.newId()),
          tenantId: c.tenantId,
          tutorId: c.tutorId,
          clientId: c.id,
          learnerId: c.learnerId,
          lessons: input.lessons,
          amount: input.amount,
          currency: input.currency,
          boughtAt: now,
          expiresAt,
        };
        await tx.ledger.addPackage(p);
        const charge = entry(c, person, now, {
          kind: 'charge',
          category: 'package',
          amount: p.amount,
          currency: p.currency,
          packageId: p.id,
        });
        const ev = await recorded(tx, ctx, now, 'tutor.add_package', charge, 'noema.tutor.ChargeRecorded.v1', [p.id]);
        return ok({ data: { package: packageView(p, p.lessons), charge: entryView(charge) }, events: [ev.id] });
      });
    },
  );

  /** a provider still deciding: nothing in the ledger yet, the event says it was asked */
  const pending = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, c: Client, provider: string, r: ProviderResult) => {
    await audited(tx, ctx, now, c.tenantId, action, c.id, ['pending']);
    const ev = event(ctx, 'noema.tutor.PaymentPending.v1', c.id, c.tenantId, {
      clientId: c.id,
      tenantId: c.tenantId,
      provider,
      ...(r.ref ? { providerRef: r.ref } : {}),
    });
    await tx.outbox.append([ev]);
    return ok({ data: { status: 'pending', ...(r.ref ? { providerRef: r.ref } : {}) }, events: [ev.id] });
  };
  const settle = (r: ProviderResult) =>
    r.status === 'failed'
      ? { error: rule('declined', 'the payment provider declined it') }
      : r.status === 'pending'
        ? { pending: r }
        : { settled: r };

  /**
   * The entry's id, also the reference the provider is given: derived from the caller's Idempotency-Key when there is
   * one, so a retry after a lost answer or a failed commit reaches the vendor with the same reference (the vendor
   * answers it once) and records the entry once; a new id otherwise.
   */
  const entryId = (ctx: CallContext, op: string): string =>
    ctx.idempotencyKey ? `le_${sha256Hex(`${ctx.principal.id}|${op}|${ctx.idempotencyKey}`).slice(0, 40)}` : safeId('le_', d.newId());
  const replay = (e: LedgerEntry) => ok({ data: { status: 'settled', entry: entryView(e) }, events: [`ev_${e.id}`] });

  // Money moves in three steps (S2-08): the checks in a first unit of work, the provider's call with no transaction
  // open (a vendor's network call never holds the database's locks), and the entry in a second unit of work that
  // checks again. A commit that fails after the vendor settled is put right by a retry with the same Idempotency-Key.
  bus.handle(
    'tutor.record_payment',
    async (
      input: {
        tenantId: string;
        clientId: string;
        amount: number;
        currency: string;
        method: PaymentMethod;
        provider?: string;
        reference?: string;
        description?: string;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const id = entryId(ctx, 'tutor.record_payment');
      const provider = d.providers.get(input.provider ?? 'manual');
      const first = await d.transact(person, async tx => {
        const run = await ownClient(tx, ctx, now, 'tutor.record_payment', input.tenantId, input.clientId);
        if ('error' in run) return err(run.error);
        if (!provider) return err(rule('provider', `no payment provider ${input.provider ?? 'manual'}`));
        if (!provider.methods.includes(input.method)) return err(rule('method', `${provider.id} takes no ${input.method}`));
        const done = (await tx.ledger.entries(run.client.id)).find(e => e.id === id);
        return ok({ client: run.client, done: done ?? null });
      });
      if (!first.ok) return first;
      if (first.value.done) return replay(first.value.done);
      if (!provider) return err(rule('provider', 'no payment provider'));
      const c = first.value.client;
      const r = await provider.collect({
        tenantId: c.tenantId,
        clientId: c.id,
        amount: input.amount,
        currency: input.currency,
        method: input.method,
        // always the entry's id, so a retry is recognisable whatever the caller wrote (R2-S2-06); the caller's own
        // reference (a bank-transfer note) is kept on the entry, never sent to a vendor
        reference: id,
      });
      return d.transact(person, async tx => {
        const run = await ownClient(tx, ctx, now, 'tutor.record_payment', input.tenantId, input.clientId);
        if ('error' in run) return err(run.error);
        const s = settle(r);
        if ('error' in s) {
          await audited(tx, ctx, now, c.tenantId, 'tutor.record_payment', c.id, ['declined']);
          return err(s.error);
        }
        if ('pending' in s) return pending(tx, ctx, now, 'tutor.record_payment', c, provider.id, s.pending);
        const was = (await tx.ledger.entries(c.id)).find(e => e.id === id);
        if (was) return replay(was);
        const pay = {
          ...entry(c, person, now, { kind: 'payment', category: input.method, amount: input.amount, currency: input.currency }),
          id,
          provider: provider.id,
          providerRef: s.settled.ref ?? input.reference ?? null,
          description: input.description ?? '',
        };
        const ev = await recorded(tx, ctx, now, 'tutor.record_payment', pay, 'noema.tutor.PaymentRecorded.v1');
        return ok({ data: { status: 'settled', entry: entryView(pay) }, events: [ev.id] });
      });
    },
  );

  /**
   * Work under one key runs one at a time in this process (R2-S2-06). It holds while the API runs one replica (ADR
   * 043); a second replica needs the intent rows of TD-15 instead.
   */
  const running = new Map<string, Promise<unknown>>();
  const serially = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const before = running.get(key) ?? Promise.resolve();
    const mine = before.then(work, work);
    const tail = mine.catch(() => undefined);
    running.set(key, tail);
    void tail.then(() => {
      if (running.get(key) === tail) running.delete(key);
    });
    return mine;
  };

  bus.handle(
    'tutor.refund',
    async (input: { tenantId: string; clientId: string; paymentId: string; amount?: number; description?: string }, ctx) => {
      // refunds of one payment run one after the other (R2-S2-06): the second checks what is left only once the first
      // is written, so two refunds never both reach the vendor for the same money
      return serially(`${input.tenantId}|${input.paymentId}`, () => refund(input, ctx));
    },
  );

  const refund = async (
    input: { tenantId: string; clientId: string; paymentId: string; amount?: number; description?: string },
    ctx: CallContext,
  ) => {
    const person = ctx.principal.id;
    const now = d.now();
    const id = entryId(ctx, 'tutor.refund');
    /** what may still be given back of the payment, checked before the provider is called and again before it is written */
    const check = async (tx: TenancyTx) => {
      const run = await ownClient(tx, ctx, now, 'tutor.refund', input.tenantId, input.clientId);
      if ('error' in run) return { error: run.error } as const;
      const entries = await tx.ledger.entries(run.client.id);
      const done = entries.find(e => e.id === id);
      if (done) return { done } as const;
      const pay = entries.find(e => e.id === input.paymentId && e.kind === 'payment');
      if (!pay) return { error: noPayment(input.paymentId) } as const;
      const left = refundable(pay, entries);
      if (left === 0) return { error: rule('refunded', 'this payment is given back already') } as const;
      const amount = input.amount ?? left;
      if (amount > left) return { error: rule('too_much', 'a refund is never more than was paid') } as const;
      const provider = d.providers.get(pay.provider);
      if (!provider) return { error: rule('provider', `no payment provider ${pay.provider}`) } as const;
      return { client: run.client, pay, amount, provider } as const;
    };
    const first = await d.transact(person, async tx => {
      const c = await check(tx);
      return 'error' in c ? err(c.error) : ok(c);
    });
    if (!first.ok) return first;
    if ('done' in first.value) return replay(first.value.done);
    const { client: c, pay, amount, provider } = first.value;
    const r = await provider.refund({ tenantId: c.tenantId, paymentRef: pay.providerRef, amount, currency: pay.currency, reference: id });
    return d.transact(person, async tx => {
      const again = await check(tx);
      if ('error' in again) return err(again.error);
      if ('done' in again) return replay(again.done);
      if (again.amount < amount) return err(rule('too_much', 'a refund is never more than was paid'));
      const s = settle(r);
      if ('error' in s) {
        await audited(tx, ctx, now, c.tenantId, 'tutor.refund', pay.id, ['declined']);
        return err(s.error);
      }
      if ('pending' in s) return pending(tx, ctx, now, 'tutor.refund', c, provider.id, s.pending);
      const back = {
        ...entry(c, person, now, { kind: 'refund', category: pay.category, amount, currency: pay.currency, paymentId: pay.id }),
        id,
        provider: provider.id,
        providerRef: s.settled.ref,
        description: input.description ?? '',
      };
      const ev = await recorded(tx, ctx, now, 'tutor.refund', back, 'noema.tutor.RefundRecorded.v1', [pay.id]);
      return ok({ data: { status: 'settled', entry: entryView(back) }, events: [ev.id] });
    });
  };

  bus.handle('tutor.get_balance', async (input: { tenantId: string; clientId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      if (!mayReadTutoring(m?.personId ?? '', tenant, m)) return err(noTenant());
      const c = await tx.tutoring.client(input.clientId);
      if (!c || c.tenantId !== input.tenantId) return err(noClient(input.clientId));
      const now = d.now();
      const [entries, packages] = await Promise.all([tx.ledger.entries(c.id), tx.ledger.packages(c.id)]);
      return ok({
        data: {
          clientId: c.id,
          balances: balances(entries),
          packages: packages.map(p => packageView(p, lessonsLeft(p, entries, now))),
          entries: entries.map(entryView),
        },
      });
    }),
  );
}
