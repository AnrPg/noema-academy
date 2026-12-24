/**
 * Notifications on the operation bus (plan TH1-NOT, docs/adr/033): comm.get_notifications, comm.mark_read,
 * comm.get_preferences and comm.set_preferences, in the caller's unit of work, and `tell`, which the other features
 * call in theirs to notify people of what they did (a proposal, a post, a new member).
 *
 *  · A notification names its kind and ids only: the app and the e-mail say it in the person's language.
 *  · Every notification reaches the app; e-mail (and push, later) only as the person chose, after their quiet hours.
 *  · One notification of a kind per person and cause: telling it again changes nothing.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  channelsFor,
  clockOf,
  isTimeZone,
  MAX_PUSH_DEVICES,
  minutesOf,
  NOTIFY_KINDS,
  pushEndpointProblem,
  type Notification,
  type NotifyChannel,
  type NotifyKind,
  type NotifyPrefs,
} from '../../../contracts/notify.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { notificationLink, notificationSubjectOf } from '../domain/links.ts';

/** a notification's subject is at most this long (a title, cut) */
const SUBJECT_MAX = 120;
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

export interface NotifyDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the server's VAPID public key (base64url), or null when Web Push is not set up */
  readonly vapidPublicKey?: string | null;
}

const iso = (t: number): string => new Date(t).toISOString();
const safe = (raw: string): string => raw.replace(/[^A-Za-z0-9_-]/g, '');

/** Notify people in the caller's unit of work (the caller is the teller); the teller is never told of their own act.
 *  `source`: what caused it, so telling again changes nothing. */
export async function tell(
  tx: TenancyTx,
  n: {
    readonly tenantId: string;
    readonly kind: NotifyKind;
    readonly params: Readonly<Record<string, string>>;
    readonly source: string;
    readonly by: string;
    readonly at: number;
    readonly to: readonly string[];
    readonly newId: () => string;
  },
): Promise<void> {
  const to = [...new Set(n.to)].filter(p => p !== n.by);
  if (!to.length) return;
  await tx.notify.tell(
    to.map((personId): Notification => ({
      id: `nt_${safe(n.newId()).padEnd(6, '0')}`,
      personId,
      tenantId: n.tenantId,
      kind: n.kind,
      params: n.params,
      source: n.source,
      createdBy: n.by,
      createdAt: n.at,
      readAt: null,
    })),
  );
}

const prefsView = (p: NotifyPrefs): Record<string, unknown> => ({
  channels: Object.fromEntries(NOTIFY_KINDS.map(k => [k, channelsFor(p, k)])),
  ...(p.quiet ? { quiet: { from: clockOf(p.quiet.from), to: clockOf(p.quiet.to) } } : {}),
  timeZone: p.timeZone,
  locale: p.locale,
});

