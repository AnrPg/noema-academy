/**
 * The frame every screen lives in (docs/UI_MAP.md): on phones a top bar and bottom tabs that slide away while scrolling down
 * and come back on a scroll up;
 * on wider screens a left rail with "Me" and ⚑ at its foot (on phones ⚑ is the first item of every page's ⋮). The top bar: ← back, where you are (crumbs), the page's own
 * actions and its ⋮, 🔎, 🔖 (when the art has its icon), 🔔 and Me. The character's still landscape behind, its face as the brand, the tutor's button
 * (with its name) in the corner.
 *
 * The parts the older screens fill themselves stay stable nodes the root hands over (`parts`): the page's actions, the
 * share bar, <main id="ns-main">, the effects layer and the overlay layer. What the frame shows is its `model`; what
 * the learner does with it goes out as events (shell-go, shell-back, shell-bell, shell-me, shell-find, shell-fab,
 * shell-report, shell-space, shell-more).
 *
 * Spaces (docs/adr/073): with two spaces or more (My learning, a staff workspace, a school space, Family…) the space's
 * name leads the top bar and opens the switcher (shell-space); on phones it stands where the crumbs stood. On phones a
 * space with more than five sections shows four and "More" (shell-more), which lists the rest; while one of the rest is
 * open, "More" shows that section's icon and name (still opening the list), so the bar says where the person is.
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { ShellElement } from './base.ts';

export interface FrameTab {
  readonly key: string;
  readonly href: string;
  /** a line icon's key, or text (文A) */
  readonly icon: string;
  readonly text?: boolean;
  readonly label: string;
  /** a shorter name shown in the narrow foot bar (phase-4 review S3-15); `label` stays the accessible name */
  readonly short?: string;
  readonly title: string;
  /** waiting there (people) */
  readonly badge?: number;
}
export interface FrameCrumb {
  readonly label: string;
  readonly href?: string | null;
}
export interface FrameModel {
  readonly tabs: readonly FrameTab[];
  readonly tab: string | null;
  readonly crumbs: readonly FrameCrumb[];
  readonly back: boolean;
  readonly me: { readonly emoji: string; readonly name: string };
  readonly bell: number;
  /** the sync dot on Me (cloud accounts): its state and words */
  readonly sync: { readonly state: 'ok' | 'busy' | 'err'; readonly title: string } | null;
  readonly reportDot: boolean;
  readonly report: boolean;
  readonly fab: boolean;
  readonly reading: boolean;
  /** a page for anyone (the public check of a credential): the app's name alone above it, no tabs, buttons or tutor */
  readonly open: boolean;
  /** the space a page is in, when the person has two or more (docs/adr/073); null: no switcher */
  readonly space?: { readonly name: string; readonly role: string } | null;
}
/** phones: at most this many tabs; more, and the last place is "More" */
export const PHONE_TABS = 5;
export interface FrameParts {
  readonly acts: HTMLElement;
  readonly share: HTMLElement;
  readonly main: HTMLElement;
  readonly fx: HTMLElement;
  readonly layer: HTMLElement;
  /** the 5-minute try's bar */
  readonly preview: HTMLElement;
}

export const EMPTY_FRAME: FrameModel = {
  tabs: [],
  tab: null,
  crumbs: [],
  back: false,
  me: { emoji: '?', name: '' },
  bell: 0,
  sync: null,
  reportDot: false,
  report: false,
  fab: true,
  reading: false,
  open: false,
  space: null,
};

/** what a tap on the tutor's place would reach on the page instead: a control (a field, a button, a link) */
const CONTROL =
  'input, textarea, select, button, a[href], label, summary, [contenteditable="true"], [role="button"], [role="tab"], [tabindex]:not([tabindex="-1"])';

/**
 * the tutor's button, where it stands untucked (offsetLeft/Top ignore its transform), lies over a control of the page:
 * probed at its corners, edges and centre
 */
function overControl(fab: HTMLElement): boolean {
  const main = document.getElementById('ns-main');
  const w = fab.offsetWidth,
    h = fab.offsetHeight;
  if (!main || !w || !h) return false;
  const x0 = fab.offsetLeft,
    y0 = fab.offsetTop;
  for (const fx of [0.1, 0.5, 0.9])
    for (const fy of [0.1, 0.5, 0.9])
      for (const e of document.elementsFromPoint(x0 + w * fx, y0 + h * fy)) if (main.contains(e) && e.closest(CONTROL)) return true;
  return false;
}

