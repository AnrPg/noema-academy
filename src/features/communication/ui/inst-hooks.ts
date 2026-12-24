/**
 * #/inst/notify/hooks — the tenant's webhooks, for its managers (docs/adr/034): each endpoint with its events, status
 * and latest deliveries; a new one (its signing secret shown once), a new secret (a new subscription like it, then this
 * one stopped), sending the failed ones again, stopping one. The server checks every call (webhook.manage).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { HooksListOutput, HooksSubscribeInput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstLoad, InstScreen } from '../../../ui/screens/inst/kit.ts';
import { deliveryTrouble, filterEvents, plausibleUrl, renewInput, type InstHook } from './inst-model.ts';
import { NOTIFY_CSS } from './inst-styles.ts';

interface Form {
  readonly url: string;
  readonly description: string;
  readonly events: ReadonlySet<string>;
  readonly filter: string;
  readonly tried: boolean;
}
const EMPTY: Form = { url: '', description: '', events: new Set(), filter: '', tried: false };

export class NotifyHooks extends InstScreen {
  static override properties = { ...InstScreen.properties };
  #form: Form | null = null;
  #secret: { readonly url: string; readonly secret: string } | null = null;
  #confirm: { readonly id: string; readonly action: 'stop' | 'renew' } | null = null;
  #busy = false;
  #keys = new Map<string, string>();
  #data = new InstLoad(this, ctx => ctx.ops.hooksList({ tenantId: ctx.tenant.id, deliveries: 5 }));

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-notify', NOTIFY_CSS);
  }

  #key(action: string): string {
    let k = this.#keys.get(action);
    if (!k) this.#keys.set(action, (k = crypto.randomUUID()));
    return k;
  }

  async #run(action: string, f: (key: string) => Promise<void>): Promise<void> {
    const c = this.ctx;
    if (!c || this.#busy) return;
    this.#busy = true;
    this.requestUpdate();
    try {
      await f(this.#key(action));
      this.#keys.delete(action);
      this.#confirm = null;
      await this.#data.reload();
    } catch (e) {
      c.toast(errorText(this.i18n, e));
    } finally {
      this.#busy = false;
      this.requestUpdate();
    }
  }

  #setForm(f: Partial<Form>): void {
    if (!this.#form) return;
    const next = { ...this.#form, ...f };
    if (f.url !== undefined || f.description !== undefined || f.events !== undefined) this.#keys.delete('create'); // another hook
    this.#form = next;
    this.requestUpdate();
  }

  #create(e: Event): void {
    e.preventDefault();
    const c = this.ctx,
      f = this.#form;
    if (!c || !f) return;
    if (!plausibleUrl(f.url) || !f.events.size) {
      this.#setForm({ tried: true });
      return;
    }
    void this.#run('create', async key => {
      const input: HooksSubscribeInput = {
        tenantId: c.tenant.id,
        url: f.url.trim(),
        events: [...f.events] as HooksSubscribeInput['events'],
        ...(f.description.trim() ? { description: f.description.trim() } : {}),
      };
      const out = await c.ops.hooksSubscribe(input, { idempotencyKey: key });
      this.#form = null;
      this.#secret = { url: out.subscription.url, secret: out.secret };
    });
  }

  #renew(h: InstHook['subscription']): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run('renew:' + h.id, async key => {
      const out = await c.ops.hooksSubscribe(renewInput(h), { idempotencyKey: key });
      this.#secret = { url: out.subscription.url, secret: out.secret };
      await c.ops.hooksUnsubscribe({ tenantId: c.tenant.id, subscriptionId: h.id }, { idempotencyKey: key + ':stop' });
    });
  }

  #stop(h: InstHook['subscription']): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run('stop:' + h.id, async key => {
      await c.ops.hooksUnsubscribe({ tenantId: c.tenant.id, subscriptionId: h.id }, { idempotencyKey: key });
      c.toast(this.t('inst.notify.hooks.stopped'));
    });
  }

  #replay(h: InstHook['subscription']): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run('replay:' + h.id, async key => {
      const out = await c.ops.hooksReplay(
        { tenantId: c.tenant.id, subscriptionId: h.id, since: h.createdAt, failedOnly: true },
        { idempotencyKey: key },
      );
      c.toast(this.t('inst.notify.hooks.replayed', { n: out.replayed }));
    });
  }

  #copy(text: string): void {
    const c = this.ctx;
    const clip = (navigator as unknown as { clipboard?: Clipboard }).clipboard;
    void clip?.writeText(text).then(
      () => {
        c?.toast(this.t('inst.notify.hooks.copied'));
      },
      () => undefined,
    );
  }

  #secretCard(): TemplateResult {
    const s = this.#secret;
    if (!s) return html``;
    return html`<section class="ia-card nt-secret-card" role="status" aria-labelledby="nt-secret-h">
      <h2 id="nt-secret-h">${this.t('inst.notify.hooks.secret.title')}</h2>
      <p class="ia-muted">${this.t('inst.notify.hooks.secret.once', { url: s.url })}</p>
      <code class="nt-secret">${s.secret}</code>
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn nt-copy"
          @click=${() => {
            this.#copy(s.secret);
          }}
        >
          ${icon('copy')}<span>${this.t('inst.notify.hooks.copy')}</span>
        </button>
        <button
          type="button"
          class="ia-btn nt-secret-done"
          @click=${() => {
            this.#secret = null;
            this.requestUpdate();
          }}
        >
          ${icon('check')}<span>${this.t('inst.notify.hooks.done')}</span>
        </button>
      </div>
    </section>`;
  }

  #formPart(events: readonly string[]): TemplateResult {
    const f = this.#form;
    if (!f) return html``;
    const shown = filterEvents(events, f.filter);
    const badUrl = f.tried && !plausibleUrl(f.url);
    const noEvents = f.tried && !f.events.size;
    return html`<form
      class="ia-card nt-new"
      aria-labelledby="nt-new-h"
      novalidate
      @submit=${(e: Event) => {
        this.#create(e);
      }}
    >
      <div class="nt-stack">
        <h2 id="nt-new-h">${this.t('inst.notify.hooks.add')}</h2>
        <label class="nt-field"
          ><span>${this.t('inst.notify.hooks.url')}</span
          ><input
            type="url"
            class="nt-url"
            inputmode="url"
            autocomplete="off"
            placeholder="https://"
            required
            aria-invalid=${badUrl ? 'true' : 'false'}
            aria-describedby=${badUrl ? 'nt-url-bad' : nothing}
            .value=${f.url}
            @input=${(e: Event) => {
              this.#setForm({ url: (e.target as HTMLInputElement).value });
            }}
          />${badUrl ? html`<span id="nt-url-bad" class="nt-bad">${this.t('inst.notify.hooks.urlBad')}</span>` : nothing}</label
        >
        <label class="nt-field"
          ><span>${this.t('inst.notify.hooks.description')}</span
          ><input
            type="text"
            class="nt-desc"
            maxlength="200"
            .value=${f.description}
            @input=${(e: Event) => {
              this.#setForm({ description: (e.target as HTMLInputElement).value });
            }}
        /></label>
        <fieldset class="nt-stack nt-plain">
          <legend class="ia-row">
            <b>${this.t('inst.notify.hooks.events')}</b>
            <span class="ia-muted nt-chosen" aria-live="polite">${this.t('inst.notify.hooks.chosen', { n: f.events.size })}</span>
          </legend>
          <label class="nt-field"
            ><span>${this.t('inst.notify.hooks.filter')}</span
            ><input
              type="search"
              class="nt-filter-events"
              .value=${f.filter}
              @input=${(e: Event) => {
                this.#setForm({ filter: (e.target as HTMLInputElement).value });
              }}
          /></label>
          <div class="ia-actions">
            <button
              type="button"
              class="ia-btn ia-small nt-pick-shown"
              @click=${() => {
                this.#setForm({ events: new Set([...f.events, ...shown]) });
              }}
            >
              ${icon('plus')}<span>${this.t('inst.notify.hooks.pickShown')}</span>
            </button>
            <button
              type="button"
              class="ia-btn ia-small nt-pick-none"
              @click=${() => {
                this.#setForm({ events: new Set() });
              }}
            >
              ${icon('minus')}<span>${this.t('inst.notify.hooks.pickNone')}</span>
            </button>
          </div>
          <div class="nt-events" role="group" aria-label=${this.t('inst.notify.hooks.events')} tabindex="-1">
            ${shown.map(
              ev =>
                html`<label class="nt-check"
                  ><input
                    type="checkbox"
                    value=${ev}
                    .checked=${f.events.has(ev)}
                    @change=${(e: Event) => {
                      const on = (e.target as HTMLInputElement).checked;
                      const next = new Set(f.events);
                      if (on) next.add(ev);
                      else next.delete(ev);
                      this.#setForm({ events: next });
                    }}
                  /><code>${ev}</code></label
                >`,
            )}
          </div>
          ${noEvents ? html`<span class="nt-bad" role="alert">${this.t('inst.notify.hooks.noEvents')}</span>` : nothing}
        </fieldset>
        <div class="ia-actions">
          <button type="submit" class="ia-btn nt-create" ?disabled=${this.#busy}>
            ${icon('check')}<span>${this.t('inst.notify.hooks.create')}</span>
          </button>
          <button
            type="button"
            class="ia-btn nt-cancel"
            @click=${() => {
              this.#form = null;
              this.requestUpdate();
            }}
          >
            ${icon('close')}<span>${this.t('inst.notify.hooks.cancel')}</span>
          </button>
        </div>
      </div>
    </form>`;
  }

  #delivery(d: InstHook['deliveries'][number]): TemplateResult {
    const bits = [
      this.t(`inst.notify.hooks.delivery.${d.status}`),
      ...(d.lastStatus ? [this.t('inst.notify.hooks.delivery.answer', { code: String(d.lastStatus) })] : []),
      ...(d.attempts > 1 ? [this.t('inst.notify.hooks.delivery.tries', { n: d.attempts })] : []),
      ...(d.replay ? [this.t('inst.notify.hooks.delivery.replay')] : []),
    ];
    return html`<li class=${deliveryTrouble(d) ? 'nt-bad' : ''}>
      <code>${d.eventType}</code>
      <span class="ia-muted"
        >${this.i18n.format.date(d.sentAt ?? d.createdAt, { dateStyle: 'short', timeStyle: 'short' })} ·
        ${this.i18n.format.list(bits, { type: 'unit' })}</span
      >
    </li>`;
  }

  #hook(x: InstHook): TemplateResult {
    const h = x.subscription;
    const active = h.status === 'active';
    const conf = this.#confirm?.id === h.id ? this.#confirm : null;
    const failed = x.deliveries.some(deliveryTrouble);
    return html`<li class="ia-item nt-hook" data-id=${h.id}>
      <span class="ia-row"
        ><b><code>${h.url}</code></b
        ><span class=${h.disabledReason === 'failing' ? 'ia-pill nt-warn' : 'ia-pill'}
          >${h.disabledReason === 'failing' ? icon('alert') : nothing}${this.t(
            active ? 'inst.notify.hooks.status.active' : 'inst.notify.hooks.status.disabled',
          )}</span
        >${
          !active && h.disabledReason
            ? html`<span class="ia-muted">${this.t(`inst.notify.hooks.reason.${h.disabledReason}`)}</span>${
                  h.disabledReason === 'failing'
                    ? html`<noema-tip topic=${this.t('inst.notify.hooks.reason.failing')}
                        >${this.t('inst.notify.hooks.failingTip')}</noema-tip
                      >`
                    : nothing
                }`
            : nothing
        }</span
      >
      ${h.description ? html`<span>${h.description}</span>` : nothing}
      <span class="ia-muted"
        >${this.t('inst.notify.hooks.created', { date: this.i18n.format.date(h.createdAt, { dateStyle: 'medium' }) })} ·
        ${this.t('inst.notify.hooks.eventsCount', { n: h.events.length })}</span
      >
      <details>
        <summary>${this.t('inst.notify.hooks.details')}</summary>
        <div class="nt-stack">
          <p>${h.events.map((e, i) => html`${i ? ', ' : ''}<code>${e}</code>`)}</p>
          <h3>${this.t('inst.notify.hooks.deliveries')}</h3>
          ${
            x.deliveries.length
              ? html`<ul class="ia-list">
                  ${x.deliveries.map(d => this.#delivery(d))}
                </ul>`
              : html`<p class="ia-muted">${this.t('inst.notify.hooks.noDeliveries')}</p>`
          }
        </div>
      </details>
      ${
        !active
          ? nothing
          : conf
            ? html`<div class="ia-actions nt-confirm" role="group" aria-label=${this.t(`inst.notify.hooks.confirm.${conf.action}`)}>
                <span>${this.t(`inst.notify.hooks.confirm.${conf.action}`)}</span>
                <button
                  type="button"
                  class="ia-btn nt-yes"
                  ?disabled=${this.#busy}
                  @click=${() => {
                    if (conf.action === 'stop') this.#stop(h);
                    else this.#renew(h);
                  }}
                >
                  ${icon('check')}<span>${this.t('inst.notify.hooks.yes')}</span>
                </button>
                <button
                  type="button"
                  class="ia-btn nt-no"
                  @click=${() => {
                    this.#confirm = null;
                    this.requestUpdate();
                  }}
                >
                  ${icon('close')}<span>${this.t('inst.notify.hooks.cancel')}</span>
                </button>
              </div>`
            : html`<div class="ia-actions">
                ${
                  failed
                    ? html`<button
                        type="button"
                        class="ia-btn ia-small nt-replay"
                        ?disabled=${this.#busy}
                        @click=${() => {
                          this.#replay(h);
                        }}
                      >
                        ${icon('regenerate')}<span>${this.t('inst.notify.hooks.replay')}</span>
                      </button>`
                    : nothing
                }
                <button
                  type="button"
                  class="ia-btn ia-small nt-renew"
                  title=${this.t('inst.notify.hooks.renewTip')}
                  @click=${() => {
                    this.#confirm = { id: h.id, action: 'renew' };
                    this.requestUpdate();
                  }}
                >
                  ${icon('lock')}<span>${this.t('inst.notify.hooks.renew')}</span>
                </button>
                <button
                  type="button"
                  class="ia-btn ia-small nt-stop"
                  @click=${() => {
                    this.#confirm = { id: h.id, action: 'stop' };
                    this.requestUpdate();
                  }}
                >
                  ${icon('stop')}<span>${this.t('inst.notify.hooks.stop')}</span>
                </button>
              </div>`
      }
    </li>`;
  }

  #body(out: HooksListOutput): TemplateResult {
    const failing = out.subscriptions.filter(x => x.subscription.disabledReason === 'failing').length;
    return html`${
      failing
        ? html`<p class="ia-row nt-failing" role="status">
            ${icon('alert')}<span>${this.t('inst.notify.hooks.failing', { n: failing })}</span>
          </p>`
        : nothing
    }${this.#secretCard()}${this.#formPart(out.events)}
    ${
      out.subscriptions.length
        ? html`<ul class="ia-list">
            ${out.subscriptions.map(x => this.#hook(x))}
          </ul>`
        : this.#form
          ? nothing
          : html`<div class="ia-state ia-empty"><p>${this.t('inst.notify.hooks.empty')}</p></div>`
    }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-notify ia-hooks">
      <div class="ia-head">
        <span class="ia-row">
          <h1>${this.t('inst.notify.hooks.title')}</h1>
          <noema-tip topic=${this.t('inst.notify.hooks.title')}>${this.t('inst.notify.hooks.tip')}</noema-tip>
        </span>
        ${
          this.#form || !this.#data.value
            ? nothing
            : html`<div class="ia-actions">
                <button
                  type="button"
                  class="ia-btn nt-add"
                  @click=${() => {
                    this.#form = EMPTY;
                    this.#secret = null;
                    this.requestUpdate();
                  }}
                >
                  ${icon('plus')}<span>${this.t('inst.notify.hooks.add')}</span>
                </button>
              </div>`
        }
      </div>
      ${this.#data.render(this.i18n, out => this.#body(out))}
    </section>`;
  }
}