export function handleNotifyOperations(bus: OperationBus, d: NotifyDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/comm',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });

  bus.handle('comm.get_notifications', async (input: { unreadOnly?: boolean; cursor?: string; limit?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const limit = Math.min(input.limit ?? 30, 100);
      const sep = input.cursor?.indexOf('~') ?? -1;
      const before =
        input.cursor !== undefined && sep > 0 ? { createdAt: Number(input.cursor.slice(0, sep)), id: input.cursor.slice(sep + 1) } : null;
      if (input.cursor !== undefined && (!before || !Number.isSafeInteger(before.createdAt) || before.createdAt < 0)) {
        return err(new NoemaError('input.invalid', 'unknown cursor', { params: { field: 'cursor' } }));
      }
      const page = await tx.notify.mine(before, limit + 1, input.unreadOnly === true);
      const shown = page.slice(0, limit);
      const all = await tx.notify.deliveries(shown.map(n => n.id));
      // what each is about (R2-S3-06): the titles of the assignments and classes named, read as the person (each once)
      const titles = new Map<string, string>();
      for (const n of shown) {
        const about = notificationSubjectOf(n.kind, n.params);
        if (!about) continue;
        const k = 'assignmentId' in about ? `a:${about.assignmentId}` : `c:${about.classId}`;
        if (titles.has(k)) continue;
        const title =
          'assignmentId' in about ? (await tx.assign.get(about.assignmentId))?.title : (await tx.classroom.space(about.classId))?.title;
        titles.set(k, title ? title.slice(0, SUBJECT_MAX) : '');
      }
      const subjectOf = (n: Notification): string | null => {
        const about = notificationSubjectOf(n.kind, n.params);
        return about ? titles.get('assignmentId' in about ? `a:${about.assignmentId}` : `c:${about.classId}`) || null : null;
      };
      const notifications = shown.map(n => {
        const subject = subjectOf(n);
        const link = notificationLink(n.kind, n.params, n.createdBy === ctx.principal.id);
        return {
          id: n.id,
          tenantId: n.tenantId,
          kind: n.kind,
          params: n.params,
          ...(subject ? { subject } : {}),
          ...(link ? { link } : {}),
          createdAt: iso(n.createdAt),
          ...(n.readAt !== null ? { readAt: iso(n.readAt) } : {}),
          deliveries: all
            .filter(x => x.notificationId === n.id)
            .map(x => ({
              channel: x.channel,
              status: x.status,
              dueAt: iso(x.dueAt),
              ...(x.sentAt !== null ? { sentAt: iso(x.sentAt) } : {}),
            })),
        };
      });
      const last = shown.at(-1);
      return ok({
        data: {
          notifications,
          unread: await tx.notify.unread(),
          ...(page.length > limit && last ? { next: `${String(last.createdAt)}~${last.id}` } : {}),
        },
      });
    }),
  );

  bus.handle('comm.mark_read', async (input: { ids?: readonly string[]; all?: boolean }, ctx) => {
    const person = ctx.principal.id;
    if (input.all !== true && !input.ids?.length)
      return err(new NoemaError('input.invalid', 'name the notifications, or all', { params: { field: 'ids' } }));
    return d.transact(person, async tx => {
      const read = await tx.notify.markRead(input.all === true ? 'all' : (input.ids ?? []), d.now());
      const ev = event(ctx, 'noema.comm.NotificationsRead.v1', person, { personId: person, read });
      await tx.outbox.append([ev]);
      return ok({ data: { read, unread: await tx.notify.unread() }, events: [ev.id] });
    });
  });

  bus.handle('comm.get_preferences', async (_input: Record<string, never>, ctx) =>
    d.transact(ctx.principal.id, async tx => ok({ data: prefsView(await tx.notify.prefs()) })),
  );

  bus.handle(
    'comm.set_preferences',
    async (
      input: {
        channels?: Partial<Record<NotifyKind, readonly NotifyChannel[]>>;
        quiet?: { from: string; to: string };
        noQuiet?: boolean;
        timeZone?: string;
        locale?: string;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      if (input.timeZone !== undefined && !isTimeZone(input.timeZone))
        return err(new NoemaError('input.invalid', `unknown time zone ${input.timeZone}`, { params: { field: 'timeZone' } }));
      if (input.quiet && input.noQuiet) return err(new NoemaError('input.invalid', 'quiet hours, or none', { params: { field: 'quiet' } }));
      return d.transact(person, async tx => {
        const was = await tx.notify.prefs();
        const channels = { ...was.channels };
        for (const k of NOTIFY_KINDS) {
          const c = input.channels?.[k];
          if (c) channels[k] = [...new Set(c)];
        }
        const next: NotifyPrefs = {
          personId: person,
          channels,
          quiet: input.noQuiet ? null : input.quiet ? { from: minutesOf(input.quiet.from), to: minutesOf(input.quiet.to) } : was.quiet,
          timeZone: input.timeZone ?? was.timeZone,
          locale: input.locale ?? was.locale,
          updatedAt: d.now(),
        };
        await tx.notify.setPrefs(next);
        const ev = event(ctx, 'noema.comm.NotificationPreferencesSet.v1', person, { personId: person });
        await tx.outbox.append([ev]);
        return ok({ data: prefsView(next), events: [ev.id] });
      });
    },
  );

  // Web Push: the server's key for the browser's subscribe(), and the person's devices
  bus.handle('comm.get_push_key', () =>
    Promise.resolve(ok({ data: d.vapidPublicKey ? { available: true, publicKey: d.vapidPublicKey } : { available: false } })),
  );

  bus.handle('comm.subscribe_push', async (input: { endpoint: string; keys: { p256dh: string; auth: string } }, ctx) => {
    const person = ctx.principal.id;
    if (pushEndpointProblem(input.endpoint))
      return err(new NoemaError('input.invalid', 'not a browser’s push service', { params: { field: 'endpoint' } }));
    return d.transact(person, async tx => {
      const at = d.now();
      await tx.notify.subscribePush(
        { endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, createdAt: at },
        MAX_PUSH_DEVICES,
      );
      const ev = event(ctx, 'noema.comm.PushSubscribed.v1', person, { personId: person });
      await tx.outbox.append([ev]);
      return ok({ data: { devices: (await tx.notify.pushSubscriptions()).length }, events: [ev.id] });
    });
  });

  bus.handle('comm.get_push_state', async (input: { endpoint: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const s = await tx.notify.pushState(input.endpoint);
      return ok({ data: { subscribed: s.subscribed, accountMatches: s.mine } });
    }),
  );

  bus.handle('comm.unsubscribe_push', async (input: { endpoint: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const removed = await tx.notify.unsubscribePush(input.endpoint);
      const ev = event(ctx, 'noema.comm.PushUnsubscribed.v1', person, { personId: person, removed });
      await tx.outbox.append([ev]);
      return ok({ data: { removed, devices: (await tx.notify.pushSubscriptions()).length }, events: [ev.id] });
    });
  });
}
