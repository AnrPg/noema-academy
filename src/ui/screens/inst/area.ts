/**
 * <noema-inst-area> — the frame of the institutions area (docs/adr/054): #/inst/… in the shell's <main>. It reads the
 * person's tenants (iam.list_my_memberships), picks one (the last this account chose on this device, else the server's
 * active one, else the first), shows the tenant switcher and the nav entries the person's roles see (the registry), and
 * mounts the screen of the address with its InstContext. Switching tenant remembers it, tells the server
 * (iam.switch_membership) and hands every screen a new context, so their data loads again.
 *
 * States of its own: signed out, no server set, loading, error (Try again), no membership, an address that is no screen
 * or not for the person's roles.
 */
import { css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import { ROLES, type Role } from '../../../contracts/tenancy.ts';
import { icon } from '../../kit/icons.ts';
import { adoptInstCss, errorText, instEmpty, instError, instLoading, INST_CSS, InstScreen } from './kit.ts';
import { INST_BADGES_EVENT, sees, type InstContext, type InstRegistry, type InstScreenDef, type InstTenant } from './registry.ts';

export interface InstAreaDeps {
  /** the typed client of noema-api; null: this site has no server set (config apiUrl) */
  readonly ops: NoemaOpsClient | null;
  /** the signed-in person (the session's user id); null: signed out */
  readonly person: string | null;
  readonly registry: InstRegistry;
  /** the tenant this account chose last on this device, and keeping a new choice */
  recall(): string | null;
  remember(tenantId: string): void;
  go(hash: string): void;
  toast(text: string): void;
  /** opens the sign-in (the account picker) */
  signIn?(): void;
}

type Load =
  | { readonly kind: 'idle' | 'loading' }
  | { readonly kind: 'error'; readonly error: unknown }
  | { readonly kind: 'ready'; readonly tenants: readonly InstTenant[] };

const isRole = (r: unknown): r is Role => (ROLES as readonly unknown[]).includes(r);

const AREA_CSS = css`
  .ia-area {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  .ia-area .ia-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
    min-width: 0;
    padding-block-end: 10px;
    border-block-end: 1px solid var(--line, #ebe7dd);
  }
  .ia-area .ia-tenant {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
  }
  .ia-area .ia-tenant select {
    min-height: 44px;
    max-width: 100%;
    padding: 4px 8px;
    border: 1px solid var(--line, #ebe7dd);
    border-radius: 10px;
    background: var(--paper, #ffffff);
    color: var(--ink, #1f2330);
    font: inherit;
  }
  .ia-area nav ul {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-area nav a {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 4px 12px;
    border-radius: 999px;
    color: var(--ink2, #5b6172);
    text-decoration: none;
  }
  .ia-area nav a[aria-current='page'] {
    background: var(--acc-soft, #efebff);
    color: var(--acc-text, #4b2fc4);
  }
  .ia-area nav a:focus-visible {
    outline: 2px solid var(--acc-text, #4b2fc4);
    outline-offset: 2px;
  }
  .ia-area nav .ia-badge {
    min-width: 1.5em;
    padding: 0 7px;
    text-align: center;
    font-size: 0.75rem;
  }
  .ia-area .ia-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-area nav svg.i {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: var(--cap, round);
    stroke-linejoin: round;
  }
`;

export class NoemaInstArea extends InstScreen {
  static override properties = { ...InstScreen.properties, deps: { attribute: false }, hash: { type: String } };
  declare deps: InstAreaDeps | null;
  declare hash: string;
  #load: Load = { kind: 'idle' };
  #loadedFor: InstAreaDeps | null = null;
  #tenant: string | null = null;
  #screen: { readonly def: InstScreenDef; readonly el: HTMLElement & { ctx?: InstContext | null; entries?: unknown } } | null = null;
  #ctxKey = '';
  /** the nav badges' numbers (screen id → n), read for #badgeKey; #badgeAsk: what the next update reads them for */
  #badges = new Map<string, number>();
  #badgeKey = '';
  #badgeRun = 0;
  #badgeAsk: { readonly ctx: InstContext; readonly entries: readonly InstScreenDef[] } | null = null;
  #onBadges = (): void => {
    this.#badgeKey = '';
    this.requestUpdate();
  };

  constructor() {
    super();
    this.deps = null;
    this.hash = '#/inst';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-area', INST_CSS, AREA_CSS);
    this.addEventListener(INST_BADGES_EVENT, this.#onBadges);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener(INST_BADGES_EVENT, this.#onBadges);
  }

  protected override updated(): void {
    const ask = this.#badgeAsk;
    if (!ask) return;
    this.#badgeAsk = null;
    const run = ++this.#badgeRun;
    void Promise.all(
      ask.entries.map(async e => {
        const b = e.nav?.badge;
        if (!b) return null;
        try {
          return [e.id, await b.count(ask.ctx)] as const;
        } catch {
          return null; // a badge is a hint: its screen shows the error
        }
      }),
    ).then(all => {
      if (run !== this.#badgeRun) return;
      this.#badges = new Map(all.filter(x => x !== null));
      this.requestUpdate();
    });
  }

  /** the tenant now shown (tests and the shell read it) */
  get tenant(): InstTenant | null {
    return this.#load.kind === 'ready' ? (this.#load.tenants.find(t => t.id === this.#tenant) ?? null) : null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const d = this.deps;
    if (changed.has('deps') && d && d !== this.#loadedFor) {
      this.#loadedFor = d;
      void this.reload();
    }
  }

  async reload(): Promise<void> {
    const d = this.deps;
    if (!d?.ops || !d.person) return;
    this.#load = { kind: 'loading' };
    this.requestUpdate();
    try {
      const out = await d.ops.iamListMyMemberships({});
      const tenants: InstTenant[] = out.memberships
        .filter(m => m.status === 'active')
        .map(m => ({ id: m.tenantId, name: m.tenantName ?? m.tenantId, kind: m.tenantKind ?? null, roles: m.roles.filter(isRole) }));
      const want = d.recall();
      this.#tenant = tenants.find(t => t.id === want)?.id ?? tenants.find(t => t.id === out.active)?.id ?? tenants[0]?.id ?? null;
      this.#load = { kind: 'ready', tenants };
    } catch (error) {
      this.#load = { kind: 'error', error };
    }
    this.requestUpdate();
  }

  /** chooses another tenant: remembered on this device and told to the server; every screen gets a new context */
  switchTo(tenantId: string): void {
    const d = this.deps;
    if (!d || this.#load.kind !== 'ready' || !this.#load.tenants.some(t => t.id === tenantId) || tenantId === this.#tenant) return;
    this.#tenant = tenantId;
    d.remember(tenantId);
    d.ops?.iamSwitchMembership({ tenantId }).catch((e: unknown) => {
      d.toast(errorText(this.i18n, e));
    });
    this.requestUpdate();
  }

  #mount(def: InstScreenDef, ctx: InstContext, entries: readonly InstScreenDef[]): HTMLElement {
    if (this.#screen?.def.id !== def.id) {
      this.#screen = { def, el: this.ownerDocument.createElement(def.tag) };
      this.#ctxKey = '';
    }
    const el = this.#screen.el;
    const key = JSON.stringify([ctx.tenant.id, ctx.params, ctx.query]);
    if (key !== this.#ctxKey) {
      this.#ctxKey = key;
      el.ctx = ctx;
    }
    if (def.area === 'home') el.entries = entries;
    return el;
  }

  override render(): TemplateResult {
    const d = this.deps;
    const page = (body: TemplateResult): TemplateResult => html`<section class="ia-page ia-area">${body}</section>`;
    if (!d) return html``;
    if (!d.ops) return page(instEmpty(this.t('inst.state.noApi')));
    if (!d.person)
      return page(
        instEmpty(this.t('inst.state.signedOut'), d.signIn ? { label: this.t('inst.state.signIn'), run: () => d.signIn?.() } : undefined),
      );
    const L = this.#load;
    if (L.kind === 'error')
      return page(
        instError(this.i18n, L.error, () => {
          void this.reload();
        }),
      );
    if (L.kind !== 'ready') return page(instLoading((k, p) => this.t(k, p)));
    const tenant = L.tenants.find(t => t.id === this.#tenant);
    if (!tenant) return page(instEmpty(this.t('inst.state.none')));
    const ops = d.ops,
      person = d.person,
      reg = d.registry;
    const entries = reg.nav(tenant.roles);
    const m = reg.match(this.hash);
    const ctx: InstContext = {
      ops,
      tenant,
      person,
      params: m?.params ?? {},
      query: m?.query ?? {},
      can: (...roles) => roles.some(r => tenant.roles.includes(r)),
      href: (id, params, query) => reg.href(id, params, query),
      go: h => {
        d.go(h);
      },
      toast: text => {
        d.toast(text);
      },
    };
    const switcher =
      L.tenants.length > 1
        ? html`<label class="ia-tenant"
            ><span class="ia-muted">${this.t('inst.tenant.label')}</span
            ><select
              class="ia-tenant-pick"
              @change=${(e: Event) => {
                this.switchTo((e.target as HTMLSelectElement).value);
              }}
            >
              ${L.tenants.map(t => html`<option value=${t.id} ?selected=${t.id === tenant.id}>${t.name}</option>`)}
            </select></label
          >`
        : html`<span class="ia-tenant"><b>${tenant.name}</b></span>`;
    const badgeKey = tenant.id + '|' + person;
    if (badgeKey !== this.#badgeKey && entries.some(e => e.nav?.badge)) {
      this.#badgeKey = badgeKey;
      this.#badgeAsk = { ctx, entries };
    }
    const badge = (e: InstScreenDef): TemplateResult | typeof nothing => {
      const n = this.#badges.get(e.id) ?? 0;
      const b = e.nav?.badge;
      return b && n > 0
        ? html`<span class="ia-pill ia-badge" aria-hidden="true">${this.i18n.format.number(n)}</span
            ><span class="ia-vh">${this.t(b.label, { n })}</span>`
        : nothing;
    };
    const here = m?.screen;
    const current = (e: InstScreenDef): boolean => !!here && (here.id === e.id || here.parent === e.id);
    const nav = html`<nav aria-label=${this.t('inst.nav.label')}>
      <ul>
        ${entries.map(
          e =>
            html`<li>
              <a href=${reg.href(e.id)} aria-current=${current(e) ? 'page' : nothing} data-screen=${e.id}
                ><span aria-hidden="true">${icon(e.nav?.icon ?? 'forward')}</span
                ><span>${this.t(e.nav?.label ?? e.title)}</span>${badge(e)}</a
              >
            </li>`,
        )}
      </ul>
    </nav>`;
    const body =
      here && sees(here, tenant.roles)
        ? this.#mount(here, ctx, entries)
        : html`${instEmpty(this.t('inst.state.notFound'), {
            label: this.t('inst.state.home'),
            run: () => {
              d.go('#/inst');
            },
          })}`;
    return page(
      html`<div class="ia-bar">${switcher}${nav}</div>
        <div class="ia-outlet">${body}</div>`,
    );
  }
}
