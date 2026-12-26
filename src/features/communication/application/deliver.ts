/**
 * The worker's deliveries (plan TH1-NOT, docs/adr/033): claim what is due, send it, record what became of it. An e-mail
 * says what happened in the person's language (i18n/email, reviewed catalogues only: an unreviewed language gets
 * English, docs/i18n.md §6.4) and names no one: the app shows the details to whoever may see them. A delivery that
 * cannot go (no mailer, no address, no push yet) is skipped; one the service refused fails; a busy or unreachable
 * service is tried again later, up to MAX_ATTEMPTS.
 */
import { MAX_ATTEMPTS, RETRY_MS, type NotifyKind } from '../../../contracts/notify.ts';
import type { DeliveryQueue, DeliveryWork } from '../../../ports/notify.ts';
import { MailError, type Mail, type Mailer } from '../../../ports/mailer.ts';
import type { Pusher } from '../../../ports/pusher.ts';
import { notificationLink } from '../domain/links.ts';

/** locale → key → message (i18n/<component>/<locale>.arb, without the @ entries) */
export type Catalogs = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The message of `key` in the best language there is for `locale` (the language itself, its base language, English). */
export function message(catalogs: Catalogs, locale: string, key: string, params: Readonly<Record<string, string>> = {}): string {
  const base = locale.split('-')[0] ?? locale;
  const m = catalogs[locale]?.[key] ?? catalogs[base]?.[key] ?? catalogs['en']?.[key] ?? key;
  // the e-mail texts use plain placeholders ({name}) and a flat choice by a parameter ({event, select, a {…} other {…}},
  // as a notification's params name what happened); anything else is left as written
  const chosen = m.replace(/\{([A-Za-z]\w*),\s*select,\s*((?:\w+\s*\{[^{}]*\}\s*)+)\}/g, (_all, name: string, body: string) => {
    const forms = new Map([...body.matchAll(/(\w+)\s*\{([^{}]*)\}/g)].map(x => [x[1] ?? '', x[2] ?? '']));
    return forms.get(params[name] ?? 'other') ?? forms.get('other') ?? '';
  });
  return chosen.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (all, name: string) => params[name] ?? all);
}

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The e-mail of a notification (no names, no content: what happened, and a link to the app). */
export function notificationMail(catalogs: Catalogs, w: DeliveryWork & { readonly email: string }, siteUrl: string): Mail {
  const k = (part: string): string => message(catalogs, w.locale, `email.notify.${w.kind satisfies NotifyKind}.${part}`, w.params);
  const c = (part: string): string => message(catalogs, w.locale, `email.notify.common.${part}`);
  const link = `${siteUrl.replace(/\/+$/, '')}/#/notifications`;
  const subject = k('subject');
  const body = k('body');
  return {
    to: w.email,
    subject,
    text: `${body}\n\n${c('open')}: ${link}\n\n${c('why')}\n`,
    html: [
      '<div style="font-family: system-ui, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2933; line-height: 1.5;">',
      `  <p style="margin: 0 0 20px;">${escape(body)}</p>`,
      `  <p style="margin: 0 0 24px;"><a href="${escape(link)}" style="display: inline-block; padding: 12px 20px; border-radius: 8px; background: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 600;">${escape(c('open'))}</a></p>`,
      `  <p style="margin: 24px 0 0; font-size: 13px; color: #7b8794;">${escape(c('why'))}</p>`,
      '</div>',
    ].join('\n'),
  };
}

/** What a device's service worker shows for a notification: the same words as the e-mail's subject and body, and the
 *  app's page of notifications. Encrypted for the device, so the push service reads none of it. */
export function notificationPush(catalogs: Catalogs, w: DeliveryWork, siteUrl: string): string {
  const k = (part: string): string => message(catalogs, w.locale, `email.notify.${w.kind satisfies NotifyKind}.${part}`, w.params);
  return JSON.stringify({
    title: k('subject'),
    body: k('body'),
    // the item itself when the notification names one (R2-S3-06), else the page of notifications
    url: `${siteUrl.replace(/\/+$/, '')}/${notificationLink(w.kind, w.params) ?? '#/notifications'}`,
    tag: w.notificationId,
  });
}

/** a push waits a day for a device that is off */
const PUSH_TTL_SEC = 86_400;
/** a pass starts no delivery after 5 minutes, so each one it starts (one request of at most 10 s per device, all devices
 *  at once) ends well inside the 10-minute claim */
const PASS_BUDGET_MS = 5 * 60_000;

