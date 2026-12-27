/**
 * The shared kit of the institutions area (docs/adr/054, docs/handoff/ui2-screens.md §Kit): what every screen of UI-2 uses
 * so they look and behave alike —
 *
 *   InstScreen            the base class of a screen: a NoemaScreen (light DOM) with `ctx` (registry.ts InstContext)
 *   InstLoad              a controller that loads a screen's data from `ctx` (again when the tenant changes) and draws
 *                         its state: loading, error (translated, with Try again), empty, ready
 *   instLoading / instError / instEmpty   the three states as templates, for a part of a screen
 *   InstScreen.failedHead()   the screen's name as its h1, above a failed or not-found state that replaces the whole
 *                         screen, so the page keeps a heading that the area focuses after a move (S3R3-08)
 *   errorText(i18n, e)    an error's words in the interface language (inst.err.<code>, then err.<code>, then a general text)
 *   adoptInstCss(doc, name, css)   a screen's own stylesheet, adopted once (every rule under its own class)
 *   instPeople(ops, tenantId)   the names of a tenant's people (iam.get_people, by 50, kept) — InstContext.people
 *   personName(ctx, t, id)   a person's name for the screen: their name, "You", or "No name yet" — never an id
 *   InstCommand           a screen's commands: one idempotency key per action and input, a busy guard, the error's words
 *   INST_CSS              the area's common classes: .ia-page, .ia-head, .ia-row, .ia-list, .ia-item, .ia-card, .ia-pill,
 *                         .ia-muted, .ia-state, .ia-actions, .ia-btn (pale, tokens only, wrapping, nothing wider than 320 px)
 *   instTip(t, text)      an ⓘ button that shows a detail below it (aria-expanded), for the details of a succinct line
 *   instMenu(label, items)   a ⋮ button with a short menu of actions or links (Escape and leaving it close it)
 *   instViews(label, views, now, pick)   the views of one page as a row of toggles (docs/adr/103: the owner's chosen
 *                         letter is the default view, the others one press away); keptView / keepView remember the choice
 */
import { css, html, nothing, type CSSResult, type ReactiveController, type TemplateResult } from 'lit';
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import type { I18n } from '../../../ports/i18n.ts';
import { icon } from '../../kit/icons.ts';
import { NoemaScreen } from '../screen.ts';
import type { InstContext, InstPeople } from './registry.ts';
import type { Role } from '../../../contracts/tenancy.ts';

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

