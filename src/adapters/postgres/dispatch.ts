/**
 * Postgres adapters of the server's event plumbing and jobs (src/ports/dispatch.ts, src/ports/jobs.ts) over the tables of
 * cloud/sql/institutions/001_platform.sql and pgmq. Every statement is parameterised; queue names are checked against
 * pgmq's pattern before they reach SQL.
 */
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { ConsumerInbox, MessageQueue, OutboxRow, QueuedMessage, ServerOutbox } from '../../ports/dispatch.ts';
import type { Job, JobState, JobStore, NewJob, PlatformUnitOfWork } from '../../ports/jobs.ts';
import type { SqlClient } from '../../ports/sql.ts';

const QUEUE_RE = /^[a-z][a-z0-9_]{0,46}$/;
const queueName = (q: string): string => {
  if (!QUEUE_RE.test(q)) throw new Error(`queue name ${q}`);
  return q;
};
const ms = (t: unknown): number => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));
const iso = (t: number): string => new Date(t).toISOString();

export function pgOutbox(sql: SqlClient): ServerOutbox {
  return {
    async append(events: readonly CloudEvent[]) {
      for (const e of events)
        await sql.query(
          'insert into inst.outbox (event_id, type, source, tenant_id, event) values ($1, $2, $3, $4, ($5::text)::jsonb) on conflict (event_id) do nothing',
          [e.id, e.type, e.source, e.tenantid ?? null, JSON.stringify(e)],
        );
    },
    async pending(limit) {
      const rows = await sql.query<{ seq: string | number; event: CloudEvent; created_at: unknown }>(
        'select seq, event, created_at from inst.outbox where dispatched_at is null order by seq limit $1',
        [limit],
      );
      return rows.map((r): OutboxRow => ({ seq: Number(r.seq), event: r.event, at: ms(r.created_at) }));
    },
    async markDispatched(seqs, queued) {
      if (seqs.length)
        await sql.query('update inst.outbox set dispatched_at = now(), queued = $2 where seq = any($1::bigint[])', [seqs, queued]);
    },
    async purge(before) {
      const rows = await sql.query<{ n: string | number }>(
        'with gone as (delete from inst.outbox where dispatched_at is not null and created_at < $1 returning 1) select count(*) as n from gone',
        [iso(before)],
      );
      return Number(rows[0]?.n ?? 0);
    },
  };
}

interface PgmqRow {
  readonly msg_id: string | number;
  readonly read_ct: number;
  readonly message: unknown;
}
const toMessage = (r: PgmqRow): QueuedMessage => ({ id: Number(r.msg_id), reads: r.read_ct, body: r.message });

export function pgQueue(sql: SqlClient): MessageQueue {
  const made = new Set<string>();
  const ensure = async (q: string): Promise<void> => {
    if (made.has(q)) return;
    // a queue made by a migration (pgmq.create needs more than the API's role may have) is used as it is
    const known = await sql.query('select 1 from pgmq.list_queues() where queue_name = $1', [queueName(q)]);
    if (!known.length) await sql.query('select pgmq.create($1)', [queueName(q)]);
    made.add(q);
  };
  return {
    ensure,
    async send(q, body, delaySec = 0) {
      await ensure(q);
      const rows = await sql.query<{ send: string | number }>('select pgmq.send($1, ($2::text)::jsonb, $3::integer) as send', [
        q,
        JSON.stringify(body),
        delaySec,
      ]);
      return Number(rows[0]?.send ?? 0);
    },
    async read(q, visibilitySec, qty) {
      await ensure(q);
      return (await sql.query<PgmqRow>('select msg_id, read_ct, message from pgmq.read($1, $2, $3)', [q, visibilitySec, qty])).map(
        toMessage,
      );
    },
    async remove(q, id) {
      await sql.query('select pgmq.delete($1, $2::bigint)', [queueName(q), id]);
    },
    async retryLater(q, id, delaySec) {
      await sql.query('select pgmq.set_vt($1, $2::bigint, $3)', [queueName(q), id, delaySec]);
    },
    async bury(q, id) {
      await sql.query('select pgmq.archive($1, $2::bigint)', [queueName(q), id]);
    },
    async buried(q, limit) {
      await ensure(q);
      // pgmq keeps a queue's archive in pgmq.a_<queue>
      return (
        await sql.query<PgmqRow>(`select msg_id, read_ct, message from pgmq.a_${queueName(q)} order by archived_at desc limit $1`, [limit])
      ).map(toMessage);
    },
  };
}

