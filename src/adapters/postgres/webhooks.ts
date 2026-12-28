/**
 * WebhookStore and WebhookQueue over cloud/sql/institutions/011_webhooks.sql (plan P0-HOOK). The store runs in the
 * tenancy transaction, which names the person; row-level security lets only the tenant's managers in, and the column
 * grants keep the signing secret from being read back (the store names its columns). The queue is the worker's:
 * inst.webhook_fanout, inst.claim_webhooks and inst.finish_webhook. Statements are parameterised.
 */
import { MAX_REPLAY, type WebhookDelivery, type WebhookDeliveryStatus, type WebhookSubscription } from '../../contracts/webhooks.ts';
import type { WebhookQueue, WebhookStore, WebhookWork } from '../../ports/webhooks.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const SUB_COLUMNS = 'id, tenant_id, url, events, description, status, created_by, created_at, disabled_at, disabled_reason';
interface SubRow {
  id: string;
  tenant_id: string;
  url: string;
  events: string[];
  description: string;
  status: 'active' | 'disabled';
  created_by: string;
  created_at: Num;
  disabled_at: Num | null;
  disabled_reason: string | null;
}
const subOf = (r: SubRow): WebhookSubscription => ({
  id: r.id,
  tenantId: r.tenant_id,
  url: r.url,
  events: r.events,
  description: r.description,
  status: r.status,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
  disabledAt: r.disabled_at === null ? null : Number(r.disabled_at),
  disabledReason: r.disabled_reason,
});
interface DeliveryRow {
  id: string;
  subscription_id: string;
  tenant_id: string;
  event_id: string;
  event_type: string;
  replay: boolean;
  status: WebhookDeliveryStatus;
  attempts: number;
  due_at: Num;
  sent_at: Num | null;
  last_status: number | null;
  created_at: Num;
}
const deliveryOf = (r: DeliveryRow): WebhookDelivery => ({
  id: r.id,
  subscriptionId: r.subscription_id,
  tenantId: r.tenant_id,
  eventId: r.event_id,
  eventType: r.event_type,
  replay: r.replay,
  status: r.status,
  attempts: r.attempts,
  dueAt: Number(r.due_at),
  sentAt: r.sent_at === null ? null : Number(r.sent_at),
  lastStatus: r.last_status,
  createdAt: Number(r.created_at),
});

/** The store for the person the transaction was opened for. */
export function pgWebhookStore(tx: SqlClient): WebhookStore {
  return {
    async subscribe(w, secret, max) {
      // one subscription of the tenant at a time: the count and the insert agree
      await tx.query("select pg_advisory_xact_lock(hashtextextended('inst.webhook_subscriptions:' || $1, 0))", [w.tenantId]);
      const [c] = await tx.query<{ n: number }>(
        "select count(*)::int as n from inst.webhook_subscriptions where tenant_id = $1 and status = 'active'",
        [w.tenantId],
      );
      if ((c?.n ?? 0) >= max) return false;
      await tx.query(
        `insert into inst.webhook_subscriptions (id, tenant_id, url, events, description, secret, status, created_by, created_at)
         values ($1, $2, $3, $4::text[], $5, $6, $7, $8, $9)`,
        [w.id, w.tenantId, w.url, w.events, w.description, secret, w.status, w.createdBy, w.createdAt],
      );
      return true;
    },
    async list(tenantId) {
      const rows = await tx.query<SubRow>(
        `select ${SUB_COLUMNS} from inst.webhook_subscriptions where tenant_id = $1 order by created_at desc, id desc`,
        [tenantId],
      );
      return rows.map(subOf);
    },
    async get(id) {
      const rows = await tx.query<SubRow>(`select ${SUB_COLUMNS} from inst.webhook_subscriptions where id = $1`, [id]);
      return rows[0] ? subOf(rows[0]) : null;
    },
    async disable(id, at, reason) {
      const rows = await tx.query<{ id: string }>(
        `update inst.webhook_subscriptions set status = 'disabled', disabled_at = $2, disabled_reason = $3
          where id = $1 and status = 'active' returning id`,
        [id, at, reason],
      );
      return rows.length === 1;
    },
    async deliveries(subscriptionId, limit) {
      const rows = await tx.query<DeliveryRow>(
        `select id, subscription_id, tenant_id, event_id, event_type, replay, status, attempts, due_at, sent_at, last_status, created_at
           from inst.webhook_deliveries where subscription_id = $1 order by created_at desc, id desc limit $2`,
        [subscriptionId, limit],
      );
      return rows.map(deliveryOf);
    },
    async replay(subscriptionId, which, at, newId) {
      const firsts = await tx.query<{ id: string }>(
        `select id from inst.webhook_deliveries
          where subscription_id = $1 and not replay
            and ($2::text[] is null or event_id = any($2::text[]))
            and ($3::bigint is null or created_at >= $3)
            and (not $4 or status = 'failed')
          order by created_at, id limit $5`,
        [subscriptionId, which.eventIds ?? null, which.eventIds ? null : (which.since ?? null), which.failedOnly === true, MAX_REPLAY],
      );
      if (firsts.length === 0) return 0;
      const ids = firsts.map(r => r.id);
      const fresh = ids.map(() => `wd_${newId().replace(/[^A-Za-z0-9_-]/g, '')}`);
      await tx.query(
        `insert into inst.webhook_deliveries (id, subscription_id, tenant_id, event_id, event_type, body, replay, status, due_at, created_at)
         select f.fresh, d.subscription_id, d.tenant_id, d.event_id, d.event_type, d.body, true, 'pending', $3, $3
           from unnest($1::text[], $2::text[]) as f(old, fresh) join inst.webhook_deliveries d on d.id = f.old`,
        [ids, fresh, at],
      );
      return ids.length;
    },
  };
}

/** The worker's queue: the database's functions, outside any person's unit of work. */
export function pgWebhookQueue(sql: SqlClient): WebhookQueue {
  return {
    async fanout(e, body, now) {
      const rows = await sql.query<{ n: number }>('select inst.webhook_fanout(($1::text)::jsonb, $2, $3) as n', [
        JSON.stringify(e),
        body,
        now,
      ]);
      return rows[0]?.n ?? 0;
    },
    async claim(now, limit) {
      const rows = await sql.query<{
        id: string;
        subscription_id: string;
        url: string;
        secret: string;
        event_id: string;
        body: string;
        attempts: number;
      }>('select * from inst.claim_webhooks($1, $2)', [now, limit]);
      return rows.map((r): WebhookWork => ({
        id: r.id,
        subscriptionId: r.subscription_id,
        url: r.url,
        secret: r.secret,
        eventId: r.event_id,
        body: r.body,
        attempts: r.attempts,
      }));
    },
    async finish(id, attempt, status, at, retryAt, httpStatus, error, gone) {
      const rows = await sql.query<{ ok: boolean }>('select inst.finish_webhook($1, $2, $3, $4, $5, $6, $7, $8) as ok', [
        id,
        attempt,
        status,
        at,
        retryAt,
        httpStatus,
        error,
        gone,
      ]);
      return rows[0]?.ok === true;
    },
  };
}
