/**
 * Webhooks (plan P0-HOOK, docs/adr/034). WebhookStore is a tenant manager's, inside their unit of work: subscriptions
 * and their deliveries, and replays. WebhookQueue is the worker's: it turns each event into deliveries for the
 * subscriptions that want it, claims what is due (with the subscription's address and signing secret, which no person
 * reads back) and records what became of it.
 * Memory: src/adapters/memory/tenancy.ts; PostgreSQL: src/adapters/postgres/webhooks.ts (cloud/sql/institutions/011_webhooks.sql).
 */
import type { CloudEvent } from '../contracts/events/cloudevents.ts';
import type { WebhookDelivery, WebhookDeliveryStatus, WebhookSubscription } from '../contracts/webhooks.ts';

export interface WebhookStore {
  /** A new subscription with its signing secret (kept; never read back through this port), unless its tenant has `max`
   *  active ones already (false; checked and written one subscription of the tenant at a time). */
  subscribe(s: WebhookSubscription, secret: string, max: number): Promise<boolean>;
  /** The tenant's subscriptions, newest first (the caller's tenants only). */
  list(tenantId: string): Promise<readonly WebhookSubscription[]>;
  get(id: string): Promise<WebhookSubscription | null>;
  /** Stop a subscription: no new deliveries, those waiting are not sent. False when it was not active. */
  disable(id: string, at: number, reason: string): Promise<boolean>;
  /** A subscription's latest deliveries, newest first. */
  deliveries(subscriptionId: string, limit: number): Promise<readonly WebhookDelivery[]>;
  /** Send again, with the same webhook-id, the events named (or those since `since`, or only the failed ones): one new
   *  delivery per event, due now; how many. `newId` names each. */
  replay(
    subscriptionId: string,
    which: { readonly eventIds?: readonly string[]; readonly since?: number; readonly failedOnly?: boolean },
    at: number,
    newId: () => string,
  ): Promise<number>;
}

/** A delivery the worker claimed, with what sending it needs. */
export interface WebhookWork {
  readonly id: string;
  readonly subscriptionId: string;
  readonly url: string;
  /** "whsec_…" (Standard Webhooks) */
  readonly secret: string;
  readonly eventId: string;
  readonly body: string;
  /** this try's number, from 1; it names the claim */
  readonly attempts: number;
}

export interface WebhookQueue {
  /** Deliveries for the active subscriptions of the event's tenant that want its kind (once per subscription); how many.
   *  None while an erasure of someone the body names is under way in that tenant. */
  fanout(event: CloudEvent, body: string, now: number): Promise<number>;
  /** Claim up to `limit` deliveries that are due (and those a stopped worker left claimed for 10 minutes); those of a
   *  stopped subscription are cancelled instead. */
  claim(now: number, limit: number): Promise<readonly WebhookWork[]>;
  /** What became of a claimed try: sent, failed for good, or pending again at `retryAt`; `gone` stops the subscription
   *  (the endpoint answered 410). False when the claim is no longer this try's. */
  finish(
    id: string,
    attempt: number,
    status: Exclude<WebhookDeliveryStatus, 'sending' | 'cancelled'>,
    at: number,
    retryAt: number | null,
    httpStatus: number | null,
    error: string | null,
    gone: boolean,
  ): Promise<boolean>;
}

/** Sends one signed webhook: the endpoint's HTTP status, or an error when it could not be reached or was refused. */
export interface WebhookSender {
  send(
    work: WebhookWork,
    at: number,
  ): Promise<{ readonly status: number } | { readonly error: 'unreachable' | 'timeout' | 'private_address' }>;
}
