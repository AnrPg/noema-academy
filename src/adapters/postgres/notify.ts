/**
 * NotifyStore and DeliveryQueue over cloud/sql/institutions/010_notify.sql (plan TH1-NOT). The store runs in the tenancy
 * transaction, which names the person; row-level security decides what that person reads and writes, and the database
 * plans each notification's deliveries (inst.notification_plan). The queue is the worker's: inst.claim_deliveries and
 * inst.finish_delivery. Statements are parameterised.
 */
import {
  defaultPrefs,
  type Delivery,
  type DeliveryStatus,
  type Notification,
  type NotifyChannel,
  type NotifyKind,
  type NotifyPrefs,
} from '../../contracts/notify.ts';
import type { DeliveryQueue, NotifyStore } from '../../ports/notify.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
interface NotificationRow {
  id: string;
  person_id: string;
  tenant_id: string;
  kind: NotifyKind;
  params: Record<string, string>;
  source: string;
  created_by: string;
  created_at: Num;
  read_at: Num | null;
}
const notificationOf = (r: NotificationRow): Notification => ({
  id: r.id,
  personId: r.person_id,
  tenantId: r.tenant_id,
  kind: r.kind,
  params: r.params,
  source: r.source,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
  readAt: r.read_at === null ? null : Number(r.read_at),
});
const NOTIFICATION = 'id, person_id, tenant_id, kind, params, source, created_by, created_at, read_at';

export function pgNotifyStore(tx: SqlClient): NotifyStore {
  return {
    async tell(ns) {
      for (const n of ns) {
        // no RETURNING and no ON CONFLICT: the teller may not read what they wrote, nor what is there (the database drops
        // a notification told already: inst.notification_recipient)
        await tx.query(
          `insert into inst.notifications (id, person_id, tenant_id, kind, params, source, created_by, created_at)
           values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8)`,
          [n.id, n.personId, n.tenantId, n.kind, JSON.stringify(n.params), n.source, n.createdBy, n.createdAt],
        );
      }
    },
    async mine(before, limit, unreadOnly) {
      const rows = await tx.query<NotificationRow>(
        `select ${NOTIFICATION} from inst.notifications
          where person_id = inst.current_person()
            and ($1::boolean is false or read_at is null)
            and ($2::bigint is null or (created_at, id) < ($2::bigint, $3::text))
          order by created_at desc, id desc limit $4`,
        [unreadOnly, before?.createdAt ?? null, before?.id ?? '', limit],
      );
      return rows.map(notificationOf);
    },
    async unread() {
      const rows = await tx.query<{ n: Num }>(
        'select count(*) as n from inst.notifications where person_id = inst.current_person() and read_at is null',
      );
      return Number(rows[0]?.n ?? 0);
    },
    async markRead(ids, at) {
      const rows = await tx.query<{ id: string }>(
        `update inst.notifications set read_at = $1
          where person_id = inst.current_person() and read_at is null and ($2::text[] is null or id = any($2::text[]))
          returning id`,
        [at, ids === 'all' ? null : ids],
      );
      return rows.length;
    },
    async prefs() {
      const rows = await tx.query<{
        person_id: string;
        channels: NotifyPrefs['channels'];
        quiet_from: number | null;
        quiet_to: number | null;
        time_zone: string;
        locale: string;
        updated_at: Num;
      }>(
        `select person_id, channels, quiet_from, quiet_to, time_zone, locale, updated_at
           from inst.notify_prefs where person_id = inst.current_person()`,
      );
      const r = rows[0];
      const me = await tx.query<{ p: string }>('select inst.current_person() as p');
      if (!r) return defaultPrefs(me[0]?.p ?? '');
      return {
        personId: r.person_id,
        channels: r.channels,
        quiet: r.quiet_from === null || r.quiet_to === null ? null : { from: r.quiet_from, to: r.quiet_to },
        timeZone: r.time_zone,
        locale: r.locale,
        updatedAt: Number(r.updated_at),
      };
    },
    async setPrefs(p) {
      await tx.query(
        `insert into inst.notify_prefs (person_id, channels, quiet_from, quiet_to, time_zone, locale, updated_at)
         values ($1, ($2::text)::jsonb, $3, $4, $5, $6, $7)
         on conflict (person_id) do update set channels = excluded.channels, quiet_from = excluded.quiet_from,
           quiet_to = excluded.quiet_to, time_zone = excluded.time_zone, locale = excluded.locale,
           updated_at = excluded.updated_at`,
        [p.personId, JSON.stringify(p.channels), p.quiet?.from ?? null, p.quiet?.to ?? null, p.timeZone, p.locale, p.updatedAt],
      );
    },
    async pushSubscriptions() {
      const rows = await tx.query<{ person_id: string; endpoint: string; p256dh: string; auth: string; created_at: Num }>(
        'select person_id, endpoint, p256dh, auth, created_at from inst.push_subscriptions order by created_at desc, endpoint',
      );
      return rows.map(r => ({
        personId: r.person_id,
        endpoint: r.endpoint,
        p256dh: r.p256dh,
        auth: r.auth,
        createdAt: Number(r.created_at),
      }));
    },
    async subscribePush(s, max) {
      await tx.query('select inst.add_push_subscription($1, $2, $3, $4, $5)', [s.endpoint, s.p256dh, s.auth, s.createdAt, max]);
    },
    async unsubscribePush(endpoint) {
      const rows = await tx.query<{ endpoint: string }>('delete from inst.push_subscriptions where endpoint = $1 returning endpoint', [
        endpoint,
      ]);
      return rows.length === 1;
    },
    async pushState(endpoint) {
      // a definer function (031_platform_r2.sql): the person reads only their own rows, yet may learn whether this
      // device's endpoint is someone else's
      const rows = await tx.query<{ subscribed: boolean; mine: boolean }>('select * from inst.push_state($1)', [endpoint]);
      return { subscribed: rows[0]?.subscribed === true, mine: rows[0]?.mine === true };
    },
    async deliveries(notificationIds) {
      if (notificationIds.length === 0) return [];
      const rows = await tx.query<{
        notification_id: string;
        channel: NotifyChannel;
        person_id: string;
        due_at: Num;
        status: DeliveryStatus;
        attempts: number;
        sent_at: Num | null;
      }>(
        `select notification_id, channel, person_id, due_at, status, attempts, sent_at
           from inst.notification_deliveries where notification_id = any($1::text[]) order by notification_id, channel`,
        [notificationIds],
      );
      return rows.map((r): Delivery => ({
        notificationId: r.notification_id,
        channel: r.channel,
        personId: r.person_id,
        dueAt: Number(r.due_at),
        status: r.status,
        attempts: r.attempts,
        sentAt: r.sent_at === null ? null : Number(r.sent_at),
      }));
    },
  };
}

