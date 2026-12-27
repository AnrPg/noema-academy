/** In-memory ServerOutbox, MessageQueue (pgmq's semantics: visibility timeout, read count, archive), ConsumerInbox and
    JobStore (src/ports/dispatch.ts, src/ports/jobs.ts): the tests' adapters and a server run without a database. */
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import { undeclaredWebhookFields } from '../../contracts/webhooks.ts';
import type { ConsumerInbox, MessageQueue, OutboxRow, QueuedMessage, ServerOutbox } from '../../ports/dispatch.ts';
import type { Job, JobStore, NewJob, PlatformUnitOfWork } from '../../ports/jobs.ts';

export function memoryOutbox(
  now: () => number,
): ServerOutbox & { readonly rows: () => readonly (OutboxRow & { dispatched: boolean; queued: boolean })[] } {
  let seq = 0;
  const rows: (OutboxRow & { dispatched: boolean; queued: boolean; dispatchedAt?: number })[] = [];
  return {
    rows: () => rows,
    append(events: readonly CloudEvent[]) {
      // an event that may leave by webhook carries only the fields its catalogue schema declares: every test and gate over
      // this outbox checks every such emitter (phase-4 review S1-R2-01)
      for (const event of events) {
        const extra = undeclaredWebhookFields(event);
        if (extra.length) return Promise.reject(new Error(`${event.type}: fields its schema does not declare: ${extra.join(', ')}`));
      }
      // an event id is written once (as inst.outbox's unique event_id: a repeated event is the same event)
      for (const event of events)
        if (!rows.some(r => r.event.id === event.id)) rows.push({ seq: ++seq, event, at: now(), dispatched: false, queued: false });
      return Promise.resolve();
    },
    pending: limit => Promise.resolve(rows.filter(r => !r.dispatched).slice(0, limit)),
    markDispatched(seqs, queued) {
      const set = new Set(seqs);
      for (const r of rows)
        if (set.has(r.seq)) {
          r.dispatched = true;
          r.queued = queued;
          r.dispatchedAt = now();
        }
      return Promise.resolve();
    },
    purge(before) {
      let n = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r?.dispatched && r.at < before) {
          rows.splice(i, 1);
          n++;
        }
      }
      return Promise.resolve(n);
    },
  };
}

interface Msg {
  id: number;
  reads: number;
  body: unknown;
  visibleAt: number;
}

export function memoryQueue(now: () => number): MessageQueue & { readonly size: (queue: string) => number } {
  let seq = 0;
  const queues = new Map<string, Msg[]>();
  const archives = new Map<string, Msg[]>();
  const q = (name: string): Msg[] => {
    let list = queues.get(name);
    if (!list) {
      list = [];
      queues.set(name, list);
      archives.set(name, []);
    }
    return list;
  };
  const take = (name: string, id: number): Msg | undefined => {
    const list = q(name);
    const i = list.findIndex(m => m.id === id);
    return i < 0 ? undefined : list.splice(i, 1)[0];
  };
  return {
    size: name => q(name).length,
    ensure(name) {
      q(name);
      return Promise.resolve();
    },
    send(name, body, delaySec = 0) {
      const m: Msg = { id: ++seq, reads: 0, body, visibleAt: now() + delaySec * 1000 };
      q(name).push(m);
      return Promise.resolve(m.id);
    },
    read(name, visibilitySec, qty) {
      const t = now();
      const out: QueuedMessage[] = [];
      for (const m of q(name)) {
        if (out.length >= qty) break;
        if (m.visibleAt > t) continue;
        m.reads++;
        m.visibleAt = t + visibilitySec * 1000;
        out.push({ id: m.id, reads: m.reads, body: m.body });
      }
      return Promise.resolve(out);
    },
    remove(name, id) {
      take(name, id);
      return Promise.resolve();
    },
    retryLater(name, id, delaySec) {
      const m = q(name).find(x => x.id === id);
      if (m) m.visibleAt = now() + delaySec * 1000;
      return Promise.resolve();
    },
    bury(name, id) {
      const m = take(name, id);
      if (m) archives.get(name)?.unshift(m);
      return Promise.resolve();
    },
    buried(name, limit) {
      q(name);
      return Promise.resolve((archives.get(name) ?? []).slice(0, limit).map(m => ({ id: m.id, reads: m.reads, body: m.body })));
    },
  };
}

export function memoryInbox(): ConsumerInbox {
  /** key → lease end, or 'done' */
  const rows = new Map<string, number | 'done'>();
  const key = (consumer: string, eventId: string): string => `${consumer}\u0000${eventId}`;
  return {
    claim(consumer, eventId, now, leaseUntil) {
      const k = key(consumer, eventId);
      const r = rows.get(k);
      if (r === 'done') return Promise.resolve('done' as const);
      if (r !== undefined && r > now) return Promise.resolve('busy' as const);
      rows.set(k, leaseUntil);
      return Promise.resolve('claimed' as const);
    },
    complete(consumer, eventId) {
      rows.set(key(consumer, eventId), 'done');
      return Promise.resolve();
    },
    release(consumer, eventId) {
      rows.delete(key(consumer, eventId));
      return Promise.resolve();
    },
  };
}

