/**
 * Jobs on the server (plan P0-WRK, docs/adr/011, 017): an operation of kind job answers at once with a handle; the worker
 * runs it with a lease, the handler saves checkpoints, and a job cut off half way (the worker died, the pod moved) is
 * claimed again after its lease and resumes from its last checkpoint. Cancelling a running job takes effect at its next
 * checkpoint. jobs.get, jobs.list and jobs.cancel read and change the store through the operation bus.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Job, JobState, JobStore, PlatformUnitOfWork } from '../../../ports/jobs.ts';
import type { OperationBus } from './operation-bus.ts';

/** What a running handler can do. */
export interface JobContext<S = unknown> {
  readonly job: Job;
  /** the state saved at the last checkpoint (null on the first run) */
  readonly resumed: S | null;
  /**
   * Save progress (0..1) and the state to resume from. Resolves false when the job must stop: it was cancelled, or this
   * worker lost its lease. A handler stops as soon as it gets false.
   */
  checkpoint(progress: number, state: S): Promise<boolean>;
}

export type JobHandler = (input: never, ctx: JobContext<never>) => Promise<unknown>;

/** Thrown by a handler that saw `checkpoint` answer false. */
export class JobStopped extends Error {
  constructor() {
    super('job stopped');
  }
}

export interface JobRunnerDeps {
  readonly store: JobStore;
  readonly now: () => number;
  readonly worker: string;
  readonly leaseMs?: number;
  /** runs after which a job that keeps failing is given up (default 3) */
  readonly maxAttempts?: number;
}

export interface JobRunner {
  handle(operation: string, handler: JobHandler): void;
  /** Claim and run one job; what happened to it (null: nothing to run). */
  runOne(): Promise<{ readonly id: string; readonly state: JobState | 'lost' } | null>;
}

export function createJobRunner(d: JobRunnerDeps): JobRunner {
  const leaseMs = d.leaseMs ?? 60_000;
  const maxAttempts = d.maxAttempts ?? 3;
  const handlers = new Map<string, JobHandler>();
  return {
    handle(operation, handler) {
      handlers.set(operation, handler);
    },
    async runOne() {
      const job = await d.store.claim([...handlers.keys()], d.worker, d.now(), leaseMs, maxAttempts);
      if (!job) return null;
      const handler = handlers.get(job.operation);
      if (!handler) return null;
      if (job.cancelRequested) {
        await d.store.finish(job.id, d.worker, { state: 'cancelled' }, d.now());
        return { id: job.id, state: 'cancelled' };
      }
      // set inside checkpoint(), read after the handler returns
      const stop = { lost: false, cancelled: false };
      const ctx: JobContext = {
        job,
        resumed: job.checkpoint ?? null,
        async checkpoint(progress, state) {
          const kept = await d.store.checkpoint(job.id, d.worker, Math.min(1, Math.max(0, progress)), state, d.now(), leaseMs);
          if (!kept) {
            stop.lost = true;
            return false;
          }
          const now = await d.store.get(job.id);
          if (now?.cancelRequested) {
            stop.cancelled = true;
            return false;
          }
          return true;
        },
      };
      try {
        const result = await handler(job.input as never, ctx as JobContext<never>);
        if (stop.lost) return { id: job.id, state: 'lost' };
        if (stop.cancelled) {
          await d.store.finish(job.id, d.worker, { state: 'cancelled' }, d.now());
          return { id: job.id, state: 'cancelled' };
        }
        await d.store.finish(job.id, d.worker, { state: 'done', result }, d.now());
        return { id: job.id, state: 'done' };
      } catch (thrown) {
        if (stop.lost) return { id: job.id, state: 'lost' };
        if (stop.cancelled || thrown instanceof JobStopped) {
          await d.store.finish(job.id, d.worker, { state: 'cancelled' }, d.now());
          return { id: job.id, state: 'cancelled' };
        }
        const e = NoemaError.from(thrown);
        // a retryable failure leaves the job to be claimed again after its lease, until maxAttempts runs
        if (e.retryable && job.attempts < maxAttempts) return { id: job.id, state: 'running' };
        await d.store.finish(job.id, d.worker, { state: 'failed', error: { code: e.code, message: e.message } }, d.now());
        return { id: job.id, state: 'failed' };
      }
    },
  };
}

const view = (j: Job): Record<string, unknown> => ({
  id: j.id,
  operation: j.operation,
  state: j.state,
  progress: j.progress,
  ...(j.state === 'done' ? { result: j.result } : {}),
  ...(j.error ? { error: j.error } : {}),
});

/** jobs.get, jobs.list and jobs.cancel on the bus: a caller sees and cancels only their own jobs; a cancel writes
    JobCancelled to the outbox. */
export function handleJobOperations(
  bus: OperationBus,
  d: { readonly store: JobStore; readonly transact: PlatformUnitOfWork; readonly now: () => number; readonly newId: () => string },
): void {
  const { store, now } = d;
  const mine = async (id: string, who: string): Promise<Job | null> => {
    const j = await store.get(id);
    return j && j.owner === who ? j : null;
  };
  const missing = (id: string): NoemaError => new NoemaError('state.not_found', `no job ${id}`, { params: { entity: 'job', id } });
  bus.handle('jobs.get', async (input: { id: string }, ctx) => {
    const j = await mine(input.id, ctx.principal.id);
    return j ? ok({ data: view(j) }) : err(missing(input.id));
  });
  bus.handle('jobs.list', async (input: { state?: JobState; cursor?: string; limit?: number }, ctx) => {
    const limit = input.limit ?? 20;
    const rows = await store.list(ctx.principal.id, {
      ...(input.state ? { state: input.state } : {}),
      ...(input.cursor ? { after: input.cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return ok({
      data: {
        jobs: page.map(j => ({ id: j.id, operation: j.operation, state: j.state })),
        ...(rows.length > limit && last ? { next: last.id } : {}),
      },
    });
  });
  bus.handle('jobs.cancel', async (input: { id: string }, ctx) => {
    const j = await mine(input.id, ctx.principal.id);
    if (!j) return err(missing(input.id));
    // the cancel and its event commit together (the outbox guarantee)
    const { state, event } = await d.transact(async tx => {
      const after = (await tx.jobs.requestCancel(j.id, now())) ?? j;
      const s = after.state === 'done' || after.state === 'failed' ? after.state : 'cancelled';
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/platform',
        type: 'noema.platform.JobCancelled.v1',
        subject: j.id,
        time: new Date(now()).toISOString(),
        datacontenttype: 'application/json',
        ...(j.tenant ? { tenantid: j.tenant } : {}),
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { id: j.id, state: s },
      };
      await tx.outbox.append([e]);
      return { state: s, event: e };
    });
    return ok({ data: { id: j.id, state }, events: [event.id] });
  });
}
