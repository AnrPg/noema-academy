/**
 * <noema-inst-area> — the frame of the institutions area (docs/adr/054): #/inst/… in the shell's <main>. It reads the
 * person's tenants (iam.list_my_memberships), picks one (the last this account chose on this device, else the server's
 * active one, else the first), shows the tenant switcher and the nav entries the person's roles see (the registry), and
 * mounts the screen of the address with its InstContext. Switching tenant remembers it, tells the server
 * (iam.switch_membership) and hands every screen a new context, so their data loads again.
 *
 * The nav is one entry per area (its first entry the person sees, or the area's name when it has several), with the
 * area's own entries as a second row under the title. The title names the tenant, leads to the overview and holds the
 * switcher (a ⋮ menu of the person's tenants). On a phone the sections are a bar of four slots at the foot of the screen
 * (the first sections in the nav's order, the rest under More); on a desktop they are one row of tabs. A screen's element
 * is made anew for each address and tenant (nothing of the last address's state survives), and comes with its area's
 * lazy piece (build/inst-<area>.js) the first time a screen of that area opens. After a move between screens the page's
 * title names the screen and the focus moves to its heading.
 *
 * States of its own: signed out, no server set, loading, error (Try again), no membership (with the invitation's code
 * field: the way in), an address that is no screen, one for other roles, or one for another of the person's tenants.
 */
import { css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import { ROLES, type Role } from '../../../contracts/tenancy.ts';
import { icon, type IconName } from '../../kit/icons.ts';
import { adoptInstCss, errorText, instEmpty, instError, instLoading, instMenu, instPeople, INST_CSS, InstScreen } from './kit.ts';
import {
  INST_BADGES_EVENT,
  NO_TENANT,
  opens,
  sees,
  type InstArea,
  type InstContext,
  type InstElements,
  type InstPeople,
  type InstRegistry,
  type InstScreenDef,
  type InstTenant,
} from './registry.ts';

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
  /** the app's own toast (the area shows its messages itself; kept for callers outside the area) */
  toast(text: string): void;
  /** opens the sign-in (the account picker) */
  signIn?(): void;
  /** the elements of an area's screens (its lazy piece); absent: they are defined already (tests) */
  loadArea?(area: InstArea): Promise<InstElements>;
}

type Load =
  | { readonly kind: 'idle' | 'loading' }
  | { readonly kind: 'error'; readonly error: unknown }
  | { readonly kind: 'ready'; readonly tenants: readonly InstTenant[] };

type Mounted = HTMLElement & { ctx?: InstContext | null; entries?: unknown; badges?: unknown; updateComplete?: Promise<unknown> };

const isRole = (r: unknown): r is Role => (ROLES as readonly unknown[]).includes(r);

/** the line icon of each area's nav entry */
const AREA_ICON: Readonly<Record<InstArea, IconName>> = {
  home: 'map',
  tutor: 'user',
  class: 'school',
  assign: 'doc',
  grades: 'progress',
  admin: 'settings',
  notify: 'bell',
  teach: 'edit',
  catalog: 'book',
  training: 'target',
};

/** a group of the nav: an area and its entries the person sees */
interface NavGroup {
  readonly area: InstArea;
  readonly items: readonly InstScreenDef[];
}

/** the nav entries grouped by area, in the order of each area's first entry */
export function navGroups(entries: readonly InstScreenDef[]): readonly NavGroup[] {
  const by = new Map<InstArea, InstScreenDef[]>();
  for (const e of entries) {
    const list = by.get(e.area);
    if (list) list.push(e);
    else by.set(e.area, [e]);
  }
  return [...by].map(([area, items]) => ({ area, items }));
}

/** the nav entry a screen belongs to: itself, else the nearest of its parents that is an entry */
export function navOf(reg: InstRegistry, entries: readonly InstScreenDef[], here: InstScreenDef | undefined): InstScreenDef | null {
  const seen = new Set<string>();
  for (let s = here; s && !seen.has(s.id); s = s.parent ? reg.get(s.parent) : undefined) {
    seen.add(s.id);
    if (entries.includes(s)) return s;
  }
  return null;
}

