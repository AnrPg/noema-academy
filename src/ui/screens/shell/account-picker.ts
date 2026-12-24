/**
 * Who is learning? The first screen of a device with several profiles, after Log out, and Me ▾ › Switch account: the
 * profiles of this device (a PIN asked for a locked one), a new profile (name, a face, an optional PIN), and the
 * cloud's sign-in, sign-up and password reset when the deployment has a cloud. It draws inside the start's overlay
 * (.noema-overlay > .noema-ovbox, src/ui/screens/shell/css/pickers.css); what it does goes through its `data` (the root's adapter).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaElement } from '../../core/element.ts';

export interface PickerAccount {
  readonly id: string;
  readonly name: string;
  readonly emoji?: string;
  readonly kind: 'local' | 'cloud';
  readonly email?: string | null;
  readonly pin?: string | null;
}
export interface PickerData {
  readonly appName: string;
  accounts(): readonly PickerAccount[];
  /** a PIN is right for the profile */
  checkPin(a: PickerAccount, pin: string): Promise<boolean>;
  /** makes a profile (its id from its name) and returns it */
  create(p: { name: string; emoji: string; pin: string }): Promise<PickerAccount>;
  /** the cloud can be signed in to here */
  cloud: boolean;
  signIn(email: string, pw: string): Promise<PickerAccount | null>;
  /** null: a confirmation e-mail was sent */
  signUp(email: string, pw: string, name: string): Promise<PickerAccount | null>;
  recover(email: string): Promise<void>;
  /** the outside accounts the server takes besides e-mail (['google']); optional */
  providers?(): Promise<readonly string[]>;
  /** leaves the page for the provider's sign-in; the app comes back signed in */
  signInWith?(provider: string): Promise<void>;
  /** the error of a sign-in with an outside account that just came back, once */
  oauthError?(): unknown;
  toast(text: string): void;
  err(e: unknown): string;
}

/** the faces a new profile can take */
/** Google's "G" mark in its own colours, for the "Continue with Google" button (Google's sign-in branding guidelines). */
const GOOGLE_G = html`<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <path
    fill="#EA4335"
    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
  />
  <path
    fill="#4285F4"
    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
  />
  <path
    fill="#FBBC05"
    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
  />
  <path
    fill="#34A853"
    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
  />
</svg>`;
export const PROFILE_FACES = ['🦉', '🦊', '🐼', '🐯', '🦄', '🐙', '🌵', '🚀', '🎧', '📚', '🧪', '🧠'] as const; // i18n-ignore (faces)

type Mode = 'list' | 'pin' | 'new' | 'in' | 'up';

export class NoemaAccountPicker extends NoemaElement {
  static override properties = {
    data: { attribute: false },
    mode: { state: true },
    msg: { state: true },
    busy: { state: true },
    providers: { state: true },
  };
  declare data: PickerData | undefined;
  declare mode: Mode;
  declare msg: string;
  declare busy: boolean;
  declare providers: readonly string[];
  #locked: PickerAccount | null = null;
  #face: string = PROFILE_FACES[0];

