/**
 * The server's event plumbing (docs/adr/013): the transactional outbox, the queues (pgmq, decision Α2) and each consumer's
 * inbox. A command writes its events to the outbox in the same transaction as its change; the dispatcher (src/features/
 * platform/application/dispatch.ts) moves an event into the queue of each subscriber — and only when it has one; a
 * consumer reads its queue, records the event in its inbox (a second delivery is ignored) and handles it.
 * Memory adapters: src/adapters/memory/dispatch.ts; Postgres + pgmq: src/adapters/postgres/dispatch.ts.
 */
import type { CloudEvent } from '../contracts/events/cloudevents.ts';

/** An event in the outbox, with the outbox's own sequence number. */
export interface OutboxRow {
  readonly seq: number;
  readonly event: CloudEvent;
  /** epoch ms the event was written */
  readonly at: number;
}

export interface ServerOutbox {
  /** Write events (an adapter with transactions writes them in the caller's transaction). */
  append(events: readonly CloudEvent[]): Promise<void>;
  /** The oldest events not dispatched yet, in order. */
  pending(limit: number): Promise<readonly OutboxRow[]>;
  /** Mark events dispatched: `queued` when at least one subscriber got it, otherwise left for retention only. */
  markDispatched(seqs: readonly number[], queued: boolean): Promise<void>;
  /** Remove dispatched events older than `before` (epoch ms); how many went. */
  purge(before: number): Promise<number>;
}

/** A message read from a queue (pgmq.read). */
export interface QueuedMessage<T = unknown> {
  readonly id: number;
  /** how many times it has been read, this read included */
  readonly reads: number;
  readonly body: T;
}

export interface MessageQueue {
  ensure(queue: string): Promise<void>;
  send(queue: string, body: unknown, delaySec?: number): Promise<number>;
  /** Up to `qty` messages, each hidden from other readers for `visibilitySec`. */
  read(queue: string, visibilitySec: number, qty: number): Promise<readonly QueuedMessage[]>;
  /** Done: the message goes. */
  remove(queue: string, id: number): Promise<void>;
  /** Try again later: the message shows again after `delaySec`. */
  retryLater(queue: string, id: number, delaySec: number): Promise<void>;
  /** Given up: the message moves to the queue's archive (pgmq.archive), where the dead letters are read. */
  bury(queue: string, id: number): Promise<void>;
  /** The buried messages of a queue, newest first. */
  buried(queue: string, limit: number): Promise<readonly QueuedMessage[]>;
}

/** claimed: run the handler · done: handled before, drop the message · busy: another consumer holds a live claim */
export type InboxClaim = 'claimed' | 'done' | 'busy';

export interface ConsumerInbox {
  /** Claim an event id until `leaseUntil`. A claim whose lease ran out (its worker died) is taken over; only a
      completed event is a duplicate. */
  claim(consumer: string, eventId: string, now: number, leaseUntil: number): Promise<InboxClaim>;
  /** The handler succeeded: from now on every delivery of the event is a duplicate. */
  complete(consumer: string, eventId: string, now: number): Promise<void>;
  /** Forget a claim (the handler failed: the next delivery runs it again). */
  release(consumer: string, eventId: string): Promise<void>;
}
