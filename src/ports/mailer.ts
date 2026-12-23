/**
 * Mailer (plan TH1-NOT, decision Δ8: the owner's Brevo account): one e-mail to one address. A failure says whether to
 * try again (the service was busy or unreachable) or not (it refused this e-mail).
 */
export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export class MailError extends Error {
  /** worth trying again later */
  readonly transient: boolean;
  constructor(message: string, transient: boolean) {
    super(message);
    this.name = 'MailError';
    this.transient = transient;
  }
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}