/** The words of an error: the area's own text for a refused input's rule, then for a server code, the app's err.<code>, else a general one. Never the server's English. */
export function errorText(i18n: I18n, e: unknown): string {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: unknown }) : {};
  if (typeof o.code === 'string') {
    const params = typeof o.params === 'object' && o.params !== null ? (o.params as Record<string, string | number>) : {};
    // a refused input names its rule (params.rule): the words of that rule first (inst.err.input.constraint.<rule>)
    const rule = o.code === 'input.constraint' && typeof params['rule'] === 'string' ? 'inst.err.input.constraint.' + params['rule'] : '';
    if (rule && i18n.has(rule)) return i18n.t(rule, params);
    // a refusal names its reason (params.reason): the words of that reason first (inst.err.auth.forbidden.<reason>)
    const reason = o.code === 'auth.forbidden' && typeof params['reason'] === 'string' ? 'inst.err.auth.forbidden.' + params['reason'] : '';
    if (reason && i18n.has(reason)) return i18n.t(reason, params);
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

  /**
   * the heading of a state that stands for the whole screen (it could not be read, or names nothing the person may open):
   * the screen's name from the registry, so a screen reader hears where it is and the area moves the focus there
   */
  protected failedHead(): TemplateResult {
    return html`<div class="ia-head"><h1 tabindex="-1">${this.t(this.ctx?.title ?? 'inst.state.notFoundTitle')}</h1></div>`;
  }

  /** the screen's I18n, for its helpers (InstCommand) */
  get words(): I18n {
    return this.i18n;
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
      if (run !== this.#run) return; // a newer load answers instead
      this.state = { kind: 'ready', value };
    } catch (error) {
      if (run !== this.#run) return;
      this.state = { kind: 'error', error };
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

/** how many ids one iam.get_people asks for: its input travels in the URL of a GET, ~2.3 KB at 50 UUIDs (R2-S3-02) */
export const PEOPLE_BATCH = 50;

/**
 * The names of a tenant's people: read by PEOPLE_BATCH (iam.get_people), kept for the area's life. A batch that fails is
 * remembered (`failed()`), told to `onFail` (the area shows "names could not be loaded · Try again") and asked again by
 * `retry()` or a later load.
 */
export function instPeople(ops: NoemaOpsClient, tenantId: string, onFail?: () => void): InstPeople {
  const names = new Map<string, string | null>();
  const pending = new Map<string, Promise<void>>();
  const failed = new Set<string>();
  const load = async (ids: readonly (string | null | undefined)[]): Promise<void> => {
    if (!tenantId) return;
    const all = [...new Set(ids.filter((x): x is string => !!x))];
    const waits = all.map(id => pending.get(id)).filter((p): p is Promise<void> => !!p);
    const want = all.filter(id => !names.has(id) && !pending.has(id));
    const lost = { now: false };
    for (let i = 0; i < want.length; i += PEOPLE_BATCH) {
      const part = want.slice(i, i + PEOPLE_BATCH);
      const p = ops
        .iamGetPeople({ tenantId, personIds: part })
        .then(
          r => {
            for (const id of part) {
              names.set(id, null);
              failed.delete(id);
            }
            for (const x of r.items) names.set(x.personId, x.displayName);
          },
          () => {
            for (const id of part) failed.add(id); // no names: kept as failed, asked again by retry() or a later load
            lost.now = true;
          },
        )
        .finally(() => {
          for (const id of part) pending.delete(id);
        });
      for (const id of part) pending.set(id, p);
      waits.push(p);
    }
    await Promise.all(waits);
    if (lost.now) onFail?.();
  };
  return {
    load,
    name: id => names.get(id) ?? null,
    set(id, name) {
      names.set(id, name);
      failed.delete(id);
    },
    failed: () => failed.size,
    retry: () => load([...failed]),
  };
}

/** A person's name on a screen: the name the server gives, "You" for the person, else "No name yet" (never an id). */
export function personName(ctx: Pick<InstContext, 'people' | 'person'>, t: I18n['t'], id: string | null | undefined): string {
  if (!id) return t('inst.person.unnamed');
  return ctx.people.name(id) ?? (id === ctx.person ? t('inst.person.you') : t('inst.person.unnamed'));
}

/**
 * A screen's commands (docs/adr/054 §Kit): `run(what, input, call)` sends `call(idempotencyKey)` — the key is kept for
 * this action with this input (a retry after a lost answer runs once; another input is another key, never a conflict)
 * and forgotten on success; one command at a time (a second press while one runs does nothing); the error's words are
 * the area's (`explain`) or errorText's, shown by `failure(what)` under the form (role alert, class ia-err).
 */
export class InstCommand {
  #host: InstScreen;
  #keys = new Map<string, string>();
  busy = '';
  /** the last action run (a failure set by the screen itself belongs to it) */
  last = '';
  failed: { readonly what: string; readonly text: string; readonly error?: unknown } | null = null;

  constructor(host: InstScreen) {
    this.#host = host;
  }

  async run<T>(
    what: string,
    input: unknown,
    call: (idempotencyKey: string) => Promise<T>,
    explain?: (e: unknown) => string | null,
  ): Promise<T | null> {
    const r = await this.attempt(what, input, call, explain);
    return r.ok ? r.value : null;
  }

  /** as run, telling a success (even one that answers nothing) from a failure or a press while busy */
  async attempt<T>(
    what: string,
    input: unknown,
    call: (idempotencyKey: string) => Promise<T>,
    explain?: (e: unknown) => string | null,
  ): Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false }> {
    if (this.busy) return { ok: false };
    const at = what + '\u0000' + JSON.stringify(input ?? null);
    let key = this.#keys.get(at);
    if (!key) this.#keys.set(at, (key = crypto.randomUUID()));
    this.busy = what;
    this.last = what;
    this.failed = null;
    this.#host.requestUpdate();
    try {
      const value = await call(key);
      this.#keys.delete(at);
      return { ok: true, value };
    } catch (e) {
      this.failed = { what, text: explain?.(e) ?? errorText(this.#host.words, e), error: e };
      return { ok: false };
    } finally {
      this.busy = '';
      this.#host.requestUpdate();
    }
  }

  /** a failure the screen found itself (a field it refuses before sending), shown like a command's */
  fail(what: string, text: string, error?: unknown): void {
    this.failed = { what, text, ...(error === undefined ? {} : { error }) };
    this.#host.requestUpdate();
  }

  /** forgets the failure shown (the person changed the form) */
  clear(): void {
    if (!this.failed) return;
    this.failed = null;
    this.#host.requestUpdate();
  }

  /** the error of one of the commands `what` (any command when none is named), announced */
  failure(...what: readonly string[]): TemplateResult | typeof nothing {
    const f = this.failed;
    return f && (!what.length || what.includes(f.what)) ? html`<p class="ia-err" role="alert">${f.text}</p>` : nothing;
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
  .ia-err {
    color: var(--bad-text, #a3251f);
  }
  .ia-field {
    display: grid;
    /* one column no wider than the field: a control's own least width (a file field's) never widens the page (review 1 S2-07) */
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    min-width: 0;
  }
  .ia-field input[type='file'] {
    min-width: 0;
    width: 100%;
  }
  .ia-field input,
  .ia-field select {
    min-height: 44px;
    max-width: 100%;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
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
  .ia-tipw {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    vertical-align: middle;
    min-width: 0;
  }
  .ia-tip {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--ia-ink2);
    cursor: pointer;
  }
  .ia-tip svg.i,
  .ia-menu-w svg.i {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: var(--cap, round);
    stroke-linejoin: round;
  }
  .ia-tip:focus-visible,
  .ia-menu-w button:focus-visible,
  .ia-menu-w a:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-tipbox {
    flex-basis: 100%;
    padding: 6px 8px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--bg, #f6f4ef);
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-weight: 400;
  }
  .ia-menu-w {
    position: relative;
    display: inline-block;
  }
  .ia-menu-w > .ia-btn {
    justify-content: center;
    width: 44px;
    padding: 0;
  }
  .ia-menu-w > .ia-btn svg.i {
    width: 18px;
    height: 18px;
  }
  .ia-menu-list {
    position: absolute;
    inset-inline-end: 0;
    top: calc(100% + 4px);
    z-index: 20;
    display: grid;
    min-width: 180px;
    max-width: min(280px, calc(100vw - 24px));
    margin: 0;
    padding: 4px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    box-shadow: 0 6px 18px rgb(0 0 0 / 12%);
    list-style: none;
  }
  .ia-menu-list[hidden] {
    display: none;
  }
  .ia-menu-list button,
  .ia-menu-list a {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--ia-ink);
    font: inherit;
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .ia-menu-list button:hover,
  .ia-menu-list a:hover {
    background: var(--bg, #f6f4ef);
  }
  .ia-menu-list button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .ia-views {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-view[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

/** a member of the tenant for a picker: their id (the value) and name (iam.list_members) */
export interface Member {
  readonly id: string;
  readonly name: string | null;
  readonly roles: readonly string[];
}

/** the most members a picker reads (iam.list_members pages); a tenant with more says so and offers the search */
export const MEMBERS_MAX = 2000;

/** a tenant's members for a picker; `truncated`: there are more than MEMBERS_MAX (or than the search's first page) */
export interface Members extends ReadonlyArray<Member> {
  readonly truncated: boolean;
}

const members = (items: readonly Member[], truncated: boolean): Members => Object.assign([...items], { truncated });

const forbidden = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'auth.forbidden';

/**
 * the tenant's active members (iam.list_members, every page up to MEMBERS_MAX), with their names in ctx.people. Only a
 * refusal (auth.forbidden: the person may not list them) answers none; any other failure is thrown, so the screen shows
 * its error and Try again (R2-S3-03). `role`: only members with this role; `q`: only names that match (the server's
 * search, iam.list_members q).
 */
export async function tenantMembers(ctx: InstContext, role?: Role, q?: string): Promise<Members> {
  const out: Member[] = [];
  let cursor: string | undefined;
  try {
    do {
      const page = await ctx.ops.iamListMembers({
        tenantId: ctx.tenant.id,
        ...(role ? { role } : {}),
        ...(q ? { q } : {}),
        ...(cursor ? { cursor } : {}),
      });
      for (const m of page.items) if (m.status === 'active') out.push({ id: m.personId, name: m.displayName ?? null, roles: m.roles });
      cursor = page.next;
    } while (cursor && out.length < MEMBERS_MAX);
  } catch (e) {
    if (forbidden(e)) return members([], false);
    throw e;
  }
  await ctx.people.load(out.filter(m => !m.name).map(m => m.id));
  return members(
    out.slice(0, MEMBERS_MAX).map(m => (m.name ? m : { ...m, name: ctx.people.name(m.id) })),
    !!cursor || out.length > MEMBERS_MAX,
  );
}

/** a <select> of people by name (never an id on screen): the value is the person's id */
export const peopleSelect = (
  id: string,
  name: string,
  people: readonly Member[],
  t: (k: string, p?: Record<string, number>) => string,
  o: { readonly required?: boolean; readonly value?: string } = {},
): TemplateResult =>
  html`<select id=${id} name=${name} ?required=${o.required !== false}>
      <option value="">${t('inst.people.pick')}</option>
      ${people.map(p => html`<option value=${p.id} ?selected=${p.id === o.value}>${p.name ?? t('inst.person.unnamed')}</option>`)}
    </select>
    ${
      (people as Partial<Members>).truncated ? html`<span class="ia-muted">${t('inst.people.more', { n: people.length })}</span>` : nothing
    }`;

/**
 * An ⓘ button that shows a detail below the words it follows (the owner's rule: succinct text, details in ⓘ): a press
 * shows or hides it (aria-expanded), Escape hides it. `t`: the screen's translator (its label, inst.tip).
 */
export const instTip = (t: (k: string) => string, text: string | TemplateResult): TemplateResult => {
  const flip = (b: HTMLElement, open?: boolean): void => {
    const box = b.nextElementSibling as HTMLElement | null;
    if (!box) return;
    const show = open ?? !!box.hidden;
    box.hidden = !show;
    b.setAttribute('aria-expanded', show ? 'true' : 'false');
  };
  return html`<span class="ia-tipw"
    ><button
      type="button"
      class="ia-tip"
      aria-expanded="false"
      aria-label=${t('inst.tip')}
      @click=${(e: Event) => {
        flip(e.currentTarget as HTMLElement);
      }}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === 'Escape') flip(e.currentTarget as HTMLElement, false);
      }}
    >
      ${icon('info')}</button
    ><span class="ia-tipbox" role="note" hidden>${text}</span></span
  >`;
};

/** a view of a page (instViews): its key, its words and its line icon */
export interface InstView {
  readonly key: string;
  readonly label: string;
  readonly icon: Parameters<typeof icon>[0];
}

/**
 * The views of one page as a row of toggle buttons (aria-pressed), each a line icon and its words (docs/adr/103): the
 * same data shown another way; `pick` gets the key pressed.
 */
export const instViews = (label: string, views: readonly InstView[], now: string, pick: (key: string) => void): TemplateResult =>
  html`<div class="ia-views" role="group" aria-label=${label}>
    ${views.map(
      v =>
        html`<button
          type="button"
          class="ia-btn ia-view"
          data-view=${v.key}
          aria-pressed=${v.key === now ? 'true' : 'false'}
          @click=${() => {
            pick(v.key);
          }}
        >
          ${icon(v.icon)}<span>${v.label}</span>
        </button>`,
    )}
  </div>`;

/**
 * The browser's storage of this device (`local`) or of this tab (`session`), or null where it is switched off: a choice
 * kept there lasts while the page is open.
 */
export function instStore(kind: 'local' | 'session'): Storage | null {
  try {
    const w = globalThis as { localStorage?: Storage; sessionStorage?: Storage };
    return (kind === 'local' ? w.localStorage : w.sessionStorage) ?? null;
  } catch {
    return null; // storage switched off (a private window, a frame of another site): nothing is kept
  }
}

const VIEW_KEY = 'noema-inst:view:';
/** the view a person chose last for a page on this device (absent, unknown or no storage: `fallback`) */
export function keptView(page: string, keys: readonly string[], fallback: string): string {
  const v = instStore('local')?.getItem(VIEW_KEY + page) ?? '';
  return keys.includes(v) ? v : fallback;
}
export function keepView(page: string, key: string): void {
  const store = instStore('local');
  if (!store) return;
  try {
    store.setItem(VIEW_KEY + page, key);
  } catch (e) {
    if (!(e instanceof DOMException)) throw e; // full: the choice lasts while the page is open
  }
}

/**
 * A screen of a page shown in views (docs/adr/103: the owner's chosen letter first, the others one press away): the view
 * kept per page on this device and the switch. One base for the screens of prog, lms, grad, cred and qa (review 1 S2-19).
 */
export class InstViewsScreen extends InstScreen {
  static override properties = { ...InstScreen.properties, view: { state: true } };
  declare view: string;

  constructor() {
    super();
    this.view = '';
  }

  /** the page's views: the one kept on this device (else the first), a switch to the others; `picked` hears a press */
  views(page: string, views: readonly InstView[], picked?: (key: string) => void): TemplateResult {
    if (!this.view || !views.some(v => v.key === this.view))
      this.view = keptView(
        page,
        views.map(v => v.key),
        views[0]?.key ?? '',
      );
    return instViews(this.t('inst.views'), views, this.view, k => {
      this.view = k;
      keepView(page, k);
      picked?.(k);
    });
  }
}

/** an entry of instMenu: an action (run) or a link (href); `cls` names it for tests */
export interface InstMenuItem {
  readonly label: string;
  readonly icon: Parameters<typeof icon>[0];
  readonly run?: () => void;
  readonly href?: string;
  readonly cls?: string;
  readonly disabled?: boolean;
  /** the entry now chosen (aria-current) */
  readonly current?: boolean;
}

/**
 * A ⋮ button with a short menu (the actions a screen keeps out of sight): a press opens it and focuses its first entry,
 * Escape closes it and gives the focus back to the button, and so does choosing an entry or leaving it with Tab.
 */
export const instMenu = (label: string, items: readonly InstMenuItem[], cls = ''): TemplateResult => {
  const parts = (from: Element): { w: HTMLElement; b: HTMLElement; list: HTMLElement } | null => {
    const w = from.closest<HTMLElement>('.ia-menu-w');
    const b = w?.querySelector<HTMLElement>(':scope > button');
    const list = w?.querySelector<HTMLElement>(':scope > .ia-menu-list');
    return w && b && list ? { w, b, list } : null;
  };
  const set = (from: Element, open: boolean, focus = false): void => {
    const p = parts(from);
    if (!p) return;
    p.list.hidden = !open;
    p.b.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && focus) p.list.querySelector<HTMLElement>('button, a')?.focus();
    if (!open && focus) p.b.focus();
  };
  return html`<span
    class="ia-menu-w ${cls}"
    @keydown=${(e: KeyboardEvent) => {
      const list = parts(e.currentTarget as Element)?.list;
      if (e.key !== 'Escape' || !list || list.hidden) return;
      e.preventDefault();
      e.stopPropagation();
      set(e.currentTarget as Element, false, true);
    }}
    @focusout=${(e: FocusEvent) => {
      const w = e.currentTarget as HTMLElement;
      if (!(e.relatedTarget instanceof Node) || !w.contains(e.relatedTarget)) set(w, false);
    }}
    ><button
      type="button"
      class="ia-btn"
      aria-label=${label}
      aria-expanded="false"
      @click=${(e: Event) => {
        const p = parts(e.currentTarget as Element);
        if (p) set(p.w, !!p.list.hidden, true);
      }}
    >
      ${icon('more')}
    </button>
    <ul class="ia-menu-list" hidden>
      ${items.map(
        it =>
          html`<li>
            ${
              it.href
                ? html`<a class=${it.cls ?? ''} href=${it.href}>${icon(it.icon)}<span>${it.label}</span></a>`
                : html`<button
                    type="button"
                    class=${it.cls ?? ''}
                    aria-current=${it.current ? 'true' : nothing}
                    ?disabled=${!!it.disabled}
                    @click=${(e: Event) => {
                      set(e.currentTarget as Element, false, true);
                      it.run?.();
                    }}
                  >
                    ${icon(it.icon)}<span>${it.label}</span>
                  </button>`
            }
          </li>`,
      )}
    </ul></span
  >`;
};
