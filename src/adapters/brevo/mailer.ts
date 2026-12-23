/**
 * Mailer over Brevo's transactional e-mail API (POST https://api.brevo.com/v3/smtp/email, header api-key;
 * https://developers.brevo.com/docs/send-a-transactional-email). Busy (429) or failing (5xx) or unreachable: try again;
 * any other refusal: not. The key and the sender come from the worker's settings; nothing of the e-mail is logged.
 */
import { MailError, type Mailer } from '../../ports/mailer.ts';

export interface BrevoSettings {
  readonly apiKey: string;
  /** "Noema Academy <no-reply@example.org>" or a bare address */
  readonly from: string;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly endpoint?: string;
  /** how long one request may take before it is given up (and tried again later); default 10 s */
  readonly timeoutMs?: number;
}

export function parseSender(from: string): { readonly email: string; readonly name?: string } {
  const m = /^\s*(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(from);
  if (m?.[2]) return m[1] ? { email: m[2], name: m[1].replace(/^"|"$/g, '') } : { email: m[2] };
  return { email: from.trim() };
}

export function brevoMailer(s: BrevoSettings): Mailer {
  const sender = parseSender(s.from);
  return {
    async send(mail) {
      let res: Response;
      try {
        res = await s.fetch(s.endpoint ?? 'https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          signal: AbortSignal.timeout(s.timeoutMs ?? 10_000),
          headers: { 'api-key': s.apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender,
            to: [{ email: mail.to }],
            subject: mail.subject,
            textContent: mail.text,
            htmlContent: mail.html,
          }),
        });
      } catch {
        throw new MailError('brevo unreachable', true);
      }
      if (res.ok) return;
      throw new MailError(`brevo ${String(res.status)}`, res.status === 429 || res.status >= 500);
    },
  };
}