/** the width from which the frame is a rail (src/ui/screens/shell/css/frame.css) */
export const RAIL_PX = 760;

export class NoemaShellFrame extends ShellElement {
  static override properties = { ...ShellElement.properties, model: { attribute: false }, parts: { attribute: false } };
  declare model: FrameModel;
  declare parts: FrameParts | undefined;
  #lastY = 0;
  #upRun = 0;
  #shownAt = 0;
  #onScroll = (): void => {
    this.#scrolled();
    this.#tuckSoon();
  };
  #tuckFrame = 0;
  #watch: MutationObserver | null = null;
  /** the tutor's place is checked once per frame at most (a scroll, a resize, the page drawn again) */
  #tuckSoon = (): void => {
    if (this.#tuckFrame) return;
    this.#tuckFrame = requestAnimationFrame(() => {
      this.#tuckFrame = 0;
      this.#tuck();
    });
  };

  constructor() {
    super();
    this.model = EMPTY_FRAME;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    addEventListener('scroll', this.#onScroll, { passive: true });
    addEventListener('resize', this.#tuckSoon, { passive: true });
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    removeEventListener('scroll', this.#onScroll);
    removeEventListener('resize', this.#tuckSoon);
    this.#watch?.disconnect();
    this.#watch = null;
    cancelAnimationFrame(this.#tuckFrame);
    this.#tuckFrame = 0;
  }
  /**
   * phones, on a space's page (forms and lists): the tutor in the corner tucks to the screen's edge, a strip of its face
   * that covers no control, while its place would sit over a field, a button or a link of the page; it comes back once
   * its corner is clear (phase-3 review S3R3-15: it took the taps of the editor's Text field)
   */
  #tuck(): void {
    const fab = this.querySelector<HTMLElement>('#ns-fab');
    if (!fab) return;
    const on = innerWidth < RAIL_PX && !fab.hidden && !!document.querySelector('noema-inst-area') && overControl(fab);
    fab.classList.toggle('ns-tuck', on);
  }
  /** the top bar (shown again whenever the page changes) */
  get top(): HTMLElement | null {
    return this.querySelector('#ns-top');
  }
  showTop(): void {
    this.#bars(true);
  }
  /** phones: the top bar and the tabs slide away while scrolling down and come back on any small scroll up */
  #scrolled(): void {
    const top = this.top;
    if (!top || innerWidth >= RAIL_PX) {
      this.#bars(true);
      return;
    }
    const y = scrollY,
      d = y - this.#lastY;
    this.#lastY = y;
    if (d > 4 && y > 80) {
      this.#upRun = 0;
      this.#bars(false);
    } else if (d < 0) {
      this.#upRun -= d;
      if (this.#upRun > 12 && top.classList.contains('hide')) {
        this.#bars(true);
        this.#shownAt = Date.now();
      }
    }
    if (y < 10) this.#bars(true);
  }
  #bars(show: boolean): void {
    this.top?.classList.toggle('hide', !show);
    document.body.classList.toggle('ns-barshid', !show);
  }
  /** a tap on the bar just as it came back is not a tap on what it covers */
  #guard = (e: Event): void => {
    if (Date.now() - this.#shownAt < 300) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const main = document.getElementById('ns-main');
    if (main && !this.#watch) {
      // the page drawn again (a tab, a list read, a field added) may put a control under the tutor
      this.#watch = new MutationObserver(this.#tuckSoon);
      this.#watch.observe(main, { childList: true, subtree: true });
    }
    this.#tuckSoon();
    document.body.classList.toggle('ns-reading', this.model.reading);
    document.body.classList.toggle('ns-open', this.model.open);
    const tabs = this.querySelector<HTMLElement>('.ns-tabs');
    const n = this.model.tabs.length;
    tabs?.style.setProperty('--n', String(n > PHONE_TABS ? PHONE_TABS : n));
  }

  /** the art has this line icon (a button without its picture would be an empty 40-px gap in the top bar: S3R3-03) */
  #hasIcon(key: string): boolean {
    const svg = this.ctx?.art.svg(key) ?? '';
    return svg !== '' && !/<svg[^>]*>\s*<\/svg>/.test(svg);
  }

  #tabIcon(t: FrameTab): TemplateResult {
    return t.text ? html`<span class="ns-tx">${t.icon}</span>` : this.icon(t.icon);
  }

  /** a tab's name; a long one has a short form for the narrow foot bar (phase-4 review S3-15) */
  #lb(t: FrameTab): TemplateResult {
    // a name with a word of 13 letters or more (el "Θησαυροφυλάκιο") is set a little smaller in the rail, so the word
    // stays whole in its 96 px (phase-4 review round 2 S3-R2-02)
    const lb = /[^\s\u00ad-]{13,}/u.test(t.label) ? 'lb lb-long' : 'lb';
    return t.short && t.short !== t.label
      ? html`<span class=${lb}><span class="lb-full">${t.label}</span><span class="lb-short" aria-hidden="true">${t.short}</span></span>`
      : html`<span class=${lb}>${t.label}</span>`;
  }

  #tab(t: FrameTab, i: number): TemplateResult {
    const people = t.key === 'people';
    const n = t.badge ?? 0;
    return html`<button
      class=${
        'ns-tab' +
        (people ? ' bell ns-peoplebtn' : '') +
        (people && n ? ' has' : '') +
        (this.model.tab === t.key ? ' on' : '') +
        (this.model.tabs.length > PHONE_TABS && i >= PHONE_TABS - 1 ? ' ns-over' : '')
      }
      id=${people ? 'ns-people' : nothing}
      title=${t.title}
      aria-label=${people && n ? this.L('peopleN', { n }) : n ? this.L('tabN', { label: t.label, n }) : nothing}
      data-tab=${t.key}
      data-href=${t.href}
      @click=${() => this.emit('shell-go', t.href)}
    >
      <span class="i2">${this.#tabIcon(t)}</span>${this.#lb(t)}${
        people
          ? html`<span class="bellbadge" style=${n ? '' : 'display:none'}>${n || ''}</span>`
          : n
            ? html`<span class="bellbadge ns-tabbadge" aria-hidden="true">${n}</span>`
            : nothing
      }
    </button>`;
  }

  override render(): TemplateResult {
    const m = this.model,
      p = this.parts,
      ch = this.ctx?.character() ?? 'hedge',
      art = this.ctx?.art;
    const crumbs = m.crumbs.flatMap((c, i) => [
      i ? html`<span class="sep" aria-hidden="true">›</span>` : nothing,
      c.href ? html`<button @click=${() => this.emit('shell-go', c.href)}>${c.label}</button>` : html`<b>${c.label}</b>`,
    ]);
    const tutor = this.ctx?.tutorVars().tutor ?? '';
    const space = m.space;
    const over = m.tabs.length > PHONE_TABS;
    const overOn = over && m.tabs.slice(PHONE_TABS - 1).some(t => t.key === m.tab);
    // the section open under "More" takes its place, with its icon and name, so a phone shows where the person is
    const moreOn = overOn ? m.tabs.find(t => t.key === m.tab) : undefined;
    return html`
      <div class="ns-land" aria-hidden="true">${unsafeHTML(art?.land(ch) ?? '')}</div>
      ${p?.preview ?? nothing}
      <button class="ns-brand" aria-label=${this.L('today')} @click=${() => this.emit('shell-go', '#/')}>
        ${unsafeHTML(art?.mascot(ch) ?? '')}
      </button>
      <header class="ns-top" id="ns-top" @click=${this.#guard}>
        ${m.open ? html`<span class="ns-openname">Noema</span>` : nothing}
        <button class=${'ns-back' + (m.back ? ' on' : '')} aria-label=${this.L('back')} @click=${() => this.emit('shell-back')}>←</button>
        ${
          space
            ? html`<button
                class="ns-space"
                id="ns-space"
                title=${this.L('spaceSwitch')}
                aria-haspopup="menu"
                aria-expanded="false"
                @click=${(e: Event) => {
                  e.stopPropagation();
                  this.emit('shell-space', { anchor: e.currentTarget });
                }}
              >
                <b>${space.name}</b>${space.role ? html`<small>${space.role}</small>` : nothing}<span class="ns-spchev" aria-hidden="true"
                  >▾</span
                >
              </button>`
            : nothing
        }
        <nav class=${'ns-crumbs' + (space ? ' ns-inspace' : '')} aria-label=${this.L('where')}>${crumbs}</nav>
        ${p?.acts ?? nothing}
        <button
          class="ns-iconbtn ns-find"
          id="ns-find"
          title=${this.L('sr_search')}
          aria-label=${this.L('sr_search')}
          aria-keyshortcuts="/"
          @click=${() => this.emit('shell-find')}
        >
          ${this.icon('search')}
        </button>
        ${
          this.#hasIcon('bookmark')
            ? html`<button
                class="ns-iconbtn ns-bms"
                id="ns-bms"
                title=${this.L('bm_title')}
                aria-label=${this.L('bm_title')}
                @click=${() => this.emit('shell-go', '#/bookmarks')}
              >
                ${this.icon('bookmark')}
              </button>`
            : nothing
        }
        <button
          class=${'ns-iconbtn bell' + (m.bell ? ' has' : '')}
          id="bellbtn"
          title=${this.L('notifications')}
          aria-label=${m.bell ? this.L('notificationsN', { n: m.bell }) : this.L('notifications')}
          @click=${() => this.emit('shell-bell')}
        >
          ${this.icon('bell')}<span class="bellbadge" style=${m.bell ? '' : 'display:none'}>${m.bell || ''}</span>
        </button>
        <button
          class="ns-me acchip"
          id="ns-topme"
          title=${this.L('me')}
          aria-label=${this.L('meLong')}
          data-pop="1"
          aria-haspopup="menu"
          aria-expanded="false"
          @click=${(e: Event) => {
            e.stopPropagation();
            this.emit('shell-me', { anchor: e.currentTarget, rail: false });
          }}
        >
          <span class="ns-meemo">${m.me.emoji}</span>${
            m.sync ? html`<i class=${'syncdot ' + m.sync.state} id="syncdot" title=${m.sync.title}></i>` : nothing
          }
        </button>
      </header>
      ${p?.share ?? nothing}
      <nav class=${'ns-tabs' + (over ? ' ns-many' : '')} aria-label=${this.L('mainNav')}>
        ${m.tabs.map((t, i) => this.#tab(t, i))}${
          over
            ? html`<button
                class=${'ns-tab ns-moretab' + (overOn ? ' on' : '')}
                aria-haspopup="menu"
                aria-expanded="false"
                title=${this.L('moreTabs')}
                aria-label=${moreOn ? this.L('moreTabsOn', { label: moreOn.label }) : nothing}
                @click=${(e: Event) => {
                  e.stopPropagation();
                  this.emit('shell-more', { anchor: e.currentTarget, keys: m.tabs.slice(PHONE_TABS - 1).map(t => t.key) });
                }}
              >
                <span class="i2">${moreOn ? this.#tabIcon(moreOn) : this.icon('dots')}</span
                >${moreOn ? this.#lb(moreOn) : html`<span class="lb">${this.L('moreTabs')}</span>`}${
                  m.tabs.slice(PHONE_TABS - 1).some(t => (t.badge ?? 0) > 0) ? html`<i class="ns-dot" aria-hidden="true"></i>` : nothing
                }
              </button>`
            : nothing
        }
      </nav>
      <button
        class=${'ns-railme' + (m.tab === 'me' ? ' on' : '')}
        data-pop="1"
        aria-haspopup="menu"
        aria-expanded="false"
        @click=${(e: Event) => {
          e.stopPropagation();
          this.emit('shell-me', { anchor: e.currentTarget, rail: true });
        }}
      >
        <span class="ns-me"><span class="ns-meemo">${m.me.emoji}</span></span
        ><span class="ns-mename" title=${m.me.name}>${m.me.name || this.L('me')}</span>
      </button>
      ${
        m.report
          ? html`<button
              class=${'ns-railreport nr-skip' + (m.reportDot ? ' has-dot' : '')}
              id="ns-report"
              title=${this.t('report.buttonTip')}
              aria-label=${this.t('report.button')}
              @click=${(e: Event) => {
                e.stopPropagation();
                this.emit('shell-report');
              }}
            >
              ${this.icon('report')}<i class="ns-dot" aria-hidden="true"></i>
            </button>`
          : nothing
      }
      ${p?.main ?? nothing}
      <button
        class="ns-fab full"
        id="ns-fab"
        ?hidden=${!m.fab}
        aria-label=${this.L('askTutor')}
        title=${this.L('askTutor')}
        @click=${() => this.emit('shell-fab')}
      >
        <span class="ns-fabface breathe">${unsafeHTML(art?.mascot(ch) ?? '')}</span><span class="nm">${tutor}</span>
      </button>
      ${p?.fx ?? nothing} ${p?.layer ?? nothing}
    `;
  }
}