export interface DeliverDeps {
  readonly queue: DeliveryQueue;
  /** null: no Web Push keys configured (push deliveries are skipped) */
  readonly pusher?: Pusher | null;
  /** null: no e-mail service configured (e-mail deliveries are skipped) */
  readonly mailer: Mailer | null;
  readonly catalogs: Catalogs;
  readonly siteUrl: string;
  readonly now: () => number;
}

/** One pass: claim up to `limit` due deliveries and send them; what became of them. */
export async function deliverDue(
  d: DeliverDeps,
  limit = 50,
): Promise<{ readonly sent: number; readonly skipped: number; readonly retried: number; readonly failed: number }> {
  const out = { sent: 0, skipped: 0, retried: 0, failed: 0 };
  const start = d.now();
  const work = await d.queue.claim(start, limit);
  for (const w of work) {
    const at = d.now();
    // a claim is held 10 minutes: what this pass cannot start in time goes back, unsent, for the next one
    if (at - start > PASS_BUDGET_MS) {
      await d.queue.finish(w.notificationId, w.channel, w.attempts, 'pending', at, at, 'deferred');
      out.retried++;
      continue;
    }
    const finish = (status: 'sent' | 'skipped' | 'failed' | 'pending', retryAt: number | null, error: string | null) =>
      d.queue.finish(w.notificationId, w.channel, w.attempts, status, at, retryAt, error);
    if (w.channel === 'push') {
      const outcome = await push(d, w);
      const done = d.now();
      const end = (status: 'sent' | 'skipped' | 'failed' | 'pending', retryAt: number | null, error: string | null) =>
        d.queue.finish(w.notificationId, w.channel, w.attempts, status, done, retryAt, error);
      if (outcome === 'sent') {
        await end('sent', null, null);
        out.sent++;
      } else if (outcome === 'push_unavailable' || outcome === 'no_device') {
        await end('skipped', null, outcome);
        out.skipped++;
      } else if (outcome === 'busy' && w.attempts < MAX_ATTEMPTS) {
        await end('pending', done + (RETRY_MS[w.attempts - 1] ?? RETRY_MS[RETRY_MS.length - 1] ?? 60_000), outcome);
        out.retried++;
      } else {
        await end('failed', null, outcome);
        out.failed++;
      }
      continue;
    }
    if (!d.mailer) {
      await finish('skipped', null, 'mail_unavailable');
      out.skipped++;
      continue;
    }
    if (!w.email) {
      await finish('skipped', null, 'no_address');
      out.skipped++;
      continue;
    }
    try {
      await d.mailer.send(notificationMail(d.catalogs, { ...w, email: w.email }, d.siteUrl));
      await finish('sent', null, null);
      out.sent++;
    } catch (thrown) {
      const transient = thrown instanceof MailError ? thrown.transient : true;
      const reason = thrown instanceof MailError ? thrown.message : 'mail_error';
      if (transient && w.attempts < MAX_ATTEMPTS) {
        await finish('pending', at + (RETRY_MS[w.attempts - 1] ?? RETRY_MS[RETRY_MS.length - 1] ?? 60_000), reason);
        out.retried++;
      } else {
        await finish('failed', null, reason);
        out.failed++;
      }
    }
  }
  return out;
}

/** One notification to every device of the person: sent when one took it; a device its push service says is gone (404,
 *  410) goes; a busy or unreachable service is tried again. */
async function push(d: DeliverDeps, w: DeliveryWork): Promise<'sent' | 'push_unavailable' | 'no_device' | 'busy' | 'refused'> {
  if (!d.pusher) return 'push_unavailable';
  const targets = await d.queue.pushTargets(w.personId);
  if (targets.length === 0) return 'no_device';
  const payload = notificationPush(d.catalogs, w, d.siteUrl);
  let busy = false;
  let refused = false;
  let gone = 0;
  let sent = false;
  const pusher = d.pusher;
  const answers = await Promise.all(targets.map(async t => ({ t, r: await pusher.send(t, { payload, ttl: PUSH_TTL_SEC }) })));
  for (const { t, r } of answers) {
    if ('error' in r) {
      if (r.error === 'not_push_service') {
        await d.queue.dropPushTarget(t.endpoint);
        gone++;
      } else busy = true;
    } else if (r.status >= 200 && r.status < 300) sent = true;
    else if (r.status === 404 || r.status === 410) {
      await d.queue.dropPushTarget(t.endpoint);
      gone++;
    } else if (r.status === 429 || r.status >= 500) busy = true;
    else refused = true;
  }
  if (sent) return 'sent';
  if (busy) return 'busy';
  if (gone === targets.length) return 'no_device';
  return refused ? 'refused' : 'no_device';
}
