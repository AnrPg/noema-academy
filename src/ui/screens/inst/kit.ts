/**
 * The shared kit of the institutions area (docs/adr/053, docs/handoff/ui2-screens.md §Kit): what every screen of UI-2 uses
 * so they look and behave alike —
 *
 *   InstScreen            the base class of a screen: a NoemaScreen (light DOM) with `ctx` (registry.ts InstContext)
 *   InstLoad              a controller that loads a screen's data from `ctx` (again when the tenant changes) and draws
 *                         its state: loading, error (translated, with Try again), empty, ready
 *   instLoading / instError / instEmpty   the three states as templates, for a part of a screen
 *   errorText(i18n, e)    an error's words in the interface language (inst.err.<code>, then err.<code>, then a general text)
 *   adoptInstCss(doc, name, css)   a screen's own stylesheet, adopted once (every rule under its own class)
 *   INST_CSS              the area's common classes: .ia-page, .ia-head, .ia-row, .ia-list, .ia-item, .ia-card, .ia-pill,
 *                         .ia-muted, .ia-state, .ia-actions, .ia-btn (pale, tokens only, wrapping, nothing wider than 320 px)
 */
import { css, html, nothing, type CSSResult, type ReactiveController, type TemplateResult } from 'lit';
import type { I18n } from '../../../ports/i18n.ts';
import { icon } from '../../kit/icons.ts';
import { NoemaScreen } from '../screen.ts';
import type { InstContext } from './registry.ts';

const ADOPTED = new WeakMap<Document, Set<string>>();

/** Adds stylesheets to the document once (by name): a screen in the light DOM is styled by the page. */
export function adoptInstCss(doc: Document, name: string, ...sheets: CSSResult[]): void {
  let done = ADOPTED.get(doc);
  if (!done) ADOPTED.set(doc, (done = new Set()));
  if (done.has(name)) return;
  done.add(name);
  const made = sheets.map(s => s.styleSheet).filter((s): s is CSSStyleSheet => !!s);
  if (made.length === sheets.length && 'adoptedStyleSheets' in doc) {
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, ...made];
    return;
  }
  const el = doc.createElement('style'); // a DOM without constructable stylesheets (a test's)
  el.dataset['inst'] = name;
  el.textContent = sheets.map(s => s.cssText).join('\n');
  doc.head.append(el);
}

/** The words of an error: the area's own text for a server code, the app's err.<code>, else a general one. Never the server's English. */
export function errorText(i18n: I18n, e: unknown): string {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: unknown }) : {};
  if (typeof o.code === 'string') {
    const params = typeof o.params === 'object' && o.params !== null ? (o.params as Record<string, string | number>) : {};
    if (i18n.has('inst.err.' + o.code)) return i18n.t('inst.err.' + o.code, params);
    if (i18n.has('err.' + o.code)) return i18n.err(e);
  }
  return i18n.t('inst.err.other');
}

export const instLoading = (t: I18n['t']): TemplateResult =>
  html`<div class="ia-state ia-loading" role="status" aria-live="polite">
    <span class="ia-spin" aria-hidden="true"></span>${t('inst.state.loading')}
  </div>`;

export const instError = (i18n: I18n, e: unknown, retry?: () => void): TemplateResult =>
  html`<div class="ia-state ia-error" role="alert">
    <span class="ia-ico" aria-hidden="true">${icon('alert')}</span>
    <p>${errorText(i18n, e)}</p>
    ${
      retry
        ? html`<button type="button" class="ia-btn" @click=${retry}>
            ${icon('regenerate')}<span>${i18n.t('inst.state.retry')}</span>
          </button>`
        : nothing
    }
  </div>`;

export const instEmpty = (text: string, action?: { readonly label: string; readonly run: () => void }): TemplateResult =>
  html`<div class="ia-state ia-empty">
    <p>${text}</p>
    ${action ? html`<button type="button" class="ia-btn" @click=${action.run}>${action.label}</button>` : nothing}
  </div>`;

/** The base of every screen of the area: light DOM, styled by INST_CSS and the screen's own sheet. */
export class InstScreen extends NoemaScreen {
  static override properties = { ctx: { attribute: false } };
  declare ctx: InstContext | null;

  constructor() {
    super();
    this.ctx = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst', INST_CSS);
  }
}

type LoadState<T> =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly value: T }
  | { readonly kind: 'error'; readonly error: unknown };