const AREA_CSS = css`
  .ia-area {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  .ns-view:has(> .ia-area),
  .ns-view:has(noema-inst-area) {
    /* a fade only: a moving page would carry the fixed bottom bar with it (a transform makes a containing block) */
    animation-name: ia-in;
  }
  @keyframes ia-in {
    from {
      opacity: 0;
    }
  }
  .ia-area .ia-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 10px;
    min-width: 0;
  }
  .ia-area .ia-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
    padding: 2px 4px;
    border-radius: 10px;
    color: var(--ink, #1f2330);
    text-decoration: none;
  }
  .ia-area .ia-title[aria-current='page'] {
    color: var(--acc-text, #4b2fc4);
  }
  .ia-area nav ul {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-area nav a,
  .ia-area .ia-menu {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 4px 12px;
    border: 0;
    background: none;
    color: var(--ink2, #5b6172);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .ia-area nav.ia-sub a {
    min-height: 32px;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 0.9rem;
  }
  .ia-area nav.ia-sub a[aria-current='page'] {
    background: var(--acc-soft, #efebff);
    color: var(--acc-text, #4b2fc4);
  }
  .ia-area nav.ia-top a[aria-current='page'],
  .ia-area nav.ia-top a.ia-here,
  .ia-area .ia-menu.ia-here {
    color: var(--acc-text, #4b2fc4);
  }
  .ia-area nav a:focus-visible,
  .ia-area .ia-menu:focus-visible,
  .ia-area .ia-title:focus-visible,
  .ia-area .ia-skip:focus-visible {
    outline: 2px solid var(--acc-text, #4b2fc4);
    outline-offset: 2px;
  }
  .ia-area .ia-badge {
    min-width: 1.5em;
    padding: 0 6px;
    text-align: center;
    font-size: 0.72rem;
  }
  .ia-area .ia-vh,
  .ia-area .ia-skip:not(:focus) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-area nav svg.i,
  .ia-area .ia-title svg.i {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: var(--cap, round);
    stroke-linejoin: round;
  }
  .ia-area .ia-flash {
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--acc-soft, #efebff);
    color: var(--ink, #1f2330);
  }
  .ia-area .ia-flash:empty {
    display: none;
  }
  /* a desktop (the app's side rail): every section as a tab in one row under the title, More is not needed */
  @media (min-width: 760px) {
    .ia-area nav.ia-top {
      display: flex;
      flex-wrap: wrap;
      border-block-end: 1px solid var(--line, #ebe7dd);
    }
    .ia-area nav.ia-top ul {
      gap: 2px;
    }
    .ia-area nav.ia-top a {
      margin-block-end: -1px;
      border-block-end: 2px solid transparent;
      border-radius: 0;
    }
    .ia-area nav.ia-top a[aria-current='page'],
    .ia-area nav.ia-top a.ia-here {
      border-block-end-color: currentColor;
    }
    .ia-area .ia-more-li {
      display: none;
    }
  }
  /* a phone: the four slots at the foot of the screen, above the app's own tab bar (and down with it when it hides) */
  @media (max-width: 759px) {
    .ia-area nav.ia-top {
      position: fixed;
      inset-inline: 0;
      bottom: calc(66px + env(safe-area-inset-bottom, 0px));
      z-index: 29;
      border-block-start: 1px solid var(--line, #ebe7dd);
      background: var(--paper, #ffffff);
      transition: bottom 0.25s ease;
    }
    body.ns-barshid .ia-area nav.ia-top {
      bottom: env(safe-area-inset-bottom, 0px);
    }
    .ia-area nav.ia-top ul.ia-tabs {
      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: 0;
    }
    .ia-area .ia-tabs a,
    .ia-area .ia-menu {
      position: relative;
      display: grid;
      justify-items: center;
      align-content: center;
      gap: 2px;
      width: 100%;
      min-height: 54px;
      padding: 4px 2px;
      font-size: 0.72rem;
      line-height: 1.15;
      text-align: center;
    }
    .ia-area .ia-tabs .ia-badge {
      position: absolute;
      top: 3px;
      inset-inline-start: calc(50% + 6px);
    }
    .ia-area nav.ia-top ul.ia-more {
      position: absolute;
      bottom: calc(100% + 6px);
      inset-inline-end: 8px;
      flex-direction: column;
      gap: 0;
      min-width: 200px;
      max-width: calc(100vw - 16px);
      max-height: 60vh;
      overflow-y: auto;
      padding: 4px;
      border: 1px solid var(--line, #ebe7dd);
      border-radius: 12px;
      background: var(--paper, #ffffff);
      box-shadow: 0 6px 18px rgb(0 0 0 / 12%);
    }
    .ia-area nav.ia-top:not(.ia-open) ul.ia-more {
      display: none;
    }
    .ia-area .ia-more a {
      display: flex;
      border-radius: 8px;
    }
    body:has(.ia-area nav.ia-top) .ns-fab {
      bottom: calc(66px + 66px + env(safe-area-inset-bottom, 0px));
    }
    body.ns-barshid:has(.ia-area nav.ia-top) .ns-fab {
      bottom: calc(66px + env(safe-area-inset-bottom, 0px));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ia-area nav.ia-top {
      transition: none;
    }
  }
`;

