/**
 * The dispatcher and the consumers of the server's events (docs/adr/013, plan F1-DSP).
 *
 *   outbox ──dispatch()──▶ one queue per subscriber ──consume()──▶ inbox check ──▶ handler
 *
 * • A queue only with a subscriber: an event nobody subscribes to is marked dispatched and stays in the outbox until
 *   retention purges it; it is never enqueued.
 * • At least once on the wire, once in effect: a consumer claims each event id in its inbox before handling it, so a
 *   message delivered twice runs once; a handler that fails releases its claim and the message shows again after a
 *   backoff (2^reads seconds, at most 15 minutes); after `maxAttempts` reads it is buried in the queue's archive (the
 *   dead letters).
 * Pure: the clock, the queue, the outbox and the inbox are ports.
 */
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { ConsumerInbox, MessageQueue, ServerOutbox } from '../../../ports/dispatch.ts';

export type SubscriberKind = 'context' | 'projection' | 'webhook';

export interface Subscriber {
  /** the queue's name too: [a-z][a-z0-9_]{0,46} (pgmq's limit) */
  readonly id: string;
  readonly kind: SubscriberKind;
  /** event names of the catalogue ("AssignmentPublished"), or "<context>.*" for every event of a context's source */
  readonly events: readonly string[];
}

const QUEUE_RE = /^[a-z][a-z0-9_]{0,46}$/;
/** "noema.<context>.<Name>.v1" → "<Name>" */
export const eventName = (type: string): string => type.split('.').slice(2, -1).join('.');

export interface SubscriptionRegistry {
  add(s: Subscriber): void;
  list(): readonly Subscriber[];
  /** the subscribers of one event */
  of(e: Pick<CloudEvent, 'type' | 'source'>): readonly Subscriber[];
}

export function createSubscriptions(): SubscriptionRegistry {
  const subs = new Map<string, Subscriber>();
  return {
    add(s) {
      if (!QUEUE_RE.test(s.id)) throw new Error(`subscriber id ${s.id}: [a-z][a-z0-9_]{0,46}`);
      if (subs.has(s.id)) throw new Error(`subscriber ${s.id} added twice`);
      subs.set(s.id, Object.freeze({ ...s, events: [...s.events] }));
    },
    list: () => [...subs.values()],
    of(e) {
      const name = eventName(e.type);
      return [...subs.values()].filter(s => s.events.some(p => p === name || (p.endsWith('.*') && e.source === p.slice(0, -2))));
    },
  };
}

export interface DispatchReport {
  readonly read: number;
  /** events that went to at least one queue */
  readonly queued: number;
  /** messages sent (one per subscriber of each event) */
  readonly messages: number;
  /** events left in the outbox for retention (no subscriber) */
  readonly unsubscribed: number;
}

/** One pass of the dispatcher: up to `batch` outbox events into their subscribers' queues. */
export async function dispatch(
  d: { readonly outbox: ServerOutbox; readonly queue: MessageQueue; readonly subscriptions: SubscriptionRegistry },
  batch = 100,
): Promise<DispatchReport> {
  const rows = await d.outbox.pending(batch);
  const queued: number[] = [];
  const skipped: number[] = [];
  let messages = 0;
  for (const row of rows) {
    const subs = d.subscriptions.of(row.event);
    if (!subs.length) {
      skipped.push(row.seq);
      continue;
    }
    for (const s of subs) {
      await d.queue.send(s.id, row.event);
      messages++;
    }
    queued.push(row.seq);
  }
  if (queued.length) await d.outbox.markDispatched(queued, true);
  if (skipped.length) await d.outbox.markDispatched(skipped, false);
  return { read: rows.length, queued: queued.length, messages, unsubscribed: skipped.length };
}

export type EventHandler = (event: CloudEvent) => Promise<void>;

export interface ConsumeOptions {
  readonly visibilitySec?: number;
  readonly batch?: number;
  readonly maxAttempts?: number;
}

export interface ConsumeReport {
  readonly handled: number;
  /** delivered again, already in the inbox: removed without running */
  readonly duplicates: number;
  readonly retried: number;
  readonly buried: number;
}

/** The backoff after the n-th failed read: 2^n seconds, at most 15 minutes. */
export const backoffSec = (reads: number): number => Math.min(900, 2 ** Math.max(1, reads));

/** One pass of one consumer over its queue. */
export async function consume(
  d: { readonly queue: MessageQueue; readonly inbox: ConsumerInbox },
  subscriber: string,
  handler: EventHandler,
  o: ConsumeOptions = {},
): Promise<ConsumeReport> {
  const maxAttempts = o.maxAttempts ?? 8;
  const messages = await d.queue.read(subscriber, o.visibilitySec ?? 60, o.batch ?? 20);
  let handled = 0;
  let duplicates = 0;
  let retried = 0;
  let buried = 0;
  for (const m of messages) {
    const event = m.body as CloudEvent;
    if (!(await d.inbox.claim(subscriber, event.id))) {
      await d.queue.remove(subscriber, m.id);
      duplicates++;
      continue;
    }
    try {
      await handler(event);
      await d.queue.remove(subscriber, m.id);
      handled++;
    } catch {
      await d.inbox.release(subscriber, event.id);
      if (m.reads >= maxAttempts) {
        await d.queue.bury(subscriber, m.id);
        buried++;
      } else {
        await d.queue.retryLater(subscriber, m.id, backoffSec(m.reads));
        retried++;
      }
    }
  }
  return { handled, duplicates, retried, buried };
}

/** Retention of the outbox: dispatched events older than `days` go. */
export const purgeOutbox = (outbox: ServerOutbox, now: number, days: number): Promise<number> => outbox.purge(now - days * 86_400_000);