export function pgInbox(sql: SqlClient): ConsumerInbox {
  return {
    async claim(consumer, eventId, now, leaseUntil) {
      // a new claim, or the take-over of one whose lease ran out and that never completed
      const taken = await sql.query(
        `insert into inst.inbox (consumer, event_id, claimed_until) values ($1, $2, $4)
         on conflict (consumer, event_id) do update set claimed_until = excluded.claimed_until
           where inst.inbox.handled_at is null and inst.inbox.claimed_until <= $3
         returning 1`,
        [consumer, eventId, new Date(now), new Date(leaseUntil)],
      );
      if (taken.length === 1) return 'claimed';
      const rows = await sql.query<{ done: boolean }>(
        'select handled_at is not null as done from inst.inbox where consumer = $1 and event_id = $2',
        [consumer, eventId],
      );
      return rows[0]?.done === false ? 'busy' : 'done';
    },
    async complete(consumer, eventId, now) {
      await sql.query('update inst.inbox set handled_at = $3, claimed_until = null where consumer = $1 and event_id = $2', [
        consumer,
        eventId,
        new Date(now),
      ]);
    },
    async release(consumer, eventId) {
      await sql.query('delete from inst.inbox where consumer = $1 and event_id = $2', [consumer, eventId]);
    },
  };
}

interface JobRow {
  readonly id: string;
  readonly operation: string;
  readonly owner: string;
  readonly tenant_id: string | null;
  readonly input: unknown;
  readonly state: JobState;
  readonly progress: number;
  readonly checkpoint: unknown;
  readonly result: unknown;
  readonly error: { code: string; message: string } | null;
  readonly attempts: number;
  readonly cancel_requested: boolean;
  readonly lease_until: unknown;
  readonly run_after: unknown;
  readonly created_at: unknown;
  readonly updated_at: unknown;
}
const toJob = (r: JobRow): Job => ({
  id: r.id,
  operation: r.operation,
  owner: r.owner,
  ...(r.tenant_id ? { tenant: r.tenant_id } : {}),
  input: r.input,
  state: r.state,
  progress: r.progress,
  checkpoint: r.checkpoint ?? null,
  ...(r.result !== null && r.result !== undefined ? { result: r.result } : {}),
  ...(r.error ? { error: r.error } : {}),
  attempts: r.attempts,
  cancelRequested: r.cancel_requested,
  createdAt: ms(r.created_at),
  updatedAt: ms(r.updated_at),
  ...(r.lease_until ? { leaseUntil: ms(r.lease_until) } : {}),
  ...(r.run_after ? { runAfter: ms(r.run_after) } : {}),
});