/**
 * A screen's data: `new InstLoad(this, ctx => ctx.ops.reportGetPendingWork({ tenantId: ctx.tenant.id }))`; it loads when
 * `ctx` arrives or changes (another tenant), `reload()` loads again, `render(ready, empty?)` draws the state.
 */
export class InstLoad<T> implements ReactiveController {
  #host: InstScreen;
  #fn: (ctx: InstContext) => Promise<T>;
  #for: InstContext | null = null;
  #run = 0;
  state: LoadState<T> = { kind: 'idle' };

  constructor(host: InstScreen, fn: (ctx: InstContext) => Promise<T>) {
    this.#host = host;
    this.#fn = fn;
    host.addController(this);
  }

  hostUpdate(): void {
    const ctx = this.#host.ctx;
    if (ctx && ctx !== this.#for) {
      this.#for = ctx;
      void this.reload();
    }
  }

  get value(): T | undefined {
    return this.state.kind === 'ready' ? this.state.value : undefined;
  }

  async reload(): Promise<void> {
    const ctx = this.#host.ctx;
    if (!ctx) return;
    const run = ++this.#run;
    this.state = { kind: 'loading' };
    this.#host.requestUpdate();
    try {
      const value = await this.#fn(ctx);
      if (run === this.#run) this.state = { kind: 'ready', value };
    } catch (error) {
      if (run === this.#run) this.state = { kind: 'error', error };
    }
    this.#host.requestUpdate();
  }

  /** loading / error with Try again / empty (when `empty` says so) / ready */
  render(
    i18n: I18n,
    ready: (value: T) => TemplateResult,
    empty?: { readonly when: (value: T) => boolean; readonly text: string },
  ): TemplateResult {
    const s = this.state;
    if (s.kind === 'error')
      return instError(i18n, s.error, () => {
        void this.reload();
      });
    if (s.kind !== 'ready') return instLoading((k, p) => i18n.t(k, p));
    if (empty?.when(s.value)) return instEmpty(empty.text);
    return ready(s.value);
  }
}

/** The area's common classes (tokens of engine/tokens.css with fallbacks; logical properties; everything wraps). */
export const INST_CSS = css`
  .ia-page {
    --ia-ink: var(--ink, #1f2330);
    --ia-ink2: var(--ink2, #5b6172);
    --ia-line: var(--line, #ebe7dd);
    --ia-paper: var(--paper, var(--card, #ffffff));
    --ia-soft: var(--acc-soft, var(--c-bg, #efebff));
    --ia-acc: var(--acc-text, var(--c-ink, #4b2fc4));
    display: grid;
    gap: 14px;
    min-width: 0;
    max-width: 920px;
    margin-inline: auto;
    color: var(--ia-ink);
    overflow-wrap: anywhere;
  }
  .ia-page *,
  .ia-page *::before,
  .ia-page *::after {
    box-sizing: border-box;
  }
  .ia-page h1,
  .ia-page h2,
  .ia-page h3,
  .ia-page p {
    margin: 0;
  }
  .ia-page h1 {
    font-size: 1.25rem;
  }
  .ia-page h2 {
    font-size: 1.05rem;
  }
  .ia-head,
  .ia-row,
  .ia-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .ia-head {
    justify-content: space-between;
  }
  .ia-muted {
    color: var(--ia-ink2);
    font-size: 0.9rem;
  }
  .ia-list {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-item,
  .ia-card {
    display: grid;
    gap: 4px;
    min-width: 0;
    padding: 12px 14px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    text-decoration: none;
  }
  a.ia-item:hover,
  a.ia-item:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-pill {
    display: inline-block;
    padding: 2px 9px;
    border-radius: 999px;
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-size: 0.8rem;
  }
  .ia-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 6px 14px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    cursor: pointer;
  }
  .ia-btn:focus-visible,
  .ia-item:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-btn svg.i,
  .ia-ico svg.i {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: var(--cap, round);
    stroke-linejoin: round;
  }
  .ia-state {
    display: grid;
    justify-items: center;
    gap: 10px;
    padding: 28px 12px;
    color: var(--ia-ink2);
    text-align: center;
  }
  .ia-spin {
    width: 22px;
    height: 22px;
    border: 2px solid var(--ia-line);
    border-block-start-color: var(--ia-acc);
    border-radius: 50%;
    animation: ia-spin 0.9s linear infinite;
  }
  @keyframes ia-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ia-spin {
      animation: none;
    }
  }
`;
