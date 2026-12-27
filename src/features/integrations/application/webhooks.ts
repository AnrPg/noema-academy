/**
 * Webhooks on the operation bus and in the worker (plan P0-HOOK, docs/adr/034; Standard Webhooks).
 *
 *  · hooks.subscribe, hooks.unsubscribe, hooks.list and hooks.replay: the tenant's managers (action webhook.manage),
 *    in their unit of work; every change is audited, its event carries ids only. The signing secret is made here and
 *    shown once; it is never read back.
 *  · webhookConsumer: the worker's subscriber of the events a webhook may want; each becomes one delivery per
 *    subscription of its tenant that names its kind.
 *  · deliverWebhooks: claims what is due, signs and sends it; 2xx is sent, 410 stops the subscription, 408/429/5xx or no
 *    answer are tried again on Standard Webhooks' schedule (then failed), any other answer fails.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  endpointProblem,
  MAX_WEBHOOKS_PER_TENANT,
  WEBHOOK_EVENTS,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_RETRY_MS,
  webhookBody,
  webhookEvent,
  type WebhookDelivery,
  type WebhookSubscription,
} from '../../../contracts/webhooks.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { WebhookQueue, WebhookSender } from '../../../ports/webhooks.ts';
import { audited, check } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

export interface HookDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** a new "whsec_…" signing secret */
  readonly newSecret: () => string;
}

/** The worker's subscriber of the events webhooks may want (its pgmq queue is made by 011_webhooks.sql). */
export const WEBHOOK_SUBSCRIBER = 'integrations_webhooks';

const iso = (t: number): string => new Date(t).toISOString();
const safe = (raw: string): string => raw.replace(/[^A-Za-z0-9_-]/g, '');

export const subscriptionView = (w: WebhookSubscription): Record<string, unknown> => ({
  id: w.id,
  tenantId: w.tenantId,
  url: w.url,
  events: w.events,
  description: w.description,
  status: w.status,
  ...(w.disabledReason !== null ? { disabledReason: w.disabledReason } : {}),
  createdBy: w.createdBy,
  createdAt: iso(w.createdAt),
  ...(w.disabledAt !== null ? { disabledAt: iso(w.disabledAt) } : {}),
});
const deliveryView = (d: WebhookDelivery): Record<string, unknown> => ({
  id: d.id,
  eventId: d.eventId,
  eventType: d.eventType,
  replay: d.replay,
  status: d.status,
  attempts: d.attempts,
  dueAt: iso(d.dueAt),
  ...(d.sentAt !== null ? { sentAt: iso(d.sentAt) } : {}),
  ...(d.lastStatus !== null ? { lastStatus: d.lastStatus } : {}),
  createdAt: iso(d.createdAt),
});