/** the slots of the bottom bar: with more sections, the last slot is More (docs/adr/054 §Frame) */
const TAB_SLOTS = 4;
/** how long the area's message stays (ms) */
const FLASH_MS = 6000;
/** how long a move waits for the new screen's heading before leaving the focus be (ms) */
const FOCUS_WAIT_MS = 4000;

export class NoemaInstArea extends InstScreen {
  static override properties = { ...InstScreen.properties, deps: { attribute: false }, hash: { type: String } };
  declare deps: InstAreaDeps | null;
  declare hash: string;
  #load: Load = { kind: 'idle' };
  #loadedFor: InstAreaDeps | null = null;
  #tenant: string | null = null;
  #screen: { readonly key: string; readonly def: InstScreenDef; readonly el: Mounted } | null = null;
  /** the page shown instead of a screen that does not open here (its id and the tenant's), '' while a screen is shown */
  #closedAt = '';
  /** the words of the shown screen's heading, which the page's title takes */
  #heading = { key: '', words: '' };
  #ctxKey = '';
  /** the nav badges' numbers (screen id → n), read for #badgeKey; #badgeAsk: what the next update reads them for */
  #badges = new Map<string, number>();
  #badgeKey = '';
  #badgeRun = 0;
  #badgeAsk: { readonly ctx: InstContext; readonly entries: readonly InstScreenDef[] } | null = null;
  /** the names of each tenant's people, per person and tenant */
  #people = new Map<string, InstPeople>();
  /** has a one-tutor practice a class (per person and tenant): R2-S3-14 */
  #hasClass = new Map<string, boolean | 'asking'>();
  /** per person and tenant: is the institution's setup done (org.get_setup), so "Get started" leaves the nav */
  #setupDone = new Map<string, boolean | 'asking'>();
  /** the areas whose elements are loading or failed to load */
  #areas = new Map<InstArea, { readonly kind: 'loading' } | { readonly kind: 'error'; readonly error: unknown }>();
  /** the area's one message (a new one replaces the last) */
  #flash = '';
  #flashTimer: ReturnType<typeof setTimeout> | null = null;
  #menuOpen = false;
  /** the address last drawn: a new one moves the focus to the screen's heading */
  #shown = '';
  /** the title names the screen (false after the area left the page: it gives the page's title back) */
  #titled = false;
  #focusWait: MutationObserver | null = null;
  #baseTitle = '';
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
    this.#baseTitle ||= this.ownerDocument.title;
    this.#titled = false;
    this.requestUpdate(); // back on a page: the title names the screen again
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener(INST_BADGES_EVENT, this.#onBadges);
    if (this.#baseTitle) this.ownerDocument.title = this.#baseTitle;
    // the shell moves this element into a new page on every move (host.ts page()): #shown is kept, so the next screen
    // is a move and its heading gets the focus (R2-S3-01); only new deps (another account) make the next one a first
    this.#focusWait?.disconnect();
    this.#focusWait = null;
  }

  protected override updated(): void {
    this.#readBadges();
    this.#afterMove();
  }

  #readBadges(): void {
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

  /** after a move to another screen: the page's title names it, and the focus goes to its heading */
  #afterMove(): void {
    const s = this.#screen;
    if (!s) {
      this.#afterClosed();
      return;
    }
    this.#closedAt = '';
    if (!this.#titled) this.#title(s.def, this.#heading.key === s.key ? this.#heading.words : undefined);
    if (s.key === this.#shown) return;
    const first = this.#shown === '';
    this.#shown = s.key;
    this.#title(s.def);
    // the area's first screen: the focus stays where the person left it (the tab, the page); the title still follows
    this.#focusWhenReady(s, !first);
  }

  /** a page that does not open here: its heading names the title, and takes the focus after a move */
  #afterClosed(): void {
    const at = this.#closedAt,
      h = this.querySelector<HTMLElement>('.ia-closed h1');
    if (!at || !h || at === this.#shown) return;
    const first = this.#shown === '';
    this.#shown = at;
    this.ownerDocument.title = [h.textContent.trim(), this.tenant?.name, this.#baseTitle].filter(Boolean).join(' · ');
    this.#titled = false;
    if (!first && this.#focusFree()) this.#focusHeading(h);
  }

  #title(def: InstScreenDef, heading?: string): void {
    const parts = [heading || this.t(def.title), this.tenant?.name, this.#baseTitle].filter((x): x is string => !!x);
    this.ownerDocument.title = parts.join(' · ');
    this.#titled = this.isConnected;
  }

  /**
   * focuses the screen's heading as soon as it is drawn: many screens draw their h1 only once their data is in (InstLoad),
   * so the outlet is watched for it, for at most FOCUS_WAIT_MS; never when the person has meanwhile put the focus
   * somewhere of their own (a field, a link outside the area). The page's title takes the heading's words (the class's
   * name, the learner's, "Lessons with …"), and follows them while they change in that time (R2-S3-15).
   */
  #focusWhenReady(s: { readonly key: string; readonly def: InstScreenDef; readonly el: Mounted }, focus = true): void {
    this.#focusWait?.disconnect();
    this.#focusWait = null;
    let toFocus = focus,
      said = '';
    /** true once there is nothing more to do for this screen */
    const step = (): boolean => {
      if (this.#screen !== s) return true;
      const h = this.querySelector<HTMLElement>('.ia-outlet h1');
      if (!h) return false;
      const words = h.textContent.replace(/\s+/g, ' ').trim();
      if (words && words !== said) {
        said = words;
        this.#heading = { key: s.key, words };
        this.#title(s.def, words);
      }
      if (toFocus) {
        toFocus = false;
        if (this.#focusFree()) this.#focusHeading(h);
      }
      return false;
    };
    void (s.el.updateComplete ?? Promise.resolve()).then(() => {
      if (step() || !this.isConnected) return;
      const watch = new MutationObserver(() => {
        if (step()) stop();
      });
      const timer = setTimeout(() => {
        stop();
      }, FOCUS_WAIT_MS);
      const stop = (): void => {
        clearTimeout(timer);
        watch.disconnect();
        if (this.#focusWait === watch) this.#focusWait = null;
      };
      watch.observe(this, { childList: true, subtree: true, characterData: true });
      this.#focusWait = watch;
    });
  }

  /** the focus is nowhere of the person's choosing: lost with the last page, or on the area's own frame */
  #focusFree(): boolean {
    const a = this.ownerDocument.activeElement;
    if (!a || a === this.ownerDocument.body || a === this.ownerDocument.documentElement) return true;
    return this.contains(a) && !a.closest('.ia-outlet input, .ia-outlet select, .ia-outlet textarea, .ia-outlet [contenteditable]');
  }

  #focusHeading(h = this.querySelector<HTMLElement>('.ia-outlet h1')): void {
    if (!h) return;
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
    h.focus();
  }

  /** Escape closes the folded menu and gives the focus back to its button (R2-S3-12) */
  #onBarKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.#menuOpen) return;
    e.preventDefault();
    this.#menuOpen = false;
    this.requestUpdate();
    this.querySelector<HTMLElement>('.ia-menu')?.focus();
  };

  /** the focus left the bar (Tab past the last entry): the folded menu closes */
  #onBarLeave = (e: FocusEvent): void => {
    const to = e.relatedTarget;
    if (!this.#menuOpen || !(to instanceof Node) || (e.currentTarget as HTMLElement).contains(to)) return;
    this.#menuOpen = false;
    this.requestUpdate();
  };

  /** the tenant now shown (tests and the shell read it) */
  get tenant(): InstTenant | null {
    return this.#load.kind === 'ready' ? (this.#load.tenants.find(t => t.id === this.#tenant) ?? null) : null;
  }

  /** the area's message now shown (tests read it) */
  get flash(): string {
    return this.#flash;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const d = this.deps;
    if (changed.has('deps') && d && d !== this.#loadedFor) {
      this.#loadedFor = d;
      this.#people.clear();
      this.#hasClass.clear();
      this.#setupDone.clear();
      this.#badges = new Map();
      this.#badgeKey = '';
      this.#screen = null;
      this.#shown = ''; // another account: its first screen keeps the focus where it is
      void this.reload();
    }
    if (changed.has('hash')) this.#menuOpen = false;
  }

  /** reads the memberships again; `want`: the tenant to choose (one the person just joined) */
  async reload(want?: string): Promise<void> {
    const d = this.deps;
    if (!d?.ops || !d.person) return;
    this.#load = { kind: 'loading' };
    this.requestUpdate();
    try {
      const out = await d.ops.iamListMyMemberships({});
      if (this.deps !== d) return;
      const tenants: InstTenant[] = out.memberships
        .filter(m => m.status === 'active')
        .map(m => ({ id: m.tenantId, name: m.tenantName ?? '', kind: m.tenantKind ?? null, roles: m.roles.filter(isRole) }));
      const pick = want ?? d.recall();
      this.#tenant = tenants.find(t => t.id === pick)?.id ?? tenants.find(t => t.id === out.active)?.id ?? tenants[0]?.id ?? null;
      if (want && this.#tenant === want) d.remember(want);
      this.#load = { kind: 'ready', tenants };
    } catch (error) {
      if (this.deps !== d) return;
      this.#load = { kind: 'error', error };
    }
    this.requestUpdate();
  }

  /**
   * chooses another tenant: told to the server (iam.switch_membership) first, then remembered on this device; every
   * screen gets a new context. When the server refuses, the tenant stays and the area says why.
   */
  async switchTo(tenantId: string): Promise<void> {
    const d = this.deps;
    if (!d || this.#load.kind !== 'ready' || !this.#load.tenants.some(t => t.id === tenantId) || tenantId === this.#tenant) return;
    try {
      await d.ops?.iamSwitchMembership({ tenantId });
    } catch (e) {
      this.say(errorText(this.i18n, e));
      this.requestUpdate(); // the switcher shows the tenant still chosen
      return;
    }
    this.#tenant = tenantId;
    this.#badges = new Map();
    this.#badgeKey = '';
    d.remember(tenantId);
    this.requestUpdate();
  }

  /** the area's message: shown above the screen, announced, replacing the last one */
  say(text: string): void {
    this.#flash = text;
    if (this.#flashTimer) clearTimeout(this.#flashTimer);
    this.#flashTimer = setTimeout(() => {
      this.#flash = '';
      this.#flashTimer = null;
      this.requestUpdate();
    }, FLASH_MS);
    this.requestUpdate();
  }

  #peopleOf(ops: NoemaOpsClient, person: string, tenantId: string): InstPeople {
    const k = person + '|' + tenantId;
    let p = this.#people.get(k);
    if (!p)
      this.#people.set(
        k,
        (p = instPeople(ops, tenantId, () => {
          this.requestUpdate();
        })),
      );
    return p;
  }

  /** the element of an area's screen is defined (or its piece is loading, or failed) */
  #ready(def: InstScreenDef): true | TemplateResult {
    const reg = this.ownerDocument.defaultView?.customElements ?? customElements;
    if (reg.get(def.tag)) return true;
    if (def.element) {
      reg.define(def.tag, def.element);
      return true;
    }
    const deps = this.deps;
    if (!deps?.loadArea) return true; // a test's elements are defined by the test
    const st = this.#areas.get(def.area);
    if (st?.kind === 'error')
      return instError(this.i18n, st.error, () => {
        this.#areas.delete(def.area);
        this.requestUpdate();
      });
    if (!st) {
      this.#areas.set(def.area, { kind: 'loading' });
      deps.loadArea(def.area).then(
        els => {
          for (const [tag, el] of Object.entries(els)) if (!reg.get(tag)) reg.define(tag, el);
          this.#areas.delete(def.area);
          this.requestUpdate();
        },
        (error: unknown) => {
          this.#areas.set(def.area, { kind: 'error', error });
          this.requestUpdate();
        },
      );
    }
    return instLoading((k, p) => this.t(k, p));
  }

  #mount(def: InstScreenDef, ctx: InstContext, entries: readonly InstScreenDef[]): HTMLElement | TemplateResult {
    const ready = this.#ready(def);
    if (ready !== true) return ready;
    // a new element for every screen, address and tenant: no state of the last one survives (S3-04, S3-20)
    const key = JSON.stringify([def.id, ctx.params, ctx.tenant.id, ctx.person]);
    if (this.#screen?.key !== key) {
      this.#screen = { key, def, el: this.ownerDocument.createElement(def.tag) };
      this.#ctxKey = '';
    }
    const el = this.#screen.el;
    const ctxKey = JSON.stringify(ctx.query);
    if (ctxKey !== this.#ctxKey) {
      this.#ctxKey = ctxKey;
      el.ctx = ctx;
    }
    if (def.area === 'home') {
      el.entries = entries;
      el.badges = this.#badges;
    }
    return el;
  }

