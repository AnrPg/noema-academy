/**
 * Help on the open subject's pages: the ⓘ tooltips, the setup guides (in a modal box, or inside a page) and the first
 * sessions' setup banner. The guides' words and the banner's rows are the domain's (domain/guides.ts).
 */
import { fmt } from '../../study/ui/text.ts';
import {
  GUIDE_DEF,
  guideOf,
  isGuide,
  linkify,
  SETUP_SESSIONS,
  setupItems,
  type Guide,
  type GuideId,
  type SetupStatus,
} from '../domain/guides.ts';
import { $$, h } from './dom.ts';
import type { MessageParams } from '../../../ports/i18n.ts';

export interface HelpDeps {
  readonly t: (key: string, params?: MessageParams) => string;
  readonly modal: (build: (box: HTMLElement, close: () => void) => void) => () => void;
  /** the site's address ('' when it has none) and the open account */
  readonly site: string;
  readonly account: string;
  /** what is set up now */
  readonly status: () => SetupStatus;
  /** how many sessions this profile has had */
  readonly sessions: () => number;
  /** puts keys into the account's settings (a reminder dismissed) */
  readonly putAccountSettings: (patch: Readonly<Record<string, unknown>>) => void;
  /** opens a tab of the account's pages ('backup', 'help') */
  readonly openAccountMenu: (tab: string) => void;
  /** draws the page again */
  readonly redraw: () => void;
  readonly now: () => number;
}

export interface Help {
  /** a small ⓘ that shows an explanation on hover / focus / tap (within: inside another control, see below) */
  readonly tip: (text: string, o?: { readonly within?: boolean }) => HTMLElement;
  /** every guide by id, in the UI language ({ icon, title, who, steps, notes }) */
  readonly GUIDES: Readonly<Record<string, Guide | undefined>>;
  readonly guideBody: (id: string, o?: { readonly compact?: boolean }) => HTMLElement;
  readonly openGuide: (id: string) => void;
  readonly guideBtn: (id: string, label?: string) => HTMLElement;
  /** the warning banner of the first sessions (null when everything is set up or dismissed) */
  readonly setupBanner: () => HTMLElement | null;
  /** a tap anywhere closes the open tooltips → stop */
  readonly closeTipsOnClick: () => () => void;
}

export function createHelp(d: HelpDeps): Help {
  let tipN = 0;
  const guide = (id: GuideId): Guide => guideOf(id, d.t, { site: d.site, account: d.account });
  // its keys are the guides' (Object.entries lists every guide), each read in the UI language at that moment
  const GUIDES = new Proxy({ ...GUIDE_DEF } as unknown as Readonly<Record<string, Guide | undefined>>, {
    get: (_o, id) => (isGuide(id) ? guide(id) : undefined),
  });
  /** Inside another control (a section's summary: { within: true }) the tip is no control of its own (no control within a
      control): a tap still shows it, and the control it sits in is described by it and shows it while focused
      (src/ui/styles/help.css) — the caller sets that control's aria-describedby to t.dataset.box. */
  function tip(text: string, { within = false } = {}): HTMLElement {
    const box = h('span', { class: 'htipbox', html: fmt(text), id: 'htip-' + String(++tipN) });
    const toggle = (e: Event): void => {
      e.stopPropagation();
      e.preventDefault();
      t.classList.toggle('show');
    };
    const t = within
      ? h('span', { class: 'htip', 'aria-hidden': 'true', 'data-box': box.id, onclick: toggle }, 'i', box)
      : h(
          'span',
          {
            class: 'htip',
            tabindex: '0',
            role: 'button',
            'aria-label': d.t('engine.help.moreInfo'),
            'aria-describedby': box.id,
            onclick: toggle,
          },
          'i',
          box,
        );
    return t;
  }
  function guideBody(id: string, { compact = false } = {}): HTMLElement {
    if (!isGuide(id)) return h('div');
    const g = guide(id);
    return h(
      'div',
      { class: 'guide' },
      compact ? null : h('div', { class: 'tiny' }, '👤 ' + g.who),
      h('ol', { class: 'gsteps' }, ...g.steps.map(s => h('li', { html: linkify(fmt(s)) }))),
      g.notes ? h('div', { class: 'gnotes' }, ...g.notes.map(n => h('div', { html: '💡 ' + linkify(fmt(n)) }))) : null,
    );
  }
  function openGuide(id: string): void {
    if (!isGuide(id)) return;
    const g = guide(id);
    d.modal((b, close) => {
      b.append(
        h(
          'div',
          { class: 'row' },
          h('h2', { class: 'grow' }, `${g.icon} ${g.title}`),
          h('button', { class: 'iconbtn', onclick: close }, '✕'),
        ),
        guideBody(id),
      );
    });
  }
  const guideBtn = (id: string, label?: string): HTMLElement =>
    h(
      'button',
      {
        class: 'btn small ghost',
        onclick: () => {
          openGuide(id);
        },
      },
      label || `${GUIDES[id]?.icon ?? ''} ` + d.t('engine.help.how'),
    );
  function setupBanner(): HTMLElement | null {
    const sessions = d.sessions();
    const items = setupItems(d.status(), sessions);
    if (!items.length) return null;
    const box = h('div', { class: 'setupbar' });
    for (const k of items) {
      const text = k === 'gemini' ? '🔑 ' + d.t('engine.setup.gemini') : '💾 ' + d.t('engine.setup.backup');
      box.append(
        h(
          'div',
          { class: 'setuprow' },
          h('span', { class: 'grow' }, text),
          h(
            'button',
            {
              class: 'btn small primary',
              onclick: () => {
                if (k === 'gemini') openGuide('gemini');
                else d.openAccountMenu('backup');
              },
            },
            d.t('engine.setup.setUp'),
          ),
          h(
            'button',
            {
              class: 'iconbtn',
              title: d.t('engine.setup.dismiss'),
              onclick: () => {
                const dismissed = { ...d.status().dismissed, [k]: d.now() };
                d.putAccountSettings({ dismissedSetup: dismissed });
                d.redraw();
              },
            },
            '✕',
          ),
        ),
      );
    }
    box.append(
      h(
        'div',
        { class: 'tiny', style: { marginTop: '4px' } },
        d.t('engine.setup.optional', { n: sessions, of: SETUP_SESSIONS }) + ' · ',
        h(
          'button',
          {
            class: 'linkish tiny',
            onclick: () => {
              d.openAccountMenu('help');
            },
          },
          d.t('engine.setup.allGuides'),
        ),
      ),
    );
    return box;
  }
  return {
    tip,
    GUIDES,
    guideBody,
    openGuide,
    guideBtn,
    setupBanner,
    closeTipsOnClick() {
      const close = (): void => {
        for (const t of $$('.htip.show')) t.classList.remove('show');
      };
      document.addEventListener('click', close);
      return () => {
        document.removeEventListener('click', close);
      };
    },
  };
}
