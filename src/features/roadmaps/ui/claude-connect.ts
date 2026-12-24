/**
 * 🔗 Connecting Claude to noema-academy: the screens of the connector's OAuth 2.1 consent page
 * (<site>/oauth/consent?authorization_id=…, docs/CLAUDE_CONNECTOR.md) — sign in to the cloud first, then the question
 * "Claude wants to …" with Allow / Deny — and the cloud's sign-in form they use. Light DOM (src/ui/screens/shell/css/pickers.css, src/ui/styles/cloud.css).
 *
 *   new NoemaCloudForm(port, done, back)            ☁️ sign in, or create an account
 *   new NoemaOauthSignIn(port, done)                the consent needs a signed-in learner: why, then the form
 *   new NoemaOauthConsent(port, authId, details)    the question
 *   new NoemaOauthFail(port, message)               the consent cannot go on (no cloud, an unknown request)
 */
import { html, nothing, type TemplateResult } from 'lit';
import { answerConsent, type OauthDetails } from '../application/claude-guide.ts';
import { returnHost } from '../domain/claude-guide.ts';
import { LightElement } from '../../translation/ui/light.ts';
import { brandHead } from './claude-guide.ts';
import { rich, type ClaudeGuidePort } from './claude-parts.ts';

/** ☁️ The cloud's sign-in: sign in, create an account, or a link to set a new password. */
export class NoemaCloudForm extends LightElement {
  static override properties = { mode: { state: true }, msg: { state: true }, busy: { state: true } };
  declare mode: 'in' | 'up';
  declare msg: string;
  declare busy: boolean;
  #email = '';
  #pw = '';
  #name = '';
  readonly #port: ClaudeGuidePort;
  readonly #done: () => void;
  readonly #back: () => void;

