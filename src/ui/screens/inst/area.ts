/**
 * <noema-inst-area> — the frame of the institutions area (docs/adr/054, docs/adr/073): #/inst/… in the shell's <main>. It
 * reads the person's tenants (iam.list_my_memberships), picks one (the last this account chose on this device, else the
 * server's active one, else the first) and mounts the screen of the address with its InstContext. Switching tenant
 * remembers it, tells the server (iam.switch_membership) and hands every screen a new context, so their data loads again.
 *
 * The area draws no bar of its own: the tenant is a space (docs/adr/073), whose name leads the app's top bar (the
 * switcher) and whose sections are the app's tabs. The area tells the frame (deps.space) the space now shown, its
 * sections (src/ui/screens/inst/spaces.ts, in the institution's words: its kind's or its own) and the one the screen is
 * in; a section of two screens or more shows them as a row of links over the screen. A screen's element is made anew for
 * each address and tenant (nothing of the last address's state survives), and comes with its area's lazy piece
 * (build/inst-<area>.js) the first time a screen of that area opens. After a move between screens the page's title names
 * the screen and the focus moves to its heading.
 *
 * States of its own: signed out, no server set, loading, error (Try again), no membership (with the invitation's code
 * field: the way in), an address that is no screen, one for other roles, or one for another of the person's tenants.
 */
import { css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import { ROLES, type Role } from '../../../contracts/tenancy.ts';
import { icon } from '../../kit/icons.ts';
import { adoptInstCss, errorText, instEmpty, instError, instLoading, instPeople, instWords, INST_CSS, InstScreen } from './kit.ts';
import {
  groupOf,
  sectionOf,
  spaceKindOf,
  spaceSections,
  termWord,
  type SectionDef,
  type SpaceKind,
  type SpaceSection,
  type TermOverride,
} from './spaces.ts';
import {
  INST_BADGES_EVENT,
  INST_TERMS_EVENT,
  NO_TENANT,
  opens,
  sees,
  type InstScreenPiece,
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
  loadArea?(piece: InstScreenPiece): Promise<InstElements>;
  /** the space now shown (docs/adr/073): the frame draws its sections as its tabs; told again whenever it changes */
  space?(s: AreaSpace): void;
}

/** a section of a space as a tab of the frame */
export interface AreaSpaceTab {
  readonly key: string;
  readonly href: string;
  /** a line icon of the frame's art */
  readonly icon: string;
  readonly label: string;
  /** a shorter name for the narrow foot bar (phase-4 review S3-15) */
  readonly short?: string;
  readonly title: string;
  readonly badge?: number;
}

/** the space the area shows: its tenant, kind, the person's roles in words, its sections and the one open */
export interface AreaSpace {
  readonly tenantId: string;
  readonly name: string;
  readonly kind: SpaceKind;
  readonly role: string;
  readonly tabs: readonly AreaSpaceTab[];
  readonly tab: string | null;
  /** every tenant the person is in */
  readonly tenants: readonly InstTenant[];
}

type Load =
  | { readonly kind: 'idle' | 'loading' }
  | { readonly kind: 'error'; readonly error: unknown }
  | { readonly kind: 'ready'; readonly tenants: readonly InstTenant[] };

type Mounted = HTMLElement & {
  ctx?: InstContext | null;
  entries?: unknown;
  badges?: unknown;
  parts?: unknown;
  updateComplete?: Promise<unknown>;
};

const isRole = (r: unknown): r is Role => (ROLES as readonly unknown[]).includes(r);

/** the nav entry a screen belongs to: itself, else the nearest of its parents that is an entry */
export function navOf(reg: InstRegistry, entries: readonly InstScreenDef[], here: InstScreenDef | undefined): InstScreenDef | null {
  const seen = new Set<string>();
  for (let s = here; s && !seen.has(s.id); s = s.parent ? reg.get(s.parent) : undefined) {
    seen.add(s.id);
    if (entries.includes(s)) return s;
  }
  return null;
}

/** the last input of the page was a key (Tab, Enter …), not a pointer (phase-4 review S3-30) */
let keyboardLast = false;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    e => {
      if (!e.altKey && !e.ctrlKey && !e.metaKey) keyboardLast = true;
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    () => {
      keyboardLast = false;
    },
    true,
  );
}

