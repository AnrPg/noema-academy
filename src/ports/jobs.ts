/**
 * JobStore port: the server's long tasks (operations of kind job, docs/adr/011, 017). A job is created queued, claimed by
 * one worker with a lease, saves checkpoints while it runs, and ends done, failed or cancelled. A worker that dies leaves
 * its lease to expire; the next claim resumes the job from its last checkpoint.
 */
import type { ServerOutbox } from './dispatch.ts';

export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface Job {
  readonly id: string;
  readonly operation: string;
  /** the principal who started it */
  readonly owner: string;
  readonly tenant?: string;
  readonly input: unknown;
  readonly state: JobState;
  /** 0..1 */
  readonly progress: number;
  /** what the handler saved at its last checkpoint (null: none yet) */
  readonly checkpoint: unknown;
  readonly result?: unknown;
  readonly error?: { readonly code: string; readonly message: string };
  readonly attempts: number;
  readonly cancelRequested: boolean;
  /** epoch ms */
  readonly createdAt: number;
  readonly updatedAt: number;
  /** epoch ms the current lease ends (running jobs) */
  readonly leaseUntil?: number;
  /** epoch ms before which it is not run (scheduled jobs) */
  readonly runAfter?: number;
}

export interface NewJob {
  readonly id: string;
  readonly operation: string;
  readonly owner: string;
  readonly tenant?: string;
  readonly input: unknown;
  readonly runAfter?: number;
}

export interface JobStore {
  create(job: NewJob, now: number): Promise<Job>;
  get(id: string): Promise<Job | null>;
  /** An owner's jobs, newest first, after a cursor (the last id of the previous page). */
  list(owner: string, options: { readonly state?: JobState; readonly after?: string; readonly limit: number }): Promise<readonly Job[]>;
  /**
   * The oldest runnable job (queued, or running with an expired lease) of these operations, now leased to `worker`.
   * With `maxAttempts`, a running job whose lease ran out after that many claims (it took its worker down each time) is
   * not claimed again: it fails with compute.failed ("abandoned").
   */
  claim(operations: readonly string[], worker: string, now: number, leaseMs: number, maxAttempts?: number): Promise<Job | null>;
  /** Save progress and a checkpoint and renew the lease; false when the lease was lost (another worker has the job). */
  checkpoint(id: string, worker: string, progress: number, state: unknown, now: number, leaseMs: number): Promise<boolean>;
  finish(
    id: string,
    worker: string,
    outcome:
      | { readonly state: 'done'; readonly result: unknown }
      | { readonly state: 'failed'; readonly error: { readonly code: string; readonly message: string } }
      | { readonly state: 'cancelled' },
    now: number,
  ): Promise<boolean>;
  /** Ask a job to stop: a queued job is cancelled at once, a running one at its next checkpoint. The job after it. */
  requestCancel(id: string, now: number): Promise<Job | null>;
}

/** The job store and the outbox inside one transaction: a change and its events commit together (the outbox
    guarantee, docs/adr/013). */
export interface PlatformTx {
  readonly jobs: JobStore;
  readonly outbox: ServerOutbox;
}
export type PlatformUnitOfWork = <T>(work: (tx: PlatformTx) => Promise<T>) => Promise<T>;
