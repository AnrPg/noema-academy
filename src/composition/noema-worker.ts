/**
 * noema-worker (docs/adr/013, 017; plan F1-DSP, P0-WRK): the loops beside noema-api — the dispatcher (outbox → the
 * queues of the subscribers), one consumer per subscriber, the job runner and the outbox retention. `createWorker` wires
 * them over any adapters (tests use memory ones); `npm run worker` runs them on Postgres + pgmq (NOEMA_DATABASE_URL) and
 * stops cleanly on SIGTERM: no new pass starts, the passes under way finish, then the connection closes.
 */
import { NoemaError } from '../kernel/errors.ts';
import type { CloudEvent } from '../contracts/events/cloudevents.ts';
import type { ConsumerInbox, MessageQueue, ServerOutbox } from '../ports/dispatch.ts';
import type { JobStore } from '../ports/jobs.ts';
import type { Tracer } from '../ports/telemetry.ts';
import {
  consume,
  createSubscriptions,
  dispatch,
  purgeOutbox,
  type EventHandler,
  type Subscriber,
  type SubscriptionRegistry,
} from '../features/platform/application/dispatch.ts';
import { createJobRunner, type JobHandler, type JobRunner } from '../features/platform/application/jobs.ts';

export interface WorkerDeps {
  readonly outbox: ServerOutbox;
  readonly queue: MessageQueue;
  readonly inbox: ConsumerInbox;
  readonly jobs: JobStore;
  readonly tracer: Tracer;
  readonly now: () => number;
  /** this worker's name (the pod's) */
  readonly worker: string;
  /** days a dispatched event stays in the outbox (default 30) */
  readonly outboxDays?: number;
}

export interface Worker {
  readonly subscriptions: SubscriptionRegistry;
  readonly jobs: JobRunner;
  subscribe(s: Subscriber, handler: EventHandler): void;
  handleJob(operation: string, handler: JobHandler): void;
  /** One pass of every loop; how much each did. */
  tick(): Promise<{ readonly dispatched: number; readonly consumed: number; readonly jobs: number }>;
  purge(): Promise<number>;
}

export function createWorker(d: WorkerDeps): Worker {
  const subscriptions = createSubscriptions();
  const handlers = new Map<string, EventHandler>();
  const jobs = createJobRunner({ store: d.jobs, now: d.now, worker: d.worker });
  const metric = (name: string, value: number, loop: string): void => {
    if (value) d.tracer.metric(name, value, { attributes: { 'noema.transport': 'worker', 'noema.operation': loop } });
  };
  return {
    subscriptions,
    jobs,
    subscribe(s, handler) {
      subscriptions.add(s);
      handlers.set(s.id, async (e: CloudEvent) => {
        // the event's trace continues in the consumer
        const span = d.tracer.start(`consume ${s.id}`, { kind: 'consumer', ...(e.traceparent ? { parent: e.traceparent } : {}) });
        try {
          await handler(e);
        } catch (thrown) {
          span.fail(NoemaError.from(thrown).code);
          throw thrown;
        } finally {
          span.end();
        }
      });
    },
    handleJob: (operation, handler) => {
      jobs.handle(operation, handler);
    },
    async tick() {
      const r = await dispatch({ outbox: d.outbox, queue: d.queue, subscriptions });
      metric('noema.dispatch.messages', r.messages, 'platform.dispatch');
      let consumed = 0;
      for (const [id, h] of handlers) {
        const c = await consume({ queue: d.queue, inbox: d.inbox }, id, h);
        consumed += c.handled;
        metric('noema.dispatch.buried', c.buried, 'platform.consume');
      }
      let ran = 0;
      while ((await jobs.runOne()) !== null) ran++;
      return { dispatched: r.messages, consumed, jobs: ran };
    },
    purge: () => purgeOutbox(d.outbox, d.now(), d.outboxDays ?? 30),
  };
}
