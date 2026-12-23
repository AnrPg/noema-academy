/**
 * Consents on the operation bus (plan I1-CONS, docs/adr/023): iam.request_guardian_consent, iam.record_consent,
 * iam.withdraw_consent and iam.get_consents, in the caller's unit of work; and `withConsent`, which makes the processing
 * of events stop for a learner from the next event on once their consent for the purpose is withdrawn.
 *
 * Who may do what is src/features/identity/domain/consent.ts; row-level security keeps the same rules. Every refusal is
 * audited, and someone outside the tenant learns nothing (state.not_found). Events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { currentConsents, underAgeOn, type Consent, type ConsentPurpose } from '../../../contracts/consent.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { mayGive, mayRead, mayRequest, mayWithdraw, type ConsentAnswer, type ConsentFacts } from '../domain/consent.ts';
import { audited } from './access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import type { EventHandler } from '../../platform/application/dispatch.ts';

export interface ConsentDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const day = (t: number): string => iso(t).slice(0, 10);
/** A real calendar day (2027-02-30 matches the pattern but is no day). */
const isDay = (s: string): boolean => {
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && day(t) === s;
};
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

async function factsOf(tx: TenancyTx, tenantId: string, learnerId: string, now: number): Promise<ConsentFacts> {
  const [tenant, membership] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
  const [relations, underAge] = tenant
    ? await Promise.all([tx.access.relations(tenantId), tx.consent.underAge(tenantId, learnerId)])
    : [[], null];
  return { tenant, membership, relations, underAge, today: day(now) };
}

/** A refusal, audited; an outsider gets state.not_found. */
async function refuse(
  tx: TenancyTx,
  ctx: CallContext,
  now: number,
  tenantId: string,
  action: string,
  learnerId: string,
  reason: string,
): Promise<Result<never>> {
  await tx.audit.append(
    { tenantId, action, target: learnerId, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
    now,
  );
  return err(
    reason === 'not_member'
      ? new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } })
      : new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } }),
  );
}

const consentView = (c: Consent): Record<string, unknown> => ({
  id: c.id,
  purpose: c.purpose,
  textVersion: c.textVersion,
  basis: c.basis,
  givenBy: c.givenBy,
  status: c.status,
  givenAt: iso(c.givenAt),
  ...(c.withdrawnAt !== null ? { withdrawnAt: iso(c.withdrawnAt) } : {}),
});

