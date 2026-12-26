/**
 * #/inst/notify — the person's notifications from the server (docs/adr/033): newest first, in pages, grouped by day
 * (Today, Yesterday, then the date), compact, a dot for an unread one, what became of their e-mail or push in an ⓘ; mark
 * one or all read (the nav's badge follows); Mark all read, Unread only and Settings are under the ⋮. Every role has one. Each says
 * what it is about (the server's `subject`, else its class's title) and opens what it is about (the server's `link`, else
 * the screen of its kind and ids: inst-model.ts noticeTarget), marking it read and switching tenant first when it
 * belongs to another one (R2-S3-06). Commands run through the kit's InstCommand, their errors under the list (R2-S3-05).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CommGetNotificationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, InstLoad, InstScreen, instMenu, instTip } from '../../../ui/screens/inst/kit.ts';
import { INST_BADGES_EVENT } from '../../../ui/screens/inst/registry.ts';
import { deliveryKey, noticeTarget, type InstNotice } from './inst-model.ts';
import { NOTIFY_CSS } from './inst-styles.ts';

const PAGE = 30;
const DAY = 86_400_000;

export class NotifyInbox extends InstScreen {
  static override properties = { ...InstScreen.properties };
  #unreadOnly = false;
  /** pages read after the first (Show more) */
  #more: InstNotice[] = [];
  #next: string | undefined;
  #cmd = new InstCommand(this);
  /** the titles of the tenant's classes, for a notice about a class the server gave no subject (read once) */
  #classes: ReadonlyMap<string, string> = new Map();
  #data = new InstLoad(this, async ctx => {
    if (!this.#classes.size)
      this.#classes = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
        r => new Map(r.spaces.map(x => [x.id, x.title])),
        () => new Map<string, string>(),
      );
    const out = await ctx.ops.commGetNotifications({ limit: PAGE, ...(this.#unreadOnly ? { unreadOnly: true } : {}) });
    this.#more = [];
    this.#next = out.next;
    return out;
  });

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-notify', NOTIFY_CSS);
  }

  get #busy(): boolean {
    return !!this.#cmd.busy;
  }

  async #run(action: string, input: unknown, f: (key: string) => Promise<unknown>, done?: (out: unknown) => void): Promise<void> {
    if (!this.ctx) return;
    const r = await this.#cmd.attempt(action, input, f);
    if (!r.ok) return;
    done?.(r.value);
    this.dispatchEvent(new CustomEvent(INST_BADGES_EVENT, { bubbles: true }));
    await this.#data.reload();
  }

  #markAll(): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run(
      'all',
      { all: true },
      key => c.ops.commMarkRead({ all: true }, { idempotencyKey: key }),
      out => {
        c.toast(this.t('inst.notify.inbox.marked', { n: (out as { read: number }).read }));
      },
    );
  }

  #markOne(id: string): void {
    const c = this.ctx;
    if (!c) return;
    void this.#run('one', { ids: [id] }, key => c.ops.commMarkRead({ ids: [id] }, { idempotencyKey: key }));
  }

  async #showMore(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.#next) return;
    const cursor = this.#next;
    const out = await this.#cmd.run('more', cursor, () =>
      c.ops.commGetNotifications({ limit: PAGE, cursor, ...(this.#unreadOnly ? { unreadOnly: true } : {}) }),
    );
    if (!out) return;
    this.#more = [...this.#more, ...out.notifications];
    this.#next = out.next;
    this.requestUpdate();
  }

  /** where a notice leads: the server's link, else the screen of its kind in its tenant (with the person's roles there) */
  #href(n: InstNotice): string | null {
    const c = this.ctx;
    if (!c) return null;
    if (n.link?.startsWith('#/inst')) return n.link;
    const roles = c.tenants.find(t => t.id === n.tenantId)?.roles ?? (n.tenantId === c.tenant.id ? c.tenant.roles : []);
    const to = noticeTarget(n, roles);
    return to ? c.href(to.screen, to.params) : null;
  }

  /** opens a notice: read (best effort), its tenant chosen first, then its screen */
  #open(e: Event, n: InstNotice, href: string): void {
    const c = this.ctx;
    if (!c) return;
    e.preventDefault();
    if (!n.readAt) void c.ops.commMarkRead({ ids: [n.id] }, { idempotencyKey: crypto.randomUUID() }).catch(() => undefined);
    if (n.tenantId !== c.tenant.id && c.tenants.some(t => t.id === n.tenantId)) c.switchTo(n.tenantId);
    c.go(href);
  }

  /** what a notice is about: the server's subject, else the title of its class */
  #about(n: InstNotice): string {
    if (n.subject) return n.subject;
    const cls = (n.params as Readonly<Record<string, unknown>>)['classId'];
    return typeof cls === 'string' ? (this.#classes.get(cls) ?? '') : '';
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

  /** the words of a day's group: Today, Yesterday, else its date */
  #day(iso: string, now: number): string {
    const key = (t: number | string): string => new Date(t).toDateString();
    if (key(iso) === key(now)) return this.t('inst.notify.inbox.today');
    if (key(iso) === key(now - DAY)) return this.t('inst.notify.inbox.yesterday');
    return this.i18n.format.date(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  #item(n: InstNotice, now: number): TemplateResult {
    const c = this.ctx;
    const unread = !n.readAt;
    const lines = (n.deliveries ?? []).map(d => this.t(deliveryKey(d, now)));
    const href = this.#href(n);
    const about = this.#about(n);
    const title = html`${unread ? html`<span class="ia-vh">${this.t('inst.notify.inbox.new')}: </span>` : nothing}${this.t(
      `inst.notify.kind.${n.kind}.title`,
      // what happened, when the kind tells it apart (tdev.observation's event): ids and names of events only
      n.params as Readonly<Record<string, string>>,
    )}`;
    const head = href
      ? html`<a
          class="nt-open"
          href=${href}
          @click=${(e: Event) => {
            this.#open(e, n, href);
          }}
          >${title}</a
        >`
      : unread
        ? html`<button
            type="button"
            class="nt-open nt-plain-btn"
            ?disabled=${this.#busy}
            @click=${() => {
              this.#markOne(n.id);
            }}
          >
            ${title}
          </button>`
        : title;
    return html`<li class="nt-item ${unread ? 'nt-unread' : ''}" data-id=${n.id}>
      <span class="nt-dot" aria-hidden="true"></span>
      <div>
        <span class="nt-title">${head}</span>
        <span class="ia-row ia-muted nt-meta"
          >${about ? html`<span class="nt-about">${about}</span>` : nothing}<time datetime=${n.createdAt}
            >${this.i18n.format.date(n.createdAt, { timeStyle: 'short' })}</time
          >${c && n.tenantId !== c.tenant.id ? this.#other(n.tenantId) : nothing}${
            lines.length ? instTip(k => this.t(k), this.i18n.format.list(lines, { type: 'unit' })) : nothing
          }</span
        >
      </div>
      ${
        unread
          ? html`<button
              type="button"
              class="ia-btn nt-read"
              aria-label=${this.t('inst.notify.inbox.markRead')}
              title=${this.t('inst.notify.inbox.markRead')}
              ?disabled=${this.#busy}
              @click=${() => {
                this.#markOne(n.id);
              }}
            >
              ${icon('check')}
            </button>`
          : nothing
      }
    </li>`;
  }

  #list(out: CommGetNotificationsOutput): TemplateResult {
    const all: InstNotice[] = [...out.notifications, ...this.#more];
    const now = this.services.clock.now();
    const days: { readonly label: string; readonly items: InstNotice[] }[] = [];
    for (const n of all) {
      const label = this.#day(n.createdAt, now);
      const last = days[days.length - 1];
      if (last?.label === label) last.items.push(n);
      else days.push({ label, items: [n] });
    }
    return html`${
      all.length
        ? days.map(
            d =>
              html`<section class="nt-day" aria-label=${d.label}>
                <h2 class="nt-dayname">${d.label}</h2>
                <ul class="nt-list">
                  ${d.items.map(n => this.#item(n, now))}
                </ul>
              </section>`,
          )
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
      <div class="ia-head nt-headrow">
        <div class="ia-row">
          <h1>${this.t('inst.notify.inbox.title')}</h1>
          ${out ? html`<span class="ia-muted nt-count" aria-live="polite">${this.t('inst.notify.inbox.unread', { n: out.unread })}</span>` : nothing}
        </div>
        ${instMenu(this.t('inst.notify.inbox.actions'), [
          {
            label: this.t('inst.notify.inbox.markAll'),
            icon: 'done',
            cls: 'nt-all',
            disabled: this.#busy || !out || out.unread === 0,
            run: () => {
              this.#markAll();
            },
          },
          {
            label: this.t(this.#unreadOnly ? 'inst.notify.inbox.showAll' : 'inst.notify.inbox.unreadOnly'),
            icon: 'filter',
            cls: 'nt-filter',
            run: () => {
              this.#filter();
            },
          },
          { label: this.t('inst.notify.settings.nav'), icon: 'settings', cls: 'nt-settings', href: c.href('notify.settings') },
        ])}
      </div>
      ${this.#cmd.failure()} ${this.#data.render(this.i18n, o => this.#list(o))}
    </section>`;
  }
}