const AREA_CSS = css`
  .ia-area .ia-outlet h1.ia-quiet:focus {
    outline: none;
  }
  .ia-area {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  /* a phone: the page ends clear of the tutor's button in the corner (S3R3-15) */
  @media (max-width: 759px) {
    .ia-area {
      padding-bottom: 64px;
    }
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
    border: 0;
    background: none;
    color: var(--ink2, #5b6172);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  /* a computer: the section's row of screens stays under the top bar while the page scrolls (never half under it) */
  @media (min-width: 760px) {
    .ia-area nav.ia-sub {
      position: sticky;
      top: 56px;
      z-index: 2;
      margin-inline: -4px;
      padding: 4px;
      background: color-mix(in srgb, var(--bg, #faf8f3) 92%, transparent);
    }
  }
  .ia-area nav.ia-sub a {
    min-height: 32px;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 0.9rem;
  }
  .ia-area nav.ia-sub .ia-subico,
  .ia-area nav.ia-sub .ia-subshort {
    display: none;
  }
  /* a phone: a section's sub-tabs in one row of equal columns, an icon over a short name (S3R3-13) */
  @media (max-width: 759px) {
    .ia-area nav.ia-subtabs ul {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 2px;
    }
    .ia-area nav.ia-subtabs li {
      display: flex;
      min-width: 0;
    }
    .ia-area nav.ia-subtabs a {
      position: relative;
      flex: 1;
      min-width: 0;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      min-height: 48px;
      padding: 4px 2px;
      border-radius: 12px;
      font-size: 0.75rem;
      line-height: 1.15;
      text-align: center;
      overflow-wrap: anywhere;
      hyphens: auto;
    }
    .ia-area nav.ia-subtabs .ia-subico {
      display: block;
      line-height: 0;
    }
    .ia-area nav.ia-subtabs .ia-subico svg {
      width: 20px;
      height: 20px;
    }
    .ia-area nav.ia-subtabs .ia-subshort {
      display: block;
    }
    .ia-area nav.ia-subtabs .ia-subfull {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .ia-area nav.ia-subtabs .ia-badge {
      position: absolute;
      top: 2px;
      inset-inline-end: 4px;
    }
  }
  /* the frame's still landscape stays out of the area's work screens: it showed through under the tables, the cards and
     the notes of the reports, Learning and the calendar (phase-4 review round 2 S3-R2-16) */
  body:has(noema-inst-area) .ns-land {
    display: none;
  }
  .ia-area nav.ia-subgrouped {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .ia-area nav.ia-subgrouped ul {
    flex: 1 1 14em;
    min-width: 0;
  }
  .ia-area select.ia-subgroup {
    min-height: 40px;
    max-width: 100%;
    padding: 4px 8px;
    border: 1px solid var(--line, #ebe7dd);
    border-radius: 999px;
    background: var(--paper, #fff);
    color: var(--ink, #1f2330);
    font: inherit;
    font-size: 0.9rem;
  }
  .ia-area select.ia-subpick {
    display: none;
  }
  @media (max-width: 759px) {
    .ia-area nav.ia-subgrouped > select.ia-subgroup:not(.ia-subpick),
    .ia-area nav.ia-subgrouped > ul {
      display: none;
    }
    .ia-area nav.ia-subgrouped > select.ia-subpick {
      display: block;
      flex: 1 1 100%;
    }
  }
  .ia-area nav.ia-sub a[aria-current='page'] {
    background: var(--acc-soft, #efebff);
    color: var(--acc-text, #4b2fc4);
  }
  .ia-area nav a:focus-visible,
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
  .ia-area nav svg.i {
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
  .ia-area .ia-origin {
    flex-wrap: wrap;
    margin: 0 0 8px;
  }
`;

