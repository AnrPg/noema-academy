/**
 * #/inst/notify — the person's notifications from the server (docs/adr/033): newest first, in pages, unread ones marked,
 * what became of their e-mail or push; mark one or all read (the nav's badge follows). Every role has one.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CommGetNotificationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstLoad, InstScreen } from '../../../ui/screens/inst/kit.ts';
import { INST_BADGES_EVENT } from '../../../ui/screens/inst/registry.ts';
import { deliveryKey, type InstNotification } from './inst-model.ts';
import { NOTIFY_CSS } from './inst-styles.ts';

const PAGE = 30;

export class NotifyInbox extends InstScreen {
  static override properties = { ...InstScreen.properties };
  #unreadOnly = false;
  /** pages read after the first (Show more) */
  #more: InstNotification[] = [];
  #next: string | undefined;
  #busy = false;
  #keys = new Map<string, string>();
  #data = new InstLoad(this, async ctx => {
    const out = await ctx.ops.commGetNotifications({ limit: PAGE, ...(this.#unreadOnly ? { unreadOnly: true } : {}) });
    this.#more = [];
    this.#next = out.next;
    return out;
  });

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-notify', NOTIFY_CSS);
  }

  #key(action: string): string {
    let k = this.#keys.get(action);
    if (!k) this.#keys.set(action, (k = crypto.randomUUID()));
    return k;
  }

  async #run(action: string, f: (key: string) => Promise<unknown>, done?: (out: unknown) => void): Promise<void> {
    const c = this.ctx;
    if (!c || this.#busy) return;
    this.#busy = true;
    this.requestUpdate();
    try {
      const out = await f(this.#key(action));
      this.#keys.delete(action);
      done?.(out);
      this.dispatchEvent(new CustomEvent(INST_BADGES_EVENT, { bubbles: true }));
      await this.#data.reload();
    } catch (e) {
      c.toast(errorText(this.i18n, e));
    } finally {
      this.#busy = false;
      this.requestUpdate();
    }
  }

  #markAll(): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run(
      'all',
      key => c.ops.commMarkRead({ all: true }, { idempotencyKey: key }),
      out => {
        c.toast(this.t('inst.notify.inbox.marked', { n: (out as { read: number }).read }));
      },
    );
  }

  #markOne(id: string): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run('one:' + id, key => c.ops.commMarkRead({ ids: [id] }, { idempotencyKey: key }));
  }

  async #showMore(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.#next || this.#busy) return;
    this.#busy = true;
    this.requestUpdate();
    try {
      const out = await c.ops.commGetNotifications({ limit: PAGE, cursor: this.#next, ...(this.#unreadOnly ? { unreadOnly: true } : {}) });
      this.#more = [...this.#more, ...out.notifications];
      this.#next = out.next;
    } catch (e) {
      c.toast(errorText(this.i18n, e));
    } finally {
      this.#busy = false;
      this.requestUpdate();
    }
  }

  #filter(): void {
    this.#unreadOnly = !this.#unreadOnly;
    void this.#data.reload();
  }

  /** another institution's notification: its name, a press switches to it (S3-31); one the person left: "another institution" */
  #other(tenantId: string): TemplateResult {
    const c = this.ctx;
    const t = c?.tenants.find(x => x.id === tenantId);
    return t && c
      ? html`<button
          type="button"
          class="ia-pill nt-tenant"
          aria-label=${this.t('inst.notify.inbox.switchTo', { name: t.name })}
          @click=${() => {
            c.switchTo(t.id);
          }}
        >
          ${t.name}
        </button>`
      : html`<span class="ia-pill">${this.t('inst.notify.inbox.otherTenant')}</span>`;
  }

  #item(n: InstNotification): TemplateResult {
    const c = this.ctx;
    const now = this.services.clock.now();
    const unread = !n.readAt;
    const lines = (n.deliveries ?? []).map(d => this.t(deliveryKey(d, now)));
    return html`<li class="ia-item nt-item ${unread ? 'nt-unread' : ''}" data-id=${n.id}>
      <span class="nt-dot" aria-hidden="true"></span>
      <div>
        <span class="nt-title"
          >${unread ? html`<span class="ia-vh">${this.t('inst.notify.inbox.new')}: </span>` : nothing}${this.t(
            `inst.notify.kind.${n.kind}.title`,
          )}</span
        >
        <span class="ia-row ia-muted"
          ><time datetime=${n.createdAt}>${this.i18n.format.date(n.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</time>${
            c && n.tenantId !== c.tenant.id ? this.#other(n.tenantId) : nothing
          }</span
        >
        ${lines.length ? html`<span class="ia-muted">${this.i18n.format.list(lines, { type: 'unit' })}</span>` : nothing}
        ${
          unread
            ? html`<span class="ia-actions"
                ><button
                  type="button"
                  class="ia-btn ia-small nt-read"
                  ?disabled=${this.#busy}
                  @click=${() => {
                    this.#markOne(n.id);
                  }}
                >
                  ${icon('check')}<span>${this.t('inst.notify.inbox.markRead')}</span>
                </button></span
              >`
            : nothing
        }
      </div>
    </li>`;
  }

  #list(out: CommGetNotificationsOutput): TemplateResult {
    const all = [...out.notifications, ...this.#more];
    return html`<p class="ia-muted nt-count" aria-live="polite">${this.t('inst.notify.inbox.unread', { n: out.unread })}</p>
      ${
        all.length
          ? html`<ul class="ia-list">
              ${all.map(n => this.#item(n))}
            </ul>`
          : html`<div class="ia-state ia-empty">
              <p>${this.t(this.#unreadOnly ? 'inst.notify.inbox.emptyUnread' : 'inst.notify.inbox.empty')}</p>
            </div>`
      }
      ${
        this.#next
          ? html`<div class="ia-actions">
              <button
                type="button"
                class="ia-btn nt-more"
                ?disabled=${this.#busy}
                @click=${() => {
                  void this.#showMore();
                }}
              >
                ${icon('down')}<span>${this.t('inst.notify.inbox.more')}</span>
              </button>
            </div>`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const out = this.#data.value;
    return html`<section class="ia-page ia-notify">
      <div class="ia-head">
        <h1>${this.t('inst.notify.inbox.title')}</h1>
        <div class="ia-actions">
          <button
            type="button"
            class="ia-btn nt-filter"
            aria-pressed=${this.#unreadOnly ? 'true' : 'false'}
            @click=${() => {
              this.#filter();
            }}
          >
            ${icon('filter')}<span>${this.t('inst.notify.inbox.unreadOnly')}</span>
          </button>
          ${
            out && out.unread > 0
              ? html`<button
                  type="button"
                  class="ia-btn nt-all"
                  ?disabled=${this.#busy}
                  @click=${() => {
                    this.#markAll();
                  }}
                >
                  ${icon('done')}<span>${this.t('inst.notify.inbox.markAll')}</span>
                </button>`
              : nothing
          }
          <a class="ia-btn nt-settings" href=${c.href('notify.settings')}
            >${icon('settings')}<span>${this.t('inst.notify.settings.nav')}</span></a
          >
        </div>
      </div>
      ${this.#data.render(this.i18n, o => this.#list(o))}
    </section>`;
  }
}