/** The worker's queue: the database's functions, outside any person's unit of work. */
export function pgDeliveryQueue(sql: SqlClient): DeliveryQueue {
  return {
    async pushTargets(personId) {
      return sql.query<{ endpoint: string; p256dh: string; auth: string }>('select * from inst.push_targets($1)', [personId]);
    },
    async dropPushTarget(endpoint) {
      await sql.query('select inst.drop_push_subscription($1)', [endpoint]);
    },
    async claim(now, limit) {
      const rows = await sql.query<{
        notification_id: string;
        channel: NotifyChannel;
        person_id: string;
        tenant_id: string;
        kind: NotifyKind;
        params: Record<string, string>;
        attempts: number;
        locale: string;
        email: string | null;
      }>('select * from inst.claim_deliveries($1, $2)', [now, limit]);
      return rows.map(r => ({
        notificationId: r.notification_id,
        channel: r.channel,
        personId: r.person_id,
        tenantId: r.tenant_id,
        kind: r.kind,
        params: r.params,
        attempts: r.attempts,
        locale: r.locale,
        email: r.email,
      }));
    },
    async finish(notificationId, channel, attempt, status, at, retryAt, error) {
      const rows = await sql.query<{ ok: boolean }>('select inst.finish_delivery($1, $2, $3, $4, $5, $6, $7) as ok', [
        notificationId,
        channel,
        attempt,
        status,
        at,
        retryAt,
        error,
      ]);
      return rows[0]?.ok === true;
    },
  };
}
