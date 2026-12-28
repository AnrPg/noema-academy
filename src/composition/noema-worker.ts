/**
 * noema-worker (docs/adr/013, 017; plan F1-DSP, P0-WRK): the loops beside noema-api — the dispatcher (outbox → the
 * queues of the subscribers), one consumer per subscriber, the job runner and the outbox retention. `createWorker` wires
 * them over any adapters (tests use memory ones); `npm run worker` runs them on Postgres + pgmq (NOEMA_DATABASE_URL):
 * the event loop and a few job lanes side by side, so a long job never holds up event delivery. On SIGTERM no new pass
 * and no new job starts, the pass and the jobs under way finish (a job cut off by the pod's grace period resumes
 * elsewhere from its last checkpoint), then the connection closes.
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
  /**
   * Runs the dispatcher's pass alone (one replica at a time, in one transaction: Postgres, pgDispatchOnce); null: another
   * replica dispatches now. Without it the pass runs on `outbox` and `queue` as they are.
   */
  readonly dispatchOnce?: <T>(
    work: (d: { readonly outbox: ServerOutbox; readonly queue: MessageQueue }) => Promise<T>,
  ) => Promise<T | null>;
  /** days a dispatched event stays in the outbox (default 30) */
  readonly outboxDays?: number;
}

export interface Worker {
  readonly subscriptions: SubscriptionRegistry;
  readonly jobs: JobRunner;
  subscribe(s: Subscriber, handler: EventHandler): void;
  handleJob(operation: string, handler: JobHandler): void;
  /** One pass of the event loops (dispatcher, then every consumer); how much each did. Jobs run apart (runJob). */
  tick(): Promise<{ readonly dispatched: number; readonly consumed: number }>;
  /** Claim and run one job; false when none is ready. */
  runJob(): Promise<boolean>;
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
      const pass = (o: { readonly outbox: ServerOutbox; readonly queue: MessageQueue }) => dispatch({ ...o, subscriptions });
      const r = (d.dispatchOnce ? await d.dispatchOnce(pass) : await pass(d)) ?? { messages: 0, unreadable: [] };
      metric('noema.dispatch.messages', r.messages, 'platform.dispatch');
      // an event that could not be read was set aside so the ones after it go: an error, for the alerts (its seq says
      // which row of inst.outbox to look at)
      if (r.unreadable.length)
        d.tracer.log('error', 'noema.dispatch.unreadable', {
          'noema.events': r.unreadable.length,
          'noema.outbox.seq': r.unreadable[0] ?? 0,
        });
      let consumed = 0;
      for (const [id, h] of handlers) {
        const c = await consume({ queue: d.queue, inbox: d.inbox, now: d.now }, id, h);
        consumed += c.handled;
        metric('noema.dispatch.buried', c.buried, 'platform.consume');
        // a buried message is work that will not happen by itself (an erasure stays open): an error, for the alerts
        if (c.buried) d.tracer.log('error', 'noema.dispatch.buried', { 'noema.subscriber': id, 'noema.events': c.buried });
      }
      return { dispatched: r.messages, consumed };
    },
    runJob: async () => (await jobs.runOne()) !== null,
    purge: () => purgeOutbox(d.outbox, d.now(), d.outboxDays ?? 30),
  };
}