  #context(d: InstAreaDeps, ops: NoemaOpsClient, person: string, tenant: InstTenant, tenants: readonly InstTenant[]): InstContext {
    const reg = d.registry;
    const m = reg.match(this.hash);
    return {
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
        this.say(text);
      },
      people: this.#peopleOf(ops, person, tenant.id),
      tenants,
      switchTo: id => {
        void this.switchTo(id);
      },
      refresh: id => this.reload(id),
    };
  }

  /**
   * the nav of a one-tutor practice (kind `tutor`, R2-S3-14): its assignments and grades are shown once it has a class
   * (class.list_spaces answers one), and its classes to a learner or a guardian only then; the tutor always sees Classes,
   * where a group's first class is made. Until the answer is in, those entries wait; a failed read shows them all.
   */
  #visible(ctx: InstContext, entries: readonly InstScreenDef[], here?: string): readonly InstScreenDef[] {
    return this.#practice(ctx, this.#setup(ctx, entries, here));
  }

  /**
   * "Get started" (admin.setup) stays in the nav until org.get_setup says every step is done; then it leaves the nav
   * (it is still there while open, and a failed read keeps it). The Institution entry then opens its next screen.
   */
  #setup(ctx: InstContext, entries: readonly InstScreenDef[], here?: string): readonly InstScreenDef[] {
    if (!entries.some(e => e.id === 'admin.setup') || here === 'admin.setup') return entries;
    const k = ctx.person + '|' + ctx.tenant.id;
    const done = this.#setupDone.get(k);
    if (done === undefined) {
      this.#setupDone.set(k, 'asking');
      ctx.ops.orgGetSetup({ tenantId: ctx.tenant.id }).then(
        r => {
          this.#setupDone.set(k, r.done);
          if (r.done) this.requestUpdate();
        },
        () => {
          this.#setupDone.set(k, false);
        },
      );
    }
    return done === true ? entries.filter(e => e.id !== 'admin.setup') : entries;
  }

  #practice(ctx: InstContext, entries: readonly InstScreenDef[]): readonly InstScreenDef[] {
    if (ctx.tenant.kind !== 'tutor') return entries;
    const k = ctx.person + '|' + ctx.tenant.id;
    const has = this.#hasClass.get(k);
    if (has === undefined) {
      this.#hasClass.set(k, 'asking');
      ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
        r => {
          this.#hasClass.set(k, r.spaces.length > 0);
          this.requestUpdate();
        },
        () => {
          this.#hasClass.set(k, true);
          this.requestUpdate();
        },
      );
    }
    if (has === true) return entries;
    const staff = ctx.can('owner', 'admin', 'teacher');
    return entries.filter(e => !(e.area === 'assign' || e.area === 'grades' || (e.area === 'class' && !staff)));
  }

  /** no membership yet: the invitation's code field (the way in) */
  #none(d: InstAreaDeps): TemplateResult {
    const join = d.registry.get('class.join');
    const open = (e: Event): void => {
      e.preventDefault();
      const input = (e.target as HTMLFormElement).elements.namedItem('code');
      const code = input instanceof HTMLInputElement ? input.value.replace(/[\s-]+/g, '').toUpperCase() : '';
      if (code && join) d.go(d.registry.href(join.id, { code }));
    };
    return html`${instEmpty(this.t('inst.state.none'))}
    ${
      join
        ? html`<form class="ia-card ia-join" @submit=${open}>
            <label class="ia-field"
              >${this.t('inst.state.code')}<input name="code" autocomplete="off" spellcheck="false" maxlength="16" required
            /></label>
            <div class="ia-actions">
              <button type="submit" class="ia-btn">${icon('forward')}<span>${this.t('inst.state.open')}</span></button>
            </div>
          </form>`
        : nothing
    }`;
  }

  /** an address the person cannot open here: which case, and the way out */
  #closed(d: InstAreaDeps, tenant: InstTenant, tenants: readonly InstTenant[], here: InstScreenDef | undefined): TemplateResult {
    // a page of its own: a heading (the screen's name, or "Page not found") that the title names and the focus reaches
    this.#closedAt = (here?.id ?? '-') + '|' + tenant.id;
    return html`<div class="ia-closed">
      <h1 tabindex="-1">${this.t(here ? here.title : 'inst.state.notFoundTitle')}</h1>
      ${this.#closedWhy(d, tenant, tenants, here)}
    </div>`;
  }

  #closedWhy(d: InstAreaDeps, tenant: InstTenant, tenants: readonly InstTenant[], here: InstScreenDef | undefined): TemplateResult {
    const home = {
      label: this.t('inst.state.home'),
      run: () => {
        d.go('#/inst');
      },
    };
    if (!here) return instEmpty(this.t('inst.state.notFound'), home);
    const other = tenants.find(t => t.id !== tenant.id && opens(here, t));
    if (other)
      return instEmpty(this.t('inst.state.otherTenant', { name: other.name }), {
        label: this.t('inst.state.switch', { name: other.name }),
        run: () => void this.switchTo(other.id),
      });
    if (!sees(here, tenant.roles)) {
      const roles = here.roles.map(r => this.t('inst.role.' + r)).join(', ');
      return instEmpty(this.t('inst.state.forRoles', { roles }), home);
    }
    return instEmpty(this.t('inst.state.notHere', { kind: tenant.kind ? this.t('inst.kind.' + tenant.kind) : '' }), home);
  }

  override render(): TemplateResult {
    const d = this.deps;
    const flash = html`<p class="ia-flash" role="status" aria-live="polite">${this.#flash}</p>`;
    const page = (body: unknown): TemplateResult => html`<section class="ia-page ia-area">${body}</section>`;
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
    const ops = d.ops,
      person = d.person,
      reg = d.registry;
    const m = reg.match(this.hash);
    const here = m?.screen;
    const tenant = L.tenants.find(t => t.id === this.#tenant);
    if (!tenant) {
      // no membership: only an `open` screen (the invitation's page), else the way in
      if (here?.open) {
        const ctx = this.#context(d, ops, person, NO_TENANT, L.tenants);
        return page(
          html`${flash}
            <div class="ia-outlet">${this.#mount(here, ctx, [])}</div>`,
        );
      }
      this.#screen = null;
      return page(html`${flash}${this.#none(d)}`);
    }
    const ctx = this.#context(d, ops, person, tenant, L.tenants);
    const entries = this.#visible(ctx, reg.nav(tenant.roles, tenant.kind), here?.id);
    const badgeKey = tenant.id + '|' + person;
    if (badgeKey !== this.#badgeKey && entries.some(e => e.nav?.badge)) {
      this.#badgeKey = badgeKey;
      this.#badgeAsk = { ctx, entries };
    }
    const count = (items: readonly InstScreenDef[]): number => items.reduce((n, e) => n + (this.#badges.get(e.id) ?? 0), 0);
    const badge = (items: readonly InstScreenDef[]): TemplateResult | typeof nothing => {
      const n = count(items);
      // each badge says what it counts in its own words ("3 unread, 4 due"), the pill shows the sum (R2-S3-17)
      const said = items.flatMap(e => {
        const k = this.#badges.get(e.id) ?? 0;
        return e.nav?.badge && k > 0 ? [this.t(e.nav.badge.label, { n: k })] : [];
      });
      return n > 0 && said.length
        ? html`<span class="ia-pill ia-badge" aria-hidden="true">${this.i18n.format.number(n)}</span
            ><span class="ia-vh">${said.join(', ')}</span>`
        : nothing;
    };
    const open = here && opens(here, tenant) ? here : undefined;
    const at = navOf(reg, entries, open);
    const groups = navGroups(entries);
    const group = at ? groups.find(g => g.area === at.area) : undefined;
    const label = (g: NavGroup): string => {
      const only = g.items.length === 1 ? g.items[0] : undefined;
      if (only) return this.t(only.nav?.label ?? only.title);
      // an area may be named for the tenant's kind ("My practice" for a tutor's own admin area)
      const own = tenant.kind ? `inst.area.${g.area}.${tenant.kind}` : '';
      return this.t(own && this.i18n.has(own) ? own : 'inst.area.' + g.area);
    };
    // the bottom bar (docs/adr/054 §Frame): the first sections in the nav's order fill its slots, the rest go under More
    const sections = groups.filter(g => g.area !== 'home');
    const slots = sections.length > TAB_SLOTS ? TAB_SLOTS - 1 : sections.length;
    const tabs = sections.slice(0, slots),
      extras = sections.slice(slots);
    const link = (g: NavGroup, cls: string): TemplateResult | typeof nothing => {
      const first = g.items[0];
      if (!first) return nothing;
      const cur = g === group;
      return html`<li class=${cls}>
        <a
          href=${reg.href(first.id)}
          class=${cur && at !== first ? 'ia-here' : ''}
          aria-current=${cur && at === first ? 'page' : nothing}
          data-screen=${first.id}
          data-area=${g.area}
          ><span class="ia-tab-ico" aria-hidden="true">${icon(AREA_ICON[g.area])}</span
          ><span class="ia-tab-name">${label(g)}</span>${badge(g.items)}</a
        >
      </li>`;
    };
    const inMore = !!group && extras.includes(group);
    const top = html`<nav
      class=${this.#menuOpen ? 'ia-top ia-open' : 'ia-top'}
      aria-label=${this.t('inst.nav.label')}
      id="ia-top"
      @keydown=${this.#onBarKey}
      @focusout=${this.#onBarLeave}
    >
      <ul class="ia-tabs">
        ${tabs.map(g => link(g, 'ia-tab'))}
        ${
          extras.length
            ? html`<li class="ia-tab ia-more-li">
                <button
                  type="button"
                  class=${inMore ? 'ia-menu ia-here' : 'ia-menu'}
                  aria-expanded=${this.#menuOpen ? 'true' : 'false'}
                  aria-controls="ia-more"
                  @click=${() => {
                    this.#menuOpen = !this.#menuOpen;
                    this.requestUpdate();
                  }}
                >
                  <span class="ia-tab-ico" aria-hidden="true">${icon('more')}</span
                  ><span class="ia-tab-name">${this.t('inst.nav.more')}</span>${badge(extras.flatMap(g => g.items))}
                </button>
              </li>`
            : nothing
        }
      </ul>
      ${
        extras.length
          ? html`<ul class="ia-more" id="ia-more">
              ${extras.map(g => link(g, 'ia-extra'))}
            </ul>`
          : nothing
      }
    </nav>`;
    const atHome = here?.area === 'home';
    const switcher =
      L.tenants.length > 1
        ? instMenu(
            this.t('inst.tenant.switch'),
            L.tenants.map(t => ({
              label: t.name,
              icon: t.id === tenant.id ? 'check' : t.kind === 'tutor' ? 'user' : 'school',
              current: t.id === tenant.id,
              cls: 'ia-tenant-opt',
              run: () => {
                void this.switchTo(t.id);
              },
            })),
            'ia-tenant-pick',
          )
        : nothing;
    const title = html`<div class="ia-bar">
      <a class="ia-title" href=${reg.href('home.overview')} aria-current=${atHome ? 'page' : nothing}
        ><span class="ia-tab-ico" aria-hidden="true">${icon(tenant.kind === 'tutor' ? 'user' : 'school')}</span
        ><b class="ia-tenant">${tenant.name}</b><span class="ia-vh">${this.t('inst.nav.home')}</span></a
      >${switcher}
    </div>`;
    const sub =
      group && group.items.length > 1
        ? html`<nav class="ia-sub" aria-label=${label(group)}>
            <ul>
              ${group.items.map(
                e =>
                  html`<li>
                    <a href=${reg.href(e.id)} aria-current=${e === at ? 'page' : nothing} data-screen=${e.id}
                      ><span>${this.t(e.nav?.label ?? e.title)}</span>${badge([e])}</a
                    >
                  </li>`,
              )}
            </ul>
          </nav>`
        : nothing;
    const body = open ? this.#mount(open, ctx, entries) : ((this.#screen = null), this.#closed(d, tenant, L.tenants, here));
    // names that could not be read are said once, above the screen, with Try again (R2-S3-02)
    const lost =
      ctx.people.failed() > 0
        ? html`<p class="ia-row ia-names-lost" role="status">
            <span class="ia-muted">${this.t('inst.people.lost')}</span
            ><button
              type="button"
              class="ia-btn"
              @click=${() => {
                void ctx.people.retry().then(() => {
                  (this.#screen?.el as (Mounted & { requestUpdate?: () => void }) | undefined)?.requestUpdate?.();
                  this.requestUpdate();
                });
              }}
            >
              ${icon('regenerate')}<span>${this.t('inst.state.retry')}</span>
            </button>
          </p>`
        : nothing;
    const skip = html`<button
      type="button"
      class="ia-btn ia-skip"
      @click=${() => {
        this.#focusHeading();
      }}
    >
      ${this.t('inst.nav.skip')}
    </button>`;
    return page(
      html`${skip} ${title}${top} ${sub}${flash}${lost}
        <div class="ia-outlet">${body}</div>`,
    );
  }
}
