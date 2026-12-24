/**
 * #/inst/notify/settings — the person's notification choices (docs/adr/033): per kind, e-mail and push besides the app;
 * quiet hours in their time zone; the language of their e-mails; and push on this device (the browser's subscription).
 * The choices are the person's own, the same in every tenant.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CommGetPreferencesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { NOTIFY_CHANNELS, NOTIFY_KINDS } from '../../../contracts/notify.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, instLoading, InstCommand, InstLoad, InstScreen } from '../../../ui/screens/inst/kit.ts';
import { deviceTimeZone, MAIL_LOCALES, prefsDraft, prefsInput, timeZones, toggleChannel, usesPush, type PrefsDraft } from './inst-model.ts';
import { browserPush, pushOff, pushOn, pushRenew, pushState, type PushEnv, type PushState, type PushSub } from './inst-push.ts';
import { NOTIFY_CSS } from './inst-styles.ts';

export class NotifySettings extends InstScreen {
  static override properties = { ...InstScreen.properties };
  /** the browser's push (a test sets a stand-in before ctx) */
  pushEnv: PushEnv | null = browserPush();
  #draft: PrefsDraft | null = null;
  /** the screen's commands (kit.ts InstCommand: a key per action and input, one at a time, the error under the form) */
  #cmd = new InstCommand(this);
  #push: PushState | null = null;
  #prefs = new InstLoad(this, async ctx => {
    const p = await ctx.ops.commGetPreferences({});
    this.#draft = this.#withZone(prefsDraft(p), p);
    return p;
  });
  /** a renewed endpoint the server could not be told of (a small note; the state itself is known) */
  #renewFailed = false;
  #pushLoad = new InstLoad(this, async ctx => {
    const r = await pushState(this.pushEnv, ctx.ops, ctx.person, ctx.tenant.id);
    this.#push = r.state;
    if (r.moved && this.pushEnv) void this.#renew(r.moved);
    return this.#push;
  });

  /** tells the server of an endpoint the browser renewed: a command of its own, with its kept key (R2-S3-18) */
  async #renew(sub: PushSub): Promise<void> {
    const c = this.ctx,
      env = this.pushEnv;
    if (!c || !env) return;
    const ok = await this.#cmd.run('renew', sub.endpoint, async key => {
      await pushRenew(env, c.ops, sub, key, c.person);
      return true;
    });
    this.#renewFailed = !ok;
    if (!ok) this.#cmd.clear(); // only the note says it
    this.requestUpdate();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-notify', NOTIFY_CSS);
  }

  /** a person who never chose a time zone (the server's UTC) starts with the device's */
  #withZone(d: PrefsDraft, p: CommGetPreferencesOutput): PrefsDraft {
    return p.timeZone === 'UTC' && !p.quiet ? { ...d, timeZone: deviceTimeZone() } : d;
  }

  /** a change of the form, made on the draft as it is now (not as it was drawn) */
  #set(f: (d: PrefsDraft) => PrefsDraft): void {
    if (!this.#draft) return;
    this.#draft = f(this.#draft); // another choice is another input, so another key
    this.#cmd.clear();
    this.requestUpdate();
  }

  get #busy(): boolean {
    return !!this.#cmd.busy;
  }

  async #save(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      d = this.#draft;
    if (!c || !d) return;
    const input = prefsInput(d);
    const out = await this.#cmd.run('save', input, key => c.ops.commSetPreferences(input, { idempotencyKey: key }));
    if (!out) return;
    this.#draft = prefsDraft(out);
    c.toast(this.t('inst.notify.settings.saved'));
  }

  async #togglePush(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const on = this.#push === 'on';
    const next = await this.#cmd.run('push', on ? 'off' : 'on', key =>
      on ? pushOff(this.pushEnv, c.ops, key) : pushOn(this.pushEnv, c.ops, key, c.person),
    );
    if (next) this.#push = next;
    this.#renewFailed = false;
  }

  #kinds(d: PrefsDraft): TemplateResult {
    return html`<ul class="nt-kinds">
      ${NOTIFY_KINDS.map(
        k =>
          html`<li data-kind=${k}>
            <span>${this.t(`inst.notify.kind.${k}.name`)}</span>
            <span class="nt-checks">
              ${NOTIFY_CHANNELS.map(
                ch =>
                  html`<label class="nt-check"
                    ><input
                      type="checkbox"
                      data-channel=${ch}
                      .checked=${d.channels[k].includes(ch)}
                      aria-label=${this.t('inst.notify.settings.channelFor', {
                        channel: this.t(`inst.notify.channel.${ch}`),
                        kind: this.t(`inst.notify.kind.${k}.name`),
                      })}
                      @change=${(e: Event) => {
                        const on = (e.target as HTMLInputElement).checked;
                        this.#set(x => toggleChannel(x, k, ch, on));
                      }}
                    /><span aria-hidden="true">${this.t(`inst.notify.channel.${ch}`)}</span></label
                  >`,
              )}
            </span>
          </li>`,
      )}
    </ul>`;
  }

  #quiet(d: PrefsDraft): TemplateResult {
    return html`<h2 class="ia-row">
        ${this.t('inst.notify.settings.quiet')}
        <noema-tip topic=${this.t('inst.notify.settings.quiet')}>${this.t('inst.notify.settings.quietTip')}</noema-tip>
      </h2>
      <label class="nt-check"
        ><input
          type="checkbox"
          class="nt-quiet"
          .checked=${d.quietOn}
          @change=${(e: Event) => {
            this.#set(x => ({ ...x, quietOn: (e.target as HTMLInputElement).checked }));
          }}
        /><span>${this.t('inst.notify.settings.quietOn')}</span></label
      >
      <div class="nt-fields">
        <label class="nt-field"
          ><span>${this.t('inst.notify.settings.from')}</span
          ><input
            type="time"
            class="nt-from"
            required
            .value=${d.from}
            ?disabled=${!d.quietOn}
            @change=${(e: Event) => {
              const v = (e.target as HTMLInputElement).value;
              if (v) this.#set(x => ({ ...x, from: v.slice(0, 5) }));
            }}
        /></label>
        <label class="nt-field"
          ><span>${this.t('inst.notify.settings.to')}</span
          ><input
            type="time"
            class="nt-to"
            required
            .value=${d.to}
            ?disabled=${!d.quietOn}
            @change=${(e: Event) => {
              const v = (e.target as HTMLInputElement).value;
              if (v) this.#set(x => ({ ...x, to: v.slice(0, 5) }));
            }}
        /></label>
        <label class="nt-field"
          ><span>${this.t('inst.notify.settings.timeZone')}</span
          ><select
            class="nt-zone"
            @change=${(e: Event) => {
              this.#set(x => ({ ...x, timeZone: (e.target as HTMLSelectElement).value }));
            }}
          >
            ${timeZones(d.timeZone).map(z => html`<option value=${z} ?selected=${z === d.timeZone}>${z.replace(/_/g, ' ')}</option>`)}
          </select></label
        >
      </div>`;
  }

  #language(d: PrefsDraft): TemplateResult {
    const own = (l: string): string => new Intl.DisplayNames([l], { type: 'language' }).of(l) ?? l;
    const list: readonly string[] = (MAIL_LOCALES as readonly string[]).includes(d.locale) ? MAIL_LOCALES : [d.locale, ...MAIL_LOCALES];
    return html`<label class="nt-field"
      ><span>${this.t('inst.notify.settings.locale')}</span
      ><select
        class="nt-locale"
        @change=${(e: Event) => {
          this.#set(x => ({ ...x, locale: (e.target as HTMLSelectElement).value }));
        }}
      >
        ${list.map(l => html`<option value=${l} lang=${l} ?selected=${l === d.locale}>${own(l)}</option>`)}
      </select></label
    >`;
  }

  #pushPart(): TemplateResult {
    const s = this.#push;
    const d = this.#draft;
    const can = s === 'on' || s === 'off';
    return html`<section class="ia-card nt-push" aria-labelledby="nt-push-h">
      <h2 id="nt-push-h" class="ia-row">
        ${this.t('inst.notify.push.title')}
        <noema-tip topic=${this.t('inst.notify.push.title')}>${this.t('inst.notify.push.tip')}</noema-tip>
      </h2>
      ${
        s === null
          ? this.#pushLoad.render(this.i18n, () => html``)
          : html`<p class="ia-muted nt-push-state" aria-live="polite">${this.t(`inst.notify.push.state.${s}`)}</p>
              ${s === 'on' && d && !usesPush(d) ? html`<p class="ia-muted">${this.t('inst.notify.push.unused')}</p>` : nothing}
              ${this.#renewFailed ? html`<p class="ia-muted nt-renew">${this.t('inst.notify.push.renewFailed')}</p>` : nothing}
              ${this.#cmd.failure('push')}
              ${
                can
                  ? html`<div class="ia-actions">
                      <button
                        type="button"
                        class="ia-btn nt-push-toggle"
                        ?disabled=${this.#busy}
                        @click=${() => {
                          void this.#togglePush();
                        }}
                      >
                        ${icon(s === 'on' ? 'close' : 'bell')}<span
                          >${this.t(s === 'on' ? 'inst.notify.push.off' : 'inst.notify.push.on')}</span
                        >
                      </button>
                    </div>`
                  : nothing
              }`
      }
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const d = this.#draft;
    return html`<section class="ia-page ia-notify">
      <div class="ia-head">
        <h1>${this.t('inst.notify.settings.title')}</h1>
      </div>
      <p class="ia-muted">${this.t('inst.notify.settings.lead')}</p>
      ${this.#prefs.render(this.i18n, () =>
        d
          ? html`<form
              class="nt-form"
              @submit=${(e: Event) => {
                void this.#save(e);
              }}
            >
              <div class="nt-stack">
                <h2 class="ia-row">
                  ${this.t('inst.notify.settings.kinds')}
                  <noema-tip topic=${this.t('inst.notify.settings.kinds')}>${this.t('inst.notify.settings.kindsTip')}</noema-tip>
                </h2>
                ${this.#kinds(d)} ${this.#quiet(d)} ${this.#language(d)} ${this.#cmd.failure('save')}
                <div class="ia-actions">
                  <button type="submit" class="ia-btn nt-save" ?disabled=${this.#busy}>
                    ${icon('check')}<span>${this.t('inst.notify.settings.save')}</span>
                  </button>
                </div>
              </div>
            </form>`
          : instLoading((k, p) => this.t(k, p)),
      )}
      ${this.#pushPart()}
    </section>`;
  }
}