/** how long the area's message stays (ms) */
const FLASH_MS = 6000;
/** how long a move waits for the new screen's heading before leaving the focus be (ms) */
const FOCUS_WAIT_MS = 4000;

export class NoemaInstArea extends InstScreen {
  static override properties = {
    ...InstScreen.properties,
    deps: { attribute: false },
    hash: { type: String, noAccessor: true },
    origin: { attribute: false },
  };
  declare deps: InstAreaDeps | null;
  /**
   * the learning platform this tab came from (a launch that opened Noema in its own tab, the owner's choice C): a line
   * above every screen leads back to it, for the session (src/composition/inst-root.ts keeps it); null: none
   */
  declare origin: InstOrigin | null;
  #hash = '#/inst';
  /**
   * where the focus was in the area when the address changed (the shell moves the area into a new page on every move,
   * so the focus is lost): a change of the query alone (?tab=, ?whose=all) gives it back, or to the heading (S3R3-17)
   */
  #focusBefore: HTMLElement | null = null;
  /** the address (with its query) last drawn */
  #shownHash = '';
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
  /** the answers of the nav entries' own asks (InstScreenDef.shows), by person, tenant and screen */
  #shows = new Map<string, boolean | 'asking'>();
  /** per person and tenant: is the institution's setup done (org.get_setup), so "Get started" leaves the nav */
  #setupDone = new Map<string, boolean | 'asking'>();
  /** the areas whose elements are loading or failed to load */
  #areas = new Map<InstScreenPiece, { readonly kind: 'loading' } | { readonly kind: 'error'; readonly error: unknown }>();
  /** the features' parts of Today (screens marked `today`), made once per person and tenant (docs/adr/073 §Today) */
  #parts: { readonly key: string; readonly els: readonly Mounted[] } | null = null;
  /** the area's one message (a new one replaces the last) */
  #flash = '';
  #flashTimer: ReturnType<typeof setTimeout> | null = null;
  /** the address last drawn: a new one moves the focus to the screen's heading */
  #shown = '';
  /** the title names the screen (false after the area left the page: it gives the page's title back) */
  #titled = false;
  #focusWait: MutationObserver | null = null;
  #baseTitle = '';
  /** each tenant's own words (org.get_settings terms), per person and tenant */
  #terms = new Map<string, readonly TermOverride[] | 'asking'>();
  /** what was last told to deps.space (so it is told once per change) */
  #told = '';
  #onBadges = (): void => {
    this.#badgeKey = '';
    this.requestUpdate();
  };

  constructor() {
    super();
    this.deps = null;
    this.origin = null;
  }

  get hash(): string {
    return this.#hash;
  }
  set hash(v: string) {
    const old = this.#hash;
    if (v === old) return;
    this.#focusBefore = this.#deepFocus();
    this.#hash = v;
    this.requestUpdate('hash', old);
  }

  /** the element focused inside the area, through open shadow roots (a tab of noema-tabs), or null */
  #deepFocus(): HTMLElement | null {
    let a: Element | null = this.ownerDocument.activeElement;
    if (!a || !this.contains(a)) return null;
    while (a.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a instanceof HTMLElement ? a : null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-area', INST_CSS, AREA_CSS);
    this.addEventListener(INST_BADGES_EVENT, this.#onBadges);
    this.addEventListener(INST_TERMS_EVENT, this.#onTerms);
    this.#baseTitle ||= this.ownerDocument.title;
    this.#titled = false;
    this.requestUpdate(); // back on a page: the title names the screen again
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener(INST_BADGES_EVENT, this.#onBadges);
    this.removeEventListener(INST_TERMS_EVENT, this.#onTerms);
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
    const before = this.#focusBefore;
    this.#focusBefore = null;
    if (s.key === this.#shown) {
      if (this.#hash !== this.#shownHash) this.#afterQuery(before);
      this.#shownHash = this.#hash;
      return;
    }
    const first = this.#shown === '';
    this.#shown = s.key;
    this.#shownHash = this.#hash;
    this.#title(s.def);
    // the area's first screen: the focus stays where the person left it (the tab, the page); the title still follows
    this.#focusWhenReady(s, !first);
  }

  /**
   * the same screen for a new query (?tab=outcomes, ?whose=all): the focus stays where it was when that element is still
   * there (the move took it away), else it goes to the screen's heading, as after a move; never away from the person's
   * own choice (S3R3-17)
   */
  #afterQuery(before: HTMLElement | null): void {
    void this.updateComplete.then(() => {
      if (!this.#focusFree() || this.#deepFocus()) return;
      if (before?.isConnected) before.focus();
      else this.#focusHeading();
    });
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

  /**
   * the focus is nowhere of the person's choosing: lost with the last page, on the area's own frame, or on the app's
   * frame that moved here (a space's section is a tab of the frame, the switcher and More are its lists: docs/adr/073)
   */
  #focusFree(): boolean {
    const a = this.ownerDocument.activeElement;
    if (!a || a === this.ownerDocument.body || a === this.ownerDocument.documentElement) return true;
    if (a.closest('.ns-tabs, .ns-pop, #ns-space')) return true;
    return this.contains(a) && !a.closest('.ia-outlet input, .ia-outlet select, .ia-outlet textarea, .ia-outlet [contenteditable]');
  }

  #focusHeading(h = this.querySelector<HTMLElement>('.ia-outlet h1')): void {
    if (!h) return;
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
    // phase-4 review S3-30: the ring shows only when the move came from the keyboard (a screen reader still hears the
    // heading); after a pointer, a link or the address bar the heading takes the focus quietly
    h.classList.toggle('ia-quiet', !keyboardLast);
    h.addEventListener(
      'blur',
      () => {
        h.classList.remove('ia-quiet');
      },
      { once: true },
    );
    h.focus();
  }

  /** a screen saved the institution's words (Edit Ontology terms): read them again */
  #onTerms = (): void => {
    this.#terms.clear();
    this.#told = '';
    this.requestUpdate();
    this.#redrawScreen();
  };

  /** the open screen draws again (its words changed: the institution's own words arrived or were saved) */
  #redrawScreen(): void {
    (this.#screen?.el as (Mounted & { requestUpdate?: () => void }) | undefined)?.requestUpdate?.();
  }

  /** the institution's own words of a tenant (read once per person and tenant; until then and on a failure: none) */
  #own(tenant: InstTenant): readonly TermOverride[] {
    const d = this.deps;
    const k = (d?.person ?? '') + '|' + tenant.id;
    const got = this.#terms.get(k);
    if (got === 'asking') return [];
    if (got) return got;
    if (!d?.ops) return [];
    this.#terms.set(k, 'asking');
    d.ops.orgGetSettings({ tenantId: tenant.id }).then(
      r => {
        this.#terms.set(k, r.terms);
        if (r.terms.length) {
          this.requestUpdate();
          this.#redrawScreen();
        }
      },
      () => {
        this.#terms.set(k, []); // the kind's words
      },
    );
    return [];
  }

  /** a term's word in a tenant: its own, else its kind's (docs/adr/073 §Words) */
  term(term: string, tenant: InstTenant | null = this.tenant): string {
    return termWord(this.i18n, term, tenant?.kind, this.i18n.locale(), tenant ? this.#own(tenant) : []);
  }

  /** a section's name in a tenant */
  sectionName(def: SectionDef, tenant: InstTenant): string {
    return 'term' in def.label ? this.term(def.label.term, tenant) : this.t(def.label.key);
  }

  /** tells the door the space now shown (its tabs with their badges), once per change */
  #report(
    ctx: InstContext,
    tenants: readonly InstTenant[],
    sections: readonly SpaceSection[],
    cur: SpaceSection | undefined,
    count: (items: readonly InstScreenDef[]) => number,
  ): void {
    const d = this.deps,
      kind = spaceKindOf(ctx.tenant);
    // the kind of space and its open section, for the gates' checks (phase-4 review S3-10)
    if (kind) this.dataset['space'] = kind;
    this.dataset['section'] = cur ? 'inst:' + cur.def.key : '';
    if (!d?.space || !kind) return;
    const reg = d.registry;
    const all = (x: SpaceSection): readonly InstScreenDef[] => (x.subs.length ? x.subs : [x.first]);
    const space: AreaSpace = {
      tenantId: ctx.tenant.id,
      name: ctx.tenant.name,
      kind,
      role: ctx.tenant.roles.map(r => this.t('inst.role.' + r)).join(', '),
      tabs: sections.map(x => {
        const label = this.sectionName(x.def, ctx.tenant);
        const n = count(all(x));
        return {
          key: 'inst:' + x.def.key,
          href: reg.href(x.first.id),
          icon: x.def.icon,
          label,
          ...(x.def.short ? { short: this.t(x.def.short) } : {}),
          title: label,
          ...(n ? { badge: n } : {}),
        };
      }),
      tab: cur ? 'inst:' + cur.def.key : null,
      tenants,
    };
    // told again on every move, even inside one section: the door guessed the section from the address before the
    // area drew, and only this answer corrects a wrong guess (S3-01)
    const key = JSON.stringify(space) + '|' + this.hash;
    if (key === this.#told) return;
    this.#told = key;
    queueMicrotask(() => d.space?.(space));
  }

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
      this.#shows.clear();
      this.#setupDone.clear();
      this.#terms.clear();
      this.#told = '';
      this.#badges = new Map();
      this.#badgeKey = '';
      this.#screen = null;
      this.#shown = ''; // another account: its first screen keeps the focus where it is
      void this.reload();
    }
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
    const piece = def.piece ?? def.area;
    const st = this.#areas.get(piece);
    if (st?.kind === 'error')
      return instError(this.i18n, st.error, () => {
        this.#areas.delete(piece);
        this.requestUpdate();
      });
    if (!st) {
      this.#areas.set(piece, { kind: 'loading' });
      deps.loadArea(piece).then(
        els => {
          for (const [tag, el] of Object.entries(els)) if (!reg.get(tag)) reg.define(tag, el);
          this.#areas.delete(piece);
          this.requestUpdate();
        },
        (error: unknown) => {
          this.#areas.set(piece, { kind: 'error', error });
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
      el.parts = this.#todayParts(ctx);
    }
    return el;
  }

  /**
   * the features' parts of Today the person may see (screens marked `today`, docs/adr/073 §Today): each its screen's
   * element with Today's context, once its area's piece is there (a part whose piece is loading or failed waits, quietly)
   */
  #todayParts(ctx: InstContext): readonly Mounted[] {
    const reg = this.deps?.registry;
    if (!reg) return [];
    const defs = reg.screens.filter(s => s.today && opens(s, ctx.tenant) && this.#ready(s) === true);
    const key = JSON.stringify([defs.map(s => s.id), ctx.tenant.id, ctx.person]);
    if (this.#parts?.key !== key) {
      this.#parts = {
        key,
        els: defs.map(s => {
          const el: Mounted = this.ownerDocument.createElement(s.tag);
          el.dataset['place'] = 'today';
          el.ctx = ctx;
          return el;
        }),
      };
    }
    return this.#parts.els;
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
      ...(m ? { title: m.screen.title, screen: m.screen.id } : {}),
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
      term: t => this.term(t, tenant),
    };
  }

  /**
   * the nav of a one-tutor practice (kind `tutor`, R2-S3-14): its assignments, exams and grades are shown once it has a class
   * (class.list_spaces answers one), and its classes to a learner or a guardian only then; the tutor always sees Classes,
   * where a group's first class is made. Until the answer is in, those entries wait; a failed read shows them all.
   * Phase 4: the homework load (area "load") is shown with the assignments.
   */
  #visible(ctx: InstContext, entries: readonly InstScreenDef[], here?: string): readonly InstScreenDef[] {
    return this.#asked(ctx, this.#practice(ctx, this.#setup(ctx, entries, here)), here);
  }

  /** the entries whose own ask (InstScreenDef.shows) answered true, or that have none; the one open now stays */
  #asked(ctx: InstContext, entries: readonly InstScreenDef[], here?: string): readonly InstScreenDef[] {
    return entries.filter(e => {
      if (!e.shows || e.id === here) return true;
      const k = ctx.person + '|' + ctx.tenant.id + '|' + e.id;
      const v = this.#shows.get(k);
      if (v === undefined) {
        this.#shows.set(k, 'asking');
        e.shows(ctx).then(
          yes => {
            this.#shows.set(k, yes);
            if (yes) this.requestUpdate();
          },
          () => {
            this.#shows.set(k, false);
          },
        );
      }
      return v === true;
    });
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
    // a learner's course screens (their timetable, phase 4) are of classes too
    return entries.filter(
      e =>
        !(
          e.area === 'assign' ||
          e.area === 'load' ||
          e.area === 'exam' ||
          e.area === 'grades' ||
          ((e.area === 'class' || e.area === 'course') && !staff)
        ),
    );
  }

  /** no membership yet: the invitation's code field (the way in) */
  #none(d: InstAreaDeps): TemplateResult {
    const join = d.registry.get('class.join');
    // or their own tutoring practice (docs/adr/107)
    const start = d.registry.get('admin.start');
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
    }
    ${
      start
        ? html`<div class="ia-card ia-join">
            <p>${this.t('inst.state.teach')}</p>
            <div class="ia-actions">
              <a class="ia-btn" href=${d.registry.href(start.id)}>${icon('school')}<span>${this.t('inst.state.teachGo')}</span></a>
            </div>
          </div>`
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
    // the badged entries are part of the key: an area piece that arrives later (or an entry shown once its data is in)
    // brings its own badge, which a key of tenant and person alone never asked for
    const badged = entries.filter(e => e.nav?.badge).map(e => e.id);
    const badgeKey = tenant.id + '|' + person + '|' + badged.join(',');
    if (badgeKey !== this.#badgeKey && badged.length) {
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
    // the space (docs/adr/073): its sections are the frame's tabs (handed to the door), the current one's screens the sub-tabs
    const sections = spaceSections(reg, tenant, entries);
    const kind = spaceKindOf(tenant);
    const at = kind ? sectionOf(reg, kind, open ?? here, tenant.roles) : undefined;
    const cur = sections.find(x => x.def === at);
    this.#report(ctx, L.tenants, sections, cur, count);
    const subAt = cur ? (navOf(reg, cur.subs, open) ?? cur.subs.find(x => x === open)) : null;
    // a section with groups of sub-tabs (Organisation: Setup · People · Programmes · Graduation, docs/adr/103; a learner's
    // Grades, review 1 S2-16): a picker of the group, then its sub-tabs only
    const groups = cur?.def.groups;
    const groupFrom = subAt ?? cur?.subs[0];
    const groupAt = groups && groupFrom ? groupOf(groups, groupFrom) : undefined;
    const shown = cur && groups ? cur.subs.filter(e => groupOf(groups, e) === groupAt) : (cur?.subs ?? []);
    const groupPick = groups
      ? html`<label class="ia-vh" for="ia-subgroup">${this.t('inst.space.group.pick')}</label
          ><select
            id="ia-subgroup"
            class="ia-subgroup"
            @change=${(e: Event) => {
              const g = groups.find(x => x.key === (e.target as HTMLSelectElement).value);
              const to = g ? cur.subs.find(x => groupOf(groups, x) === g) : undefined;
              if (to) ctx.go(reg.href(to.id));
            }}
          >
            ${groups
              .filter(g => cur.subs.some(x => groupOf(groups, x) === g))
              .map(g => html`<option value=${g.key} ?selected=${g === groupAt}>${this.t(g.label)}</option>`)}
          </select>`
      : nothing;
    // the sub-tabs' names in the institution's own words ("Homerooms", phase-4 review round 2 S3-R2-09)
    const named = instWords(this.i18n, ctx);
    // phase-4 review round 2 S3-R2-11: a phone has one picker of every page of the section, in its groups (one row), in
    // place of the group's picker and its links (three rows at 390 px)
    const pagePick = groups
      ? html`<label class="ia-vh" for="ia-subpick">${this.t('inst.space.group.page')}</label
          ><select
            id="ia-subpick"
            class="ia-subgroup ia-subpick"
            @change=${(e: Event) => {
              const to = cur.subs.find(x => x.id === (e.target as HTMLSelectElement).value);
              if (to) ctx.go(reg.href(to.id));
            }}
          >
            ${groups
              .filter(g => cur.subs.some(x => groupOf(groups, x) === g))
              .map(
                g =>
                  html`<optgroup label=${this.t(g.label)}>
                    ${cur.subs
                      .filter(x => groupOf(groups, x) === g)
                      .map(
                        e =>
                          html`<option value=${e.id} ?selected=${e === subAt}>
                            ${this.t(e.nav?.tab ?? e.nav?.label ?? e.title, named)}
                          </option>`,
                      )}
                  </optgroup>`,
              )}
          </select>`
      : nothing;
    const sub =
      cur && cur.subs.length > 1
        ? html`<nav
            class=${'ia-sub' + (groups ? ' ia-subgrouped' : '') + (cur.def.tabs && cur.subs.every(e => cur.def.tabs?.[e.id]) ? ' ia-subtabs' : '')}
            aria-label=${this.sectionName(cur.def, tenant)}
          >
            ${groupPick}${pagePick}
            <ul>
              ${shown.map(e => {
                const tab = cur.def.tabs?.[e.id];
                const full = this.t(e.nav?.tab ?? e.nav?.label ?? e.title, named);
                const short = tab?.short ? this.t(tab.short, named) : '';
                // a phone: the icon over the short name; the full name stays the link's name (S3R3-13). A short name that
                // is not a word of the full one («Практика» for «Тренировка») is said too: what is seen is in the name
                // (WCAG 2.5.3 Label in Name)
                const shortSaid = !!short && !full.toLocaleLowerCase().includes(short.toLocaleLowerCase());
                return html`<li>
                  <a href=${reg.href(e.id)} aria-current=${e === subAt ? 'page' : nothing} data-screen=${e.id}
                    >${tab ? html`<span class="ia-subico" aria-hidden="true">${icon(tab.icon)}</span>` : nothing}<span
                      class=${short ? 'ia-subfull' : 'ia-subname'}
                      >${full}</span
                    >${short ? html`<span class="ia-subshort" aria-hidden=${shortSaid ? nothing : 'true'}>${shortSaid ? ' ' : ''}${short}</span>` : nothing}${badge([e])}</a
                  >
                </li>`;
              })}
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
      html`${skip} ${this.#origin()} ${sub}${flash}${lost}
        <div class="ia-outlet">${body}</div>`,
    );
  }

  /** "From Moodle · grades go back there · Back to Moodle" (review 1 S2-12); "From Moodle" alone when grades do not */
  #origin(): TemplateResult | typeof nothing {
    const o = this.origin;
    if (!o) return nothing;
    const lms = o.lms;
    return html`<p class="ia-row ia-muted ia-origin" role="note">
      <span class="ia-ico" aria-hidden="true">${icon('share')}</span
      ><span
        >${
          lms
            ? this.t(o.grades ? 'inst.lti.from.line' : 'inst.lti.from.lineOnly', { lms })
            : this.t(o.grades ? 'inst.lti.from.lineAny' : 'inst.lti.from.lineAnyOnly')
        }</span
      ><a href=${o.url} target="_top" rel="noopener">${lms ? this.t('inst.lti.from.back', { lms }) : this.t('inst.lti.from.backAny')}</a>
    </p>`;
  }
}

/** the learning platform a tab came from: its product's name ('' when unknown), the address back, grades sent back */
export interface InstOrigin {
  readonly lms: string;
  readonly url: string;
  readonly grades: boolean;
}