export function pgJobStore(sql: SqlClient): JobStore {
  const one = async (text: string, params: readonly unknown[]): Promise<Job | null> => {
    const r = (await sql.query<JobRow>(text, params))[0];
    return r ? toJob(r) : null;
  };
  return {
    async create(j: NewJob, now) {
      const r = await one(
        `insert into inst.jobs (id, operation, owner, tenant_id, input, state, run_after, created_at, updated_at)
         values ($1, $2, $3, $4, ($5::text)::jsonb, 'queued', $6, $7, $7) returning *`,
        [
          j.id,
          j.operation,
          j.owner,
          j.tenant ?? null,
          JSON.stringify(j.input ?? null),
          j.runAfter !== undefined ? iso(j.runAfter) : null,
          iso(now),
        ],
      );
      if (!r) throw new Error('job not created');
      return r;
    },
    get: id => one('select * from inst.jobs where id = $1', [id]),
    async list(owner, o) {
      const rows = await sql.query<JobRow>(
        `select * from inst.jobs where owner = $1 and ($2::text is null or state = $2)
           and ($3::text is null or (created_at, id) < (select created_at, id from inst.jobs where id = $3))
         order by created_at desc, id desc limit $4`,
        [owner, o.state ?? null, o.after ?? null, o.limit],
      );
      return rows.map(toJob);
    },
    async claim(operations, worker, now, leaseMs, maxAttempts) {
      if (maxAttempts !== undefined)
        await sql.query(
          `update inst.jobs set state = 'failed', lease_until = null, updated_at = $2,
                  error = jsonb_build_object('code', 'compute.failed', 'message', 'abandoned after ' || attempts || ' attempts')
           where operation = any($1::text[]) and state = 'running' and lease_until <= $2 and attempts >= $3`,
          [operations, iso(now), maxAttempts],
        );
      return one(
        `update inst.jobs set state = 'running', worker = $2, lease_until = $3::timestamptz + make_interval(secs => $4::double precision / 1000),
                attempts = attempts + 1, updated_at = $3
         where id = (select id from inst.jobs
                     where operation = any($1::text[]) and coalesce(run_after, '-infinity') <= $3
                       and (state = 'queued' or (state = 'running' and lease_until <= $3))
                     order by created_at limit 1 for update skip locked)
         returning *`,
        [operations, worker, iso(now), leaseMs],
      );
    },
    async checkpoint(id, worker, progress, state, now, leaseMs) {
      const rows = await sql.query(
        `update inst.jobs set progress = $3, checkpoint = ($4::text)::jsonb, updated_at = $5,
                lease_until = $5::timestamptz + make_interval(secs => $6::double precision / 1000)
         where id = $1 and worker = $2 and state = 'running' returning 1`,
        [id, worker, progress, JSON.stringify(state ?? null), iso(now), leaseMs],
      );
      return rows.length === 1;
    },
    async finish(id, worker, outcome, now) {
      const rows = await sql.query(
        `update inst.jobs set state = $3, result = ($4::text)::jsonb, error = ($5::text)::jsonb, updated_at = $6, lease_until = null,
                progress = case when $3 = 'done' then 1 else progress end
         where id = $1 and worker = $2 and state = 'running' returning 1`,
        [
          id,
          worker,
          outcome.state,
          outcome.state === 'done' ? JSON.stringify(outcome.result ?? null) : null,
          outcome.state === 'failed' ? JSON.stringify(outcome.error) : null,
          iso(now),
        ],
      );
      return rows.length === 1;
    },
    requestCancel: (id, now) =>
      one(
        `update inst.jobs set state = case when state = 'queued' then 'cancelled' else state end,
                cancel_requested = cancel_requested or state = 'running', updated_at = $2
         where id = $1 returning *`,
        [id, iso(now)],
      ),
  };
}

/** The PlatformUnitOfWork (src/ports/jobs.ts) over one Postgres transaction. */
export const pgPlatformTx =
  (sql: SqlClient): PlatformUnitOfWork =>
  work =>
    sql.transaction(tx => work({ jobs: pgJobStore(tx), outbox: pgOutbox(tx) }));

/**
 * The lease of a periodic task of the worker (inst.worker_leases, 028_iam.sql): one replica runs it per period, and a
 * rollout does not postpone it (the period's end is kept in the database, not in a pod's timer). `take` is true when
 * this holder now has the task until `now + ms`.
 */
export function pgTaskLease(sql: SqlClient): {
  take(task: string, holder: string, now: number, ms: number): Promise<boolean>;
} {
  return {
    async take(task, holder, now, ms) {
      const rows = await sql.query(
        `insert into inst.worker_leases (task, holder, until) values ($1, $2, $3::timestamptz + make_interval(secs => $4::double precision / 1000))
         on conflict (task) do update set holder = excluded.holder, until = excluded.until
           where inst.worker_leases.until <= $3::timestamptz
         returning 1`,
        [task, holder, iso(now), ms],
      );
      return rows.length === 1;
    },
  };
}

/**
 * The dispatcher's pass alone, in one transaction (S1-19): a transaction-scoped advisory lock lets one replica dispatch
 * at a time, and the outbox's marks commit together with the messages sent to pgmq. null: another replica is on it.
 */
export function pgDispatchOnce(sql: SqlClient) {
  return <T>(work: (d: { readonly outbox: ServerOutbox; readonly queue: MessageQueue }) => Promise<T>): Promise<T | null> =>
    sql.transaction(async tx => {
      const got = await tx.query<{ ok: boolean }>("select pg_try_advisory_xact_lock(hashtext('noema.outbox.dispatch')) as ok");
      if (!got[0]?.ok) return null;
      return work({ outbox: pgOutbox(tx), queue: pgQueue(tx) });
    });
}
