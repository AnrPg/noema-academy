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

/** locale → key → message (i18n/<component>/<locale>.arb, without the @ entries) */
export type Catalogs = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The message of `key` in the best language there is for `locale` (the language itself, its base language, English). */
export function message(catalogs: Catalogs, locale: string, key: string, params: Readonly<Record<string, string>> = {}): string {
  const base = locale.split('-')[0] ?? locale;
  const m = catalogs[locale]?.[key] ?? catalogs[base]?.[key] ?? catalogs['en']?.[key] ?? key;
  // the e-mail texts use plain placeholders only ({name}); anything else is left as written
  return m.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (all, name: string) => params[name] ?? all);
}

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The e-mail of a notification (no names, no content: what happened, and a link to the app). */
export function notificationMail(catalogs: Catalogs, w: DeliveryWork & { readonly email: string }, siteUrl: string): Mail {
  const k = (part: string): string => message(catalogs, w.locale, `email.notify.${w.kind satisfies NotifyKind}.${part}`);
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

export interface DeliverDeps {
  readonly queue: DeliveryQueue;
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
  const work = await d.queue.claim(d.now(), limit);
  for (const w of work) {
    const at = d.now();
    const finish = (status: 'sent' | 'skipped' | 'failed' | 'pending', retryAt: number | null, error: string | null) =>
      d.queue.finish(w.notificationId, w.channel, w.attempts, status, at, retryAt, error);
    if (w.channel === 'push') {
      // Web Push comes with the app's subscriptions (plan P0-HOOK, PR 12b)
      await finish('skipped', null, 'push_unavailable');
      out.skipped++;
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