export function handleConsentOperations(bus: OperationBus, d: ConsentDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/iam',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (a: ConsentAnswer): string | null => (a.ok ? null : a.reason);

  bus.handle(
    'iam.request_guardian_consent',
    async (input: { tenantId: string; learnerId: string; guardianId: string; purposes: ConsentPurpose[]; adultOn?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      if (input.adultOn !== undefined && !isDay(input.adultOn))
        return err(
          new NoemaError('input.invalid', `adultOn is not a day: ${input.adultOn}`, { params: { path: '/adultOn', rule: 'day' } }),
        );
      if (input.guardianId === input.learnerId)
        return err(new NoemaError('input.constraint', 'a learner is not their own guardian', { params: { rule: 'guardian_is_learner' } }));
      return d.transact(person, async tx => {
        const f = await factsOf(tx, input.tenantId, input.learnerId, now);
        const no = denied(mayRequest(person, input.learnerId, f));
        if (no) return refuse(tx, ctx, now, input.tenantId, 'iam.request_guardian_consent', input.learnerId, no);
        // the guardian must stand in guardian_of to the learner (a manager adds the relation)
        if (!f.relations.some(r => r.subjectId === input.guardianId && r.relation === 'guardian_of' && r.objectId === input.learnerId))
          return err(
            new NoemaError('input.constraint', `${input.guardianId} is not a guardian of ${input.learnerId}`, {
              params: { rule: 'no_guardian_relation' },
            }),
          );
        const purposes = [...new Set(input.purposes)];
        // a learner asking for themselves marks themselves only if no mark exists (moving a mark is a manager's or guardian's)
        if (person !== input.learnerId || !f.underAge)
          await tx.consent.markUnderAge({
            tenantId: input.tenantId,
            personId: input.learnerId,
            adultOn: input.adultOn ?? null,
            markedBy: person,
            markedAt: now,
          });
        const id = safeId('gq_', d.newId());
        await tx.consent.request({
          id,
          tenantId: input.tenantId,
          subjectId: input.learnerId,
          guardianId: input.guardianId,
          purposes,
          requestedBy: person,
          requestedAt: now,
        });
        await audited(tx, ctx, now, input.tenantId, 'iam.request_guardian_consent', input.learnerId, purposes);
        const e = event(ctx, 'noema.iam.GuardianConsentRequested.v1', id, input.tenantId, {
          requestId: id,
          tenantId: input.tenantId,
          learnerId: input.learnerId,
          guardianId: input.guardianId,
          purposes,
        });
        await tx.outbox.append([e]);
        return ok({
          data: {
            requestId: id,
            learnerId: input.learnerId,
            guardianId: input.guardianId,
            purposes,
            ...(input.adultOn ? { adultOn: input.adultOn } : {}),
          },
          events: [e.id],
        });
      });
    },
  );

  bus.handle(
    'iam.record_consent',
    async (input: { tenantId: string; learnerId: string; purpose: ConsentPurpose; textVersion: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const f = await factsOf(tx, input.tenantId, input.learnerId, now);
        const may = mayGive(person, input.learnerId, f);
        if (!may.ok) return refuse(tx, ctx, now, input.tenantId, 'iam.record_consent', input.learnerId, may.reason);
        const c: Consent = {
          id: safeId('cs_', d.newId()),
          tenantId: input.tenantId,
          subjectId: input.learnerId,
          purpose: input.purpose,
          textVersion: input.textVersion,
          basis: may.basis,
          givenBy: person,
          status: 'given',
          givenAt: now,
          withdrawnBy: null,
          withdrawnAt: null,
        };
        await tx.consent.record(c);
        await audited(tx, ctx, now, c.tenantId, 'iam.record_consent', c.subjectId, [c.purpose, c.basis]);
        const e = event(ctx, 'noema.iam.ConsentRecorded.v1', c.id, c.tenantId, {
          consentId: c.id,
          tenantId: c.tenantId,
          learnerId: c.subjectId,
          purpose: c.purpose,
          textVersion: c.textVersion,
          basis: c.basis,
        });
        await tx.outbox.append([e]);
        return ok({ data: consentView(c), events: [e.id] });
      });
    },
  );

  bus.handle('iam.withdraw_consent', async (input: { tenantId: string; learnerId: string; purpose: ConsentPurpose }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const f = await factsOf(tx, input.tenantId, input.learnerId, now);
      const no = denied(mayWithdraw(person, input.learnerId, f));
      if (no) return refuse(tx, ctx, now, input.tenantId, 'iam.withdraw_consent', input.learnerId, no);
      const gone = await tx.consent.withdraw(input.tenantId, input.learnerId, input.purpose, now);
      await audited(tx, ctx, now, input.tenantId, 'iam.withdraw_consent', input.learnerId, [input.purpose]);
      // an event even when nothing was in force: a withdrawal is always recorded, and consumers stop either way
      const e = event(ctx, 'noema.iam.ConsentWithdrawn.v1', input.learnerId, input.tenantId, {
        tenantId: input.tenantId,
        learnerId: input.learnerId,
        purpose: input.purpose,
        consentIds: gone.map(c => c.id),
      });
      await tx.outbox.append([e]);
      return ok({ data: { purpose: input.purpose, withdrawn: gone.map(c => c.id) }, events: [e.id] });
    });
  });

  bus.handle('iam.get_consents', async (input: { tenantId: string; learnerId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const f = await factsOf(tx, input.tenantId, input.learnerId, now);
      if (!mayRead(person, input.learnerId, f)) {
        const reason = f.membership?.status === 'active' && f.tenant ? 'no_permission' : 'not_member';
        return refuse(tx, ctx, now, input.tenantId, 'iam.get_consents', input.learnerId, reason);
      }
      const [history, requests] = await Promise.all([
        tx.consent.list(input.tenantId, input.learnerId),
        tx.consent.requests(input.tenantId, input.learnerId),
      ]);
      const under = underAgeOn(f.underAge, f.today);
      const adultOn = under ? f.underAge?.adultOn : null;
      return ok({
        data: {
          learnerId: input.learnerId,
          underAge: under,
          ...(adultOn ? { adultOn } : {}),
          inForce: [...currentConsents(history).values()].map(consentView),
          history: history.map(consentView),
          requests: requests.map(r => ({ id: r.id, guardianId: r.guardianId, purposes: r.purposes, requestedAt: iso(r.requestedAt) })),
        },
      });
    });
  });
}

export interface ConsentGate {
  readonly transact: TenancyUnitOfWork;
  /** the person the gate reads as (a member of the tenant: the worker's account in it) */
  readonly reader: string;
  readonly purpose: ConsentPurpose;
  /** the tenant and learner an event is about; null: not about a learner, it passes */
  readonly about: (e: CloudEvent) => { readonly tenantId: string; readonly learnerId: string } | null;
  /** an event skipped for want of consent (counted, never processed) */
  readonly skipped?: (e: CloudEvent) => void;
}

/**
 * The handler runs for an event only while the learner's consent for the purpose is in force: asked again for every
 * event, so a withdrawal stops the processing from the next event on (the acceptance of I1-CONS).
 */
export function withConsent(handler: EventHandler, g: ConsentGate): EventHandler {
  return async e => {
    const who = g.about(e);
    if (!who) return handler(e);
    const allowed = await g.transact(g.reader, tx => tx.consent.allows(who.tenantId, who.learnerId, g.purpose));
    if (!allowed) {
      g.skipped?.(e);
      return;
    }
    await handler(e);
  };
}