  constructor() {
    super();
    this.mode = 'list';
    this.msg = '';
    this.busy = false;
    this.providers = [];
  }
  override connectedCallback(): void {
    super.connectedCallback();
    const d = this.data;
    if (!d?.cloud) return;
    const failed = d.oauthError?.();
    if (failed) {
      this.mode = 'in';
      this.msg = d.err(failed);
    }
    void d.providers?.().then(p => {
      this.providers = p;
    });
  }
  async #outside(provider: string): Promise<void> {
    const d = this.data;
    if (!d?.signInWith) return;
    this.busy = true;
    try {
      await d.signInWith(provider);
    } catch (e) {
      this.msg = d.err(e);
      this.busy = false;
    }
  }
  /** "Continue with Google" with Google's "G" (their sign-in branding: the mark on a plain button, its own colours),
      shown only when the server has Google switched on; signing in with Google also creates the account. */
  #google(status = false): TemplateResult | typeof nothing {
    if (!this.providers.includes('google')) return nothing;
    // outside the sign-in form (start screen, New profile) a failure that comes before leaving the page is shown here
    const failed = status && this.msg ? html`<div class="tiny" role="status">${this.msg}</div>` : nothing;
    return html`${failed}<button class="btn noema-google" ?disabled=${this.busy} @click=${() => void this.#outside('google')}>
        ${GOOGLE_G}<span>${this.t('loader.cloud.google')}</span>
      </button>`;
  }
  protected override createRenderRoot(): HTMLElement {
    return this;
  }
  #picked(a: PickerAccount): void {
    this.emit('noema-account', a);
  }
  #field(name: string): HTMLInputElement | null {
    return this.querySelector<HTMLInputElement>(`[name="${name}"]`);
  }
  protected override updated(): void {
    const first = this.querySelector<HTMLInputElement>('input.noema-input');
    if (first && this.mode !== 'list' && !this.contains(document.activeElement)) first.focus();
  }
  #choose(a: PickerAccount): void {
    if (!a.pin) {
      this.#picked(a);
      return;
    }
    this.#locked = a;
    this.mode = 'pin';
  }
  async #unlock(): Promise<void> {
    const a = this.#locked,
      d = this.data;
    if (!a || !d) return;
    if (await d.checkPin(a, this.#field('pin')?.value ?? '')) this.#picked(a);
    else {
      d.toast(this.t('loader.pin.wrong'));
      this.mode = 'list';
    }
  }
  async #create(): Promise<void> {
    const d = this.data,
      name = this.#field('name');
    if (!d || !name) return;
    const n = name.value.trim();
    if (!n) {
      name.focus();
      return;
    }
    this.#picked(await d.create({ name: n, emoji: this.#face, pin: this.#field('pin')?.value ?? '' }));
  }
  async #cloud(): Promise<void> {
    const d = this.data;
    if (!d) return;
    this.busy = true;
    this.msg = '…';
    const email = this.#field('email')?.value.trim() ?? '',
      pw = this.#field('password')?.value ?? '';
    try {
      if (this.mode === 'in') {
        const a = await d.signIn(email, pw);
        if (a) this.#picked(a);
      } else {
        const a = await d.signUp(email, pw, this.#field('display')?.value.trim() ?? '');
        if (a) this.#picked(a);
        else {
          this.msg = this.t('loader.cloud.confirmEmail');
          this.mode = 'in';
        }
      }
    } catch (e) {
      this.msg = d.err(e);
    } finally {
      this.busy = false;
    }
  }
  async #recover(): Promise<void> {
    const d = this.data;
    if (!d) return;
    try {
      await d.recover(this.#field('email')?.value.trim() ?? '');
      this.msg = this.t('loader.cloud.resetSent');
    } catch (e) {
      this.msg = d.err(e);
    }
  }
  /** `name`: what the dialog is called for screen readers, when the title says something else (the app's name) */
  #head(title: string, sub?: string, name?: string): TemplateResult {
    return html`<div class="noema-ovhead" data-dialog-name=${name ?? nothing}>
      <div>
        <h1>${title}</h1>
        ${sub ? html`<p class="muted">${sub}</p>` : nothing}
      </div>
    </div>`;
  }
  #enter(run: () => void) {
    return (e: KeyboardEvent): void => {
      if (e.key === 'Enter') run();
      if (e.key === 'Escape') this.mode = 'list';
    };
  }

  override render(): TemplateResult {
    const d = this.data;
    if (!d) return html``;
    const back = html`<button class="btn" @click=${() => (this.mode = 'list')}>${this.t('loader.back')}</button>`;
    switch (this.mode) {
      case 'pin': {
        const a = this.#locked;
        return html`${this.#list(d)}
          <div class="noema-form pop">
            <b>${a?.emoji ?? ''} ${this.t('loader.pin.enter', { name: a?.name ?? '' })}</b>
            <input
              name="pin"
              type="password"
              inputmode="numeric"
              maxlength="8"
              class="noema-input"
              placeholder=${this.t('loader.pin.placeholder')}
              aria-label=${this.t('loader.pin.placeholder')}
              @keydown=${this.#enter(() => void this.#unlock())}
            />
            <div class="row">
              <button class="btn" @click=${() => (this.mode = 'list')}>${this.t('loader.cancel')}</button
              ><button class="btn primary" @click=${() => void this.#unlock()}>${this.t('loader.pin.unlock')}</button>
            </div>
          </div>`;
      }
      case 'new':
        return html`${this.#head(this.t('loader.profile.title'), this.t('loader.profile.sub'))}
          <div class="noema-form">
            <input
              name="name"
              class="noema-input"
              maxlength="30"
              placeholder=${this.t('loader.profile.namePlaceholder')}
              aria-label=${this.t('loader.profile.namePlaceholder')}
              @keydown=${this.#enter(() => void this.#create())}
            />
            <div class="noema-emos">
              ${PROFILE_FACES.map(
                f =>
                  html`<button
                    class=${'noema-emo' + (f === this.#face ? ' on' : '')}
                    aria-pressed=${String(f === this.#face)}
                    @click=${() => {
                      this.#face = f;
                      this.requestUpdate();
                    }}
                  >
                    ${f}
                  </button>`,
              )}
            </div>
            <input
              name="pin"
              class="noema-input"
              type="password"
              inputmode="numeric"
              maxlength="8"
              placeholder=${this.t('loader.profile.pinPlaceholder')}
              aria-label=${this.t('loader.profile.pinPlaceholder')}
            />
            <div class="row">
              ${back}<button class="btn primary" @click=${() => void this.#create()}>${this.t('loader.profile.create')}</button>
            </div>
            ${d.cloud ? html`<div class="row">${this.#google(true)}</div>` : nothing}
          </div>`;
      case 'in':
      case 'up': {
        const up = this.mode === 'up';
        return html`${this.#head(up ? this.t('loader.cloud.createTitle') : this.t('loader.cloud.signIn'), this.t('loader.cloud.private'))}
          <div class="noema-form">
            ${
              up
                ? html`<input
                    name="display"
                    class="noema-input"
                    placeholder=${this.t('loader.cloud.displayName')}
                    aria-label=${this.t('loader.cloud.displayName')}
                  />`
                : nothing
            }
            <input
              name="email"
              class="noema-input"
              type="email"
              autocomplete="email"
              placeholder=${this.t('loader.cloud.email')}
              aria-label=${this.t('loader.cloud.email')}
            />
            <input
              name="password"
              class="noema-input"
              type="password"
              autocomplete="current-password"
              placeholder=${this.t('loader.cloud.password')}
              aria-label=${this.t('loader.cloud.password')}
              @keydown=${this.#enter(() => void this.#cloud())}
            />
            ${this.#google()}
            <div class="tiny" role="status">${this.msg}</div>
            <div class="row">
              ${back}<button class="btn primary" ?disabled=${this.busy} @click=${() => void this.#cloud()}>
                ${up ? this.t('loader.cloud.createBtn') : this.t('loader.cloud.signIn')}
              </button>
            </div>
            <div class="row">
              <button
                class="tiny linkish"
                @click=${() => {
                  this.mode = up ? 'in' : 'up';
                  this.msg = '';
                }}
              >
                ${up ? this.t('loader.cloud.haveAccount') : this.t('loader.cloud.noAccount')}
              </button>
              ${up ? nothing : html`<button class="tiny linkish" @click=${() => void this.#recover()}>${this.t('loader.cloud.forgot')}</button>`}
            </div>
          </div>`;
      }
      default:
        return this.#list(d);
    }
  }
  #list(d: PickerData): TemplateResult {
    return html`${this.#head(d.appName, this.t('pick.who'), this.t('pick.who'))}
      <div class="noema-accgrid">
        ${d.accounts().map(
          (a, i) =>
            html`<button
              class="noema-acc"
              style=${`animation-delay:${String(i * 50)}ms`}
              @click=${() => {
                this.#choose(a);
              }}
            >
              <span class="noema-accemo" data-emoji="1">${a.emoji || '🙂'}</span><b>${a.name}</b
              ><small>${a.kind === 'cloud' ? a.email : (a.pin ? '🔒 ' : '') + this.t('pick.local')}</small>
            </button>`,
        )}
        <button
          class="noema-acc add"
          @click=${() => {
            this.#face = PROFILE_FACES[Math.floor(Math.random() * PROFILE_FACES.length)] ?? PROFILE_FACES[0];
            this.mode = 'new';
            this.msg = '';
          }}
        >
          <span class="noema-accemo" data-emoji="1">➕</span><b>${this.t('pick.newProfile')}</b><small>${this.t('pick.onDevice')}</small>
        </button>
      </div>
      ${
        d.cloud
          ? html`<div class="noema-cloudrow">
              <button class="btn ai" @click=${() => (this.mode = 'in')}>${this.t('pick.cloudSignIn')}</button
              >${this.#google(this.mode === 'list')}<span class="tiny">${this.t('pick.cloudHint')}</span>
            </div>`
          : nothing
      }`;
  }
}
