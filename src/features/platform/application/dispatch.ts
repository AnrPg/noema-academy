/**
 * The dispatcher and the consumers of the server's events (docs/adr/013, plan F1-DSP).
 *
 *   outbox ──dispatch()──▶ one queue per subscriber ──consume()──▶ inbox check ──▶ handler
 *
 * • A queue only with a subscriber: an event nobody subscribes to is marked dispatched and stays in the outbox until
 *   retention purges it; it is never enqueued.
 * • An event the dispatcher cannot read (not an object with a string type and source) is set aside the same way and
 *   reported by its seq: it never holds up the events after it (the outbox of 2026-12, whose events were JSON strings,
 *   rolled back every pass and dispatched nothing).
 * • At least once on the wire, once in effect: a consumer claims each event id in its inbox (with a lease, so the claim
 *   of a worker that died is taken over) and marks it done only after the handler succeeded, so a message delivered
 *   twice runs once and none is lost; a handler that fails releases its claim and the message shows again after a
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
  /** event names of the catalogue ("AssignmentPublished"), or "<context>.*" for every event of a context (the source
      "/noema/<context>") */
  readonly events: readonly string[];
}

const QUEUE_RE = /^[a-z][a-z0-9_]{0,46}$/;
/** "noema.<context>.<Name>.v1" → "<Name>" */
export const eventName = (type: string): string => type.split('.').slice(2, -1).join('.');
/** "/noema/<context>" (the CloudEvents source, src/contracts/events/cloudevents.ts) → "<context>" */
export const sourceContext = (source: string): string => source.replace(/^\/noema\//, '');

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
      const context = sourceContext(e.source);
      return [...subs.values()].filter(s => s.events.some(p => p === name || (p.endsWith('.*') && context === p.slice(0, -2))));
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
  /** the seqs of events that could not be read: set aside (marked dispatched, never queued), for the alerts */
  readonly unreadable: readonly number[];
}

/** an event the dispatcher can route: an object whose type and source are strings */
const readable = (e: unknown): e is CloudEvent =>
  typeof e === 'object' &&
  e !== null &&
  !Array.isArray(e) &&
  typeof (e as { type?: unknown }).type === 'string' &&
  typeof (e as { source?: unknown }).source === 'string';

/** One pass of the dispatcher: up to `batch` outbox events into their subscribers' queues. */
export async function dispatch(
  d: { readonly outbox: ServerOutbox; readonly queue: MessageQueue; readonly subscriptions: SubscriptionRegistry },
  batch = 100,
): Promise<DispatchReport> {
  const rows = await d.outbox.pending(batch);
  const queued: number[] = [];
  const skipped: number[] = [];
  const unreadable: number[] = [];
  let messages = 0;
  for (const row of rows) {
    if (!readable(row.event)) {
      unreadable.push(row.seq);
      continue;
    }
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
  if (skipped.length || unreadable.length) await d.outbox.markDispatched([...skipped, ...unreadable], false);
  return { read: rows.length, queued: queued.length, messages, unsubscribed: skipped.length, unreadable };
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
  /** claimed by another consumer whose lease still runs: shown again when it ends */
  readonly busy: number;
}

/** The backoff after the n-th failed read: 2^n seconds, at most 15 minutes. */
export const backoffSec = (reads: number): number => Math.min(900, 2 ** Math.max(1, reads));

/** One pass of one consumer over its queue. */
export async function consume(
  d: { readonly queue: MessageQueue; readonly inbox: ConsumerInbox; readonly now: () => number },
  subscriber: string,
  handler: EventHandler,
  o: ConsumeOptions = {},
): Promise<ConsumeReport> {
  const maxAttempts = o.maxAttempts ?? 8;
  const visibilitySec = o.visibilitySec ?? 60;
  const messages = await d.queue.read(subscriber, visibilitySec, o.batch ?? 20);
  let handled = 0;
  let duplicates = 0;
  let retried = 0;
  let buried = 0;
  let busy = 0;
  for (const m of messages) {
    const event = m.body as CloudEvent;
    const now = d.now();
    const claim = await d.inbox.claim(subscriber, event.id, now, now + visibilitySec * 1000);
    if (claim === 'done') {
      await d.queue.remove(subscriber, m.id);
      duplicates++;
      continue;
    }
    if (claim === 'busy') {
      await d.queue.retryLater(subscriber, m.id, visibilitySec);
      busy++;
      continue;
    }
    try {
      await handler(event);
    } catch {
      await d.inbox.release(subscriber, event.id);
      if (m.reads >= maxAttempts) {
        await d.queue.bury(subscriber, m.id);
        buried++;
      } else {
        await d.queue.retryLater(subscriber, m.id, backoffSec(m.reads));
        retried++;
      }
      continue;
    }
    // acknowledged outside the handler's catch: once it succeeded, its claim is never released
    await d.inbox.complete(subscriber, event.id, d.now());
    handled++;
    // a failed delete only means one more delivery, which the inbox drops as a duplicate
    await d.queue.remove(subscriber, m.id).catch(() => undefined);
  }
  return { handled, duplicates, retried, buried, busy };
}

/** Retention of the outbox: dispatched events older than `days` go. */
export const purgeOutbox = (outbox: ServerOutbox, now: number, days: number): Promise<number> => outbox.purge(now - days * 86_400_000);