/** The PlatformUnitOfWork over memory adapters (one process, nothing to roll back to). */
export const memoryPlatformTx =
  (jobs: JobStore, outbox: ServerOutbox): PlatformUnitOfWork =>
  work =>
    work({ jobs, outbox });

type Row = { -readonly [K in keyof Job]: Job[K] } & { worker?: string };

export function memoryJobStore(): JobStore & {
  /**
   * An erasure's platform step (inst.erase_step in Postgres): a person's own jobs in a tenant and every export of their
   * data; how many (deleted only when `apply`).
   */
  readonly forget: (tenant: string, subject: string, apply: boolean) => number;
} {
  const jobs = new Map<string, Row>();
  const copy = (r: Row): Job => {
    const job: Row = { ...r };
    delete job.worker;
    return job;
  };
  return {
    forget(tenant, subject, apply) {
      const about = (j: Row): boolean =>
        j.owner === subject ||
        (j.operation === 'audit.request_export' && (j.input as { subjectId?: unknown } | null)?.subjectId === subject);
      let n = 0;
      for (const [id, j] of jobs)
        if (j.tenant === tenant && about(j)) {
          n++;
          if (apply) jobs.delete(id);
        }
      return n;
    },
    create(j: NewJob, now) {
      const row: Row = {
        id: j.id,
        operation: j.operation,
        owner: j.owner,
        ...(j.tenant ? { tenant: j.tenant } : {}),
        input: j.input,
        state: 'queued',
        progress: 0,
        checkpoint: null,
        attempts: 0,
        cancelRequested: false,
        createdAt: now,
        updatedAt: now,
        ...(j.runAfter !== undefined ? { runAfter: j.runAfter } : {}),
      };
      jobs.set(j.id, row);
      return Promise.resolve(copy(row));
    },
    get: id => Promise.resolve(jobs.has(id) ? copy(jobs.get(id) as Row) : null),
    list(owner, o) {
      // newest first by (createdAt, id); the cursor is resolved from the whole store, so a job that changed state
      // between pages does not restart the listing
      const cursor = o.after ? jobs.get(o.after) : undefined;
      const before = (j: Row): boolean =>
        !cursor || j.createdAt < cursor.createdAt || (j.createdAt === cursor.createdAt && j.id < cursor.id);
      const page = [...jobs.values()]
        .filter(j => j.owner === owner && (!o.state || j.state === o.state) && before(j))
        .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
      return Promise.resolve(page.slice(0, o.limit).map(copy));
    },
    claim(operations, worker, now, leaseMs, maxAttempts = Number.POSITIVE_INFINITY) {
      for (const j of jobs.values())
        if (operations.includes(j.operation) && j.state === 'running' && (j.leaseUntil ?? 0) <= now && j.attempts >= maxAttempts) {
          j.state = 'failed';
          j.error = { code: 'compute.failed', message: `abandoned after ${String(j.attempts)} attempts` };
          delete j.leaseUntil;
          j.updatedAt = now;
        }
      const ready = [...jobs.values()]
        .filter(
          j =>
            operations.includes(j.operation) &&
            (j.runAfter ?? 0) <= now &&
            (j.state === 'queued' || (j.state === 'running' && (j.leaseUntil ?? 0) <= now)),
        )
        .sort((a, b) => a.createdAt - b.createdAt);
      const j = ready[0];
      if (!j) return Promise.resolve(null);
      j.state = 'running';
      j.worker = worker;
      j.leaseUntil = now + leaseMs;
      j.attempts++;
      j.updatedAt = now;
      return Promise.resolve(copy(j));
    },
    checkpoint(id, worker, progress, state, now, leaseMs) {
      const j = jobs.get(id);
      if (!j || j.state !== 'running' || j.worker !== worker) return Promise.resolve(false);
      j.progress = progress;
      j.checkpoint = state;
      j.leaseUntil = now + leaseMs;
      j.updatedAt = now;
      return Promise.resolve(true);
    },
    finish(id, worker, outcome, now) {
      const j = jobs.get(id);
      if (!j || j.state !== 'running' || j.worker !== worker) return Promise.resolve(false);
      j.state = outcome.state;
      if (outcome.state === 'done') {
        j.result = outcome.result;
        j.progress = 1;
      }
      if (outcome.state === 'failed') j.error = outcome.error;
      delete j.leaseUntil;
      j.updatedAt = now;
      return Promise.resolve(true);
    },
    requestCancel(id, now) {
      const j = jobs.get(id);
      if (!j) return Promise.resolve(null);
      if (j.state === 'queued') j.state = 'cancelled';
      else if (j.state === 'running') j.cancelRequested = true;
      j.updatedAt = now;
      return Promise.resolve(copy(j));
    },
  };
}