export function handleHookOperations(bus: OperationBus, d: HookDeps): void {
  const event = (ctx: CallContext, name: string, tenant: string, subject: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/integ',
    type: `noema.integ.${name}.v1`,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const notFound = (): NoemaError => new NoemaError('state.not_found', 'no such webhook', { params: { entity: 'webhook' } });

  bus.handle('hooks.subscribe', async (input: { tenantId: string; url: string; events: string[]; description?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'webhook.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const problem = endpointProblem(input.url);
      if (problem) return err(new NoemaError('input.invalid', `the endpoint: ${problem}`, { params: { field: 'url' } }));
      const events = [...new Set(input.events)].filter(e => WEBHOOK_EVENTS.includes(e)).sort();
      if (events.length !== new Set(input.events).size)
        return err(new NoemaError('input.invalid', 'an event a webhook cannot carry', { params: { field: 'events' } }));
      const w: WebhookSubscription = {
        id: `wh_${safe(d.newId())}`,
        tenantId: input.tenantId,
        url: input.url,
        events,
        description: (input.description ?? '').trim(),
        status: 'active',
        createdBy: person,
        createdAt: now,
        disabledAt: null,
        disabledReason: null,
      };
      const secret = d.newSecret();
      if (!(await tx.hooks.subscribe(w, secret, MAX_WEBHOOKS_PER_TENANT)))
        return err(
          new NoemaError('input.constraint', `at most ${String(MAX_WEBHOOKS_PER_TENANT)} webhooks per tenant`, {
            params: { rule: 'webhooks_per_tenant' },
          }),
        );
      await audited(tx, ctx, now, w.tenantId, 'hooks.subscribe', w.id, events);
      const e = event(ctx, 'WebhookSubscribed', w.tenantId, w.id, { subscriptionId: w.id, events });
      await tx.outbox.append([e]);
      return ok({ data: { subscription: subscriptionView(w), secret }, events: [e.id] });
    });
  });

  bus.handle('hooks.unsubscribe', async (input: { tenantId: string; subscriptionId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'webhook.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const w = await tx.hooks.get(input.subscriptionId);
      if (!w || w.tenantId !== input.tenantId) return err(notFound());
      // stopped already: the same answer and event id (the event's id is the subscription's: idempotent)
      const stopped = await tx.hooks.disable(w.id, now, 'unsubscribed');
      const after = (await tx.hooks.get(w.id)) ?? w;
      const e = event(ctx, 'WebhookUnsubscribed', w.tenantId, w.id, { subscriptionId: w.id }, `${w.id}.stopped`);
      if (stopped) {
        await audited(tx, ctx, now, w.tenantId, 'hooks.unsubscribe', w.id);
        await tx.outbox.append([e]);
      }
      return ok({ data: subscriptionView(after), events: [e.id] });
    });
  });

  bus.handle('hooks.list', async (input: { tenantId: string; deliveries?: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'webhook.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const subs = await tx.hooks.list(input.tenantId);
      const limit = input.deliveries ?? 10;
      const subscriptions = [];
      for (const w of subs)
        subscriptions.push({
          subscription: subscriptionView(w),
          deliveries: limit > 0 ? (await tx.hooks.deliveries(w.id, limit)).map(deliveryView) : [],
        });
      return ok({ data: { subscriptions, events: WEBHOOK_EVENTS } });
    });
  });

  bus.handle(
    'hooks.replay',
    async (input: { tenantId: string; subscriptionId: string; eventIds?: string[]; since?: string; failedOnly?: boolean }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      if (!input.eventIds && input.since === undefined)
        return err(new NoemaError('input.invalid', 'name the events, or a time since when', { params: { field: 'eventIds' } }));
      const since = input.since === undefined ? undefined : Date.parse(input.since);
      if (since !== undefined && !Number.isFinite(since))
        return err(new NoemaError('input.invalid', 'not a time', { params: { field: 'since' } }));
      return d.transact(person, async tx => {
        const allowed = await check(tx, person, 'webhook.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
        if (!allowed.ok) return allowed;
        const w = await tx.hooks.get(input.subscriptionId);
        if (!w || w.tenantId !== input.tenantId) return err(notFound());
        if (w.status !== 'active')
          return err(new NoemaError('input.constraint', 'the webhook is stopped', { params: { rule: 'webhook_stopped' } }));
        const replayed = await tx.hooks.replay(
          w.id,
          {
            ...(input.eventIds ? { eventIds: input.eventIds } : {}),
            ...(since !== undefined ? { since } : {}),
            ...(input.failedOnly ? { failedOnly: true } : {}),
          },
          now,
          d.newId,
        );
        await audited(tx, ctx, now, w.tenantId, 'hooks.replay', w.id, [String(replayed)]);
        const e = event(ctx, 'WebhookReplayed', w.tenantId, w.id, { subscriptionId: w.id, replayed });
        await tx.outbox.append([e]);
        return ok({ data: { replayed }, events: [e.id] });
      });
    },
  );
}

/** The worker's handler of the events a webhook may want: their deliveries. */
export const webhookConsumer =
  (d: { readonly queue: WebhookQueue; readonly now: () => number }) =>
  async (e: CloudEvent): Promise<void> => {
    // only the fields the event's schema declares leave; an event no longer marked leaves nothing (S1-R2-01)
    const out = webhookEvent(e);
    if (out) await d.queue.fanout(out, webhookBody(out), d.now());
  };

export interface WebhookPass {
  readonly sent: number;
  readonly retried: number;
  readonly failed: number;
}

/** One pass: up to `limit` due deliveries, signed and sent, `lanes` at a time. Each is claimed just before it is sent, so
 *  a subscription that stops (410, or unsubscribed) during the pass gets nothing more; the outcome and the next try are
 *  timed from when the answer came. */
export async function deliverWebhooks(
  d: { readonly queue: WebhookQueue; readonly sender: WebhookSender; readonly now: () => number },
  limit = 20,
  lanes = 1,
): Promise<WebhookPass> {
  let sent = 0;
  let retried = 0;
  let failed = 0;
  let left = limit;
  const lane = async (): Promise<void> => {
    while (left > 0) {
      left--;
      const [w] = await d.queue.claim(d.now(), 1);
      if (!w) return;
      const r = await d.sender.send(w, d.now());
      const done = d.now();
      const status = 'status' in r ? r.status : null;
      const error = 'error' in r ? r.error : status !== null && (status < 200 || status >= 300) ? `http_${String(status)}` : null;
      if (status !== null && status >= 200 && status < 300) {
        await d.queue.finish(w.id, w.attempts, 'sent', done, null, status, null, false);
        sent++;
        continue;
      }
      const gone = status === 410;
      const again = !gone && ('error' in r ? r.error !== 'private_address' : status === 408 || status === 429 || (status ?? 0) >= 500);
      if (again && w.attempts < WEBHOOK_MAX_ATTEMPTS) {
        const wait = WEBHOOK_RETRY_MS[w.attempts - 1] ?? WEBHOOK_RETRY_MS[WEBHOOK_RETRY_MS.length - 1] ?? 5_000;
        await d.queue.finish(w.id, w.attempts, 'pending', done, done + wait, status, error, false);
        retried++;
      } else {
        await d.queue.finish(w.id, w.attempts, 'failed', done, null, status, error, gone);
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, lanes) }, lane));
  return { sent, retried, failed };
}