  constructor(port: ClaudeGuidePort, done: () => void, back: () => void) {
    super(port.i18n);
    this.#port = port;
    this.#done = done;
    this.#back = back;
    this.mode = 'in';
    this.msg = '';
    this.busy = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  protected override updated(): void {
    if (!this.contains(document.activeElement)) this.querySelector<HTMLInputElement>('input[type=email]')?.focus();
  }

  async #submit(): Promise<void> {
    const C = this.#port.cloud();
    if (!C) return;
    this.busy = true;
    this.msg = '…';
    try {
      if (this.mode === 'in') {
        await C.signIn(this.#email.trim(), this.#pw);
        this.#done();
      } else {
        const r = await C.signUp(this.#email.trim(), this.#pw, this.#name.trim());
        if (r?.session) this.#done();
        else {
          this.msg = '📧 ' + this.t('loader.cloud.confirmEmail');
          setTimeout(() => {
            this.mode = 'in';
          }, 2500);
        }
      }
    } catch (e) {
      this.msg = '⚠️ ' + this.i18n.err(e);
    } finally {
      this.busy = false;
    }
  }

  async #forgot(): Promise<void> {
    try {
      await this.#port.cloud()?.recover(this.#email.trim());
      this.msg = '📧 ' + this.t('loader.cloud.resetSent');
    } catch (e) {
      this.msg = '⚠️ ' + this.i18n.err(e);
    }
  }

  protected override render(): TemplateResult {
    const t = (k: string): string => this.t(k),
      signIn = this.mode === 'in';
    const input = (
      cls: string,
      type: string | null,
      key: string,
      auto: string | null,
      get: () => string,
      set: (v: string) => void,
    ): TemplateResult =>
      type
        ? html`<input
            class=${cls}
            type=${type}
            placeholder=${t(key)}
            autocomplete=${auto ?? nothing}
            .value=${get()}
            @input=${(e: Event): void => {
              set((e.target as HTMLInputElement).value);
            }}
          />`
        : html`<input
            class=${cls}
            placeholder=${t(key)}
            .value=${get()}
            @input=${(e: Event): void => {
              set((e.target as HTMLInputElement).value);
            }}
          />`;
    return html`${brandHead(signIn ? t('loader.cloud.signIn') : t('loader.cloud.createTitle'), t('loader.cloud.private'))}
      <div class="noema-form">
        ${
          signIn
            ? nothing
            : input(
                'noema-input',
                null,
                'loader.cloud.displayName',
                null,
                () => this.#name,
                v => {
                  this.#name = v;
                },
              )
        }
        ${input(
          'noema-input',
          'email',
          'loader.cloud.email',
          'email',
          () => this.#email,
          v => {
            this.#email = v;
          },
        )}
        ${input(
          'noema-input',
          'password',
          'loader.cloud.password',
          'current-password',
          () => this.#pw,
          v => {
            this.#pw = v;
          },
        )}
        <div class="tiny">${this.msg}</div>
        <div class="row">
          <button
            class="btn"
            @click=${(): void => {
              this.#back();
            }}
          >
            ${t('loader.back')}
          </button>
          <button class="btn primary" ?disabled=${this.busy} @click=${(): void => void this.#submit()}>
            ${signIn ? t('loader.cloud.signIn') : t('loader.cloud.createBtn')}
          </button>
        </div>
        <div class="row">
          <button
            class="tiny linkish"
            @click=${(): void => {
              this.mode = signIn ? 'up' : 'in';
            }}
          >
            ${signIn ? t('loader.cloud.noAccount') : t('loader.cloud.haveAccount')}
          </button>
          ${signIn ? html`<button class="tiny linkish" @click=${(): void => void this.#forgot()}>${t('loader.cloud.forgot')}</button>` : nothing}
        </div>
      </div>`;
  }
}

/** The consent needs a signed-in learner: a line on why, then ☁️ the sign-in form (its Back comes here). */
export class NoemaOauthSignIn extends LightElement {
  static override properties = { form: { state: true } };
  declare form: boolean;
  readonly #port: ClaudeGuidePort;
  readonly #done: () => void;
  #cloudForm: NoemaCloudForm | null = null;

  constructor(port: ClaudeGuidePort, done: () => void) {
    super(port.i18n);
    this.#port = port;
    this.#done = done;
    this.form = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  protected override render(): TemplateResult {
    if (this.form)
      return html`${(this.#cloudForm ??= new NoemaCloudForm(this.#port, this.#done, () => {
        this.form = false;
      }))}`;
    return html`${brandHead('🔗 ' + this.t('loader.oauth.title'), this.t('loader.oauth.signInSub'))}
      <div class="row noema-ovfoot">
        <button
          class="btn primary"
          @click=${(): void => {
            this.form = true;
          }}
        >
          ${'☁️ ' + this.t('loader.cloud.signIn')}
        </button>
      </div>`;
  }
}

/** "Claude wants to …": what the connector may do, the site it goes back to, Allow / Deny. */
export class NoemaOauthConsent extends LightElement {
  static override properties = { busy: { state: true }, notes: { state: true } };
  declare busy: boolean;
  /** what happened after an answer (the page stays when the server sends the learner nowhere) */
  declare notes: readonly { readonly text: string; readonly small: boolean }[];
  readonly #port: ClaudeGuidePort;
  readonly #authId: string;
  readonly #det: OauthDetails | null;

  constructor(port: ClaudeGuidePort, authId: string, details: OauthDetails | null) {
    super(port.i18n);
    this.#port = port;
    this.#authId = authId;
    this.#det = details;
    this.busy = false;
    this.notes = [];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  async #answer(action: 'approve' | 'deny'): Promise<void> {
    const C = this.#port.cloud();
    if (!C) return;
    this.busy = true;
    const r = await answerConsent(C, this.#authId, action);
    if (!r.ok) {
      this.busy = false;
      this.notes = [...this.notes, { text: '⚠️ ' + this.i18n.err(r.error), small: true }];
      return;
    }
    if (r.value) {
      this.#port.navigate(r.value);
      return;
    }
    this.notes = [
      ...this.notes,
      { text: action === 'approve' ? '✅ ' + this.t('loader.oauth.connected') : this.t('loader.oauth.cancelled'), small: false },
    ];
  }

  protected override render(): TemplateResult {
    const t = (k: string): string => this.t(k),
      who = this.#port.cloud()?.session()?.user?.email ?? '',
      back = returnHost(this.#det),
      client = this.#det?.client?.client_name || 'Claude'; // the client's own name
    return html`${brandHead('🔗 ' + t('loader.oauth.consentTitle'), who ? this.t('loader.oauth.signedInAs', { email: who }) : '')}
      <div class="noema-form">
        <p>${rich(this.i18n, 'loader.oauth.wants', { client: html`<b>${client}</b>` })}</p>
        <ul class="noema-consent">
          <li>${'✅ ' + t('loader.oauth.scopeList')}</li>
          <li>${'✅ ' + t('loader.oauth.scopePacks')}</li>
          <li>${'✅ ' + t('loader.oauth.scopeRoadmaps')}</li>
          <li>${'🚫 ' + t('loader.oauth.scopeNot')}</li>
        </ul>
        ${back ? html`<p class="tiny">${rich(this.i18n, 'loader.oauth.returnTo', { site: html`<b>${back}</b>` })}</p>` : nothing}
        <div class="row">
          <button class="btn" ?disabled=${this.busy} @click=${(): void => void this.#answer('deny')}>${t('loader.oauth.deny')}</button>
          <button class="btn primary" ?disabled=${this.busy} @click=${(): void => void this.#answer('approve')}>
            ${t('loader.oauth.allow')}
          </button>
        </div>
      </div>
      ${this.notes.map(n => (n.small ? html`<p class="tiny">${n.text}</p>` : html`<p>${n.text}</p>`))}`;
  }
}

/** The consent cannot go on: why, and the way into the app. */
export class NoemaOauthFail extends LightElement {
  readonly #port: ClaudeGuidePort;
  readonly #message: string;

  constructor(port: ClaudeGuidePort, message: string) {
    super(port.i18n);
    this.#port = port;
    this.#message = message;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  protected override render(): TemplateResult {
    return html`${brandHead(this.t('loader.oauth.title'))}
      <p>${'⚠️ ' + this.#message}</p>
      <div class="row noema-ovfoot"><a class="btn small" href=${this.#port.appHref()}>${this.t('loader.oauth.openApp')}</a></div>`;
  }
}
