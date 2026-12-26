/**
 * The base of the pedagogy catalogue's screens (UI-3, docs/adr/055): the area's screen with the catalogue's sheet, the
 * catalogue's words in the person's language (a release names things in English always, in Greek and Russian mostly, in
 * German and French rarely: the first the person reads, marked with its language when it is not theirs), the pills of
 * evidence and myths, and the terms the person opened lately on this tab (session storage: ids and names of the public
 * catalogue only, gone when the tab closes).
 *
 * A text shown in another language than the person's carries its lang attribute, and the page says once, quietly, that
 * some words are not translated yet and in which language they are shown. A read that fails says what happened — not
 * found (an unknown or malformed id in the address), no connection (a 5xx, the network), else the general words — and
 * always offers Try again. A screen keeps what the person chose (words, filters, a tab) in its address, replacing the
 * history entry, so Back, Forward and a shared link open the same view.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstCommand, instLoading, InstScreen, type InstLoad } from '../../../ui/screens/inst/kit.ts';
import { markedRuns } from '../domain/summary-text.ts';

/** a text of the catalogue in some of its languages (en, el, ru, de, fr) */
export type CatTexts = { readonly [lang: string]: string | undefined };

/** the text in the first language of `chain` it has, else English, else any → its words and their language */
export function pickText(texts: CatTexts | undefined, chain: readonly string[]): { readonly text: string; readonly lang: string } | null {
  if (!texts) return null;
  const langs = [...chain.map(l => l.split('-')[0] ?? l), 'en', ...Object.keys(texts)];
  for (const l of langs) {
    const v = texts[l];
    if (typeof v === 'string' && v.trim()) return { text: v, lang: l };
  }
  return null;
}

export const EVIDENCE = ['strong', 'moderate', 'weak', 'refuted'] as const;
export const FAMILIES = ['foundations', 'design', 'teacher', 'learner'] as const;
export type Family = (typeof FAMILIES)[number];

/** a button of the catalogue: a line icon and its words; `run` absent: it submits its form */
export const btn = (
  label: string,
  ic: IconName,
  run?: () => void,
  o: { readonly main?: boolean; readonly cls?: string } = {},
): TemplateResult =>
  html`<button class="ia-btn ${o.main ? 'pc-main' : ''} ${o.cls ?? ''}" type=${run ? 'button' : 'submit'} @click=${run}>
    ${icon(ic)}<span>${label}</span>
  </button>`;

export const RECENT_MAX = 5;
const recentKey = (person: string): string => 'noema-inst:catalog-recent:' + person;

/** a term the person opened lately: its id and its names */
export interface RecentTerm {
  readonly id: string;
  readonly name: CatTexts;
}

/** what a failed read of the catalogue is: not found (an unknown or malformed id), no connection, or something else */
export function readFailure(e: unknown): 'missing' | 'offline' | 'other' {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; status?: unknown }) : {};
  const code = typeof o.code === 'string' ? o.code : '';
  if (code === 'state.not_found' || code === 'input.invalid') return 'missing';
  if (code.startsWith('dependency.') || code === 'auth.network' || code === 'cloud.network') return 'offline';
  if (typeof o.status === 'number' && o.status >= 500) return 'offline';
  if (e instanceof TypeError) return 'offline'; // fetch failed: no network
  return 'other';
}

export class CatalogScreen extends InstScreen {
  #cmd = new InstCommand(this);
  /** the languages the texts drawn in this render fell back to */
  #fell = new Set<string>();

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-catalog', CATALOG_CSS);
  }

  protected get cmd(): InstCommand {
    return this.#cmd;
  }

  /** the person's languages, most wanted first */
  protected get chain(): readonly string[] {
    return this.i18n.chain();
  }

  /** the person's language (its primary subtag) */
  protected get mine(): string {
    return (this.chain[0] ?? 'en').split('-')[0] ?? 'en';
  }

  /** the catalogue's words in the person's language, with a lang attribute when they are in another one */
  protected tx(texts: CatTexts | undefined, fallback = ''): TemplateResult {
    const p = pickText(texts, this.chain);
    if (!p) return html`${fallback}`;
    if (p.lang === this.mine) return html`${p.text}`;
    this.#fell.add(p.lang);
    return html`<span lang=${p.lang}>${p.text}</span>`;
  }

  /** a summary with its **strong** and *emphasis* drawn (never as HTML), with a lang attribute when in another language */
  protected rich(texts: CatTexts | undefined): TemplateResult {
    const p = pickText(texts, this.chain);
    if (!p) return html``;
    const runs = markedRuns(p.text).map(r =>
      r.mark === 'strong' ? html`<strong>${r.text}</strong>` : r.mark === 'em' ? html`<em>${r.text}</em>` : html`${r.text}`,
    );
    if (p.lang === this.mine) return html`${runs}`;
    this.#fell.add(p.lang);
    return html`<span lang=${p.lang}>${runs}</span>`;
  }

  /** draws `body` (which reads the catalogue's words), then the quiet note on the words not in the person's language */
  protected withNote(body: () => TemplateResult): { readonly body: TemplateResult; readonly note: TemplateResult | typeof nothing } {
    this.#fell.clear();
    const drawn = body();
    const langs = [...this.#fell].sort();
    if (!langs.length) return { body: drawn, note: nothing };
    let names: string[] = langs;
    try {
      const dn = new Intl.DisplayNames([this.i18n.locale()], { type: 'language' });
      names = langs.map(l => dn.of(l) ?? l);
    } catch {
      names = langs;
    }
    return {
      body: drawn,
      note: html`<p class="ia-muted pc-fallback" data-langs=${langs.join(' ')}>
        ${icon('globe')}<span>${this.t('inst.pedagogy.cat.fallback', { langs: this.i18n.format.list(names) })}</span>
      </p>`,
    };
  }

  /**
   * a read's state: loading; failed (what happened, Try again, and the catalogue's home when not found); ready. `whole`:
   * the read is the whole screen, whose heading comes with its data, so a failure shows the screen's name as its h1 (S3R3-08)
   */
  protected loaded<T>(load: InstLoad<T>, ready: (value: T) => TemplateResult, whole = false): TemplateResult {
    const s = load.state;
    if (s.kind === 'error') return html`${whole ? this.failedHead() : nothing}${this.failed(s.error, () => void load.reload())}`;
    if (s.kind !== 'ready') return instLoading((k, p) => this.t(k, p));
    return ready(s.value);
  }

  /** a failed read, with Try again (and, when not found, the way back to the catalogue's home) */
  protected failed(e: unknown, retry: () => void): TemplateResult {
    const c = this.ctx;
    const kind = readFailure(e);
    const text =
      kind === 'missing'
        ? this.t('inst.pedagogy.cat.err.missing')
        : kind === 'offline'
          ? this.t('inst.pedagogy.cat.err.offline')
          : errorText(this.i18n, e);
    return html`<div class="ia-state ia-error pc-failed" role="alert" data-failure=${kind}>
      <span class="ia-ico" aria-hidden="true">${icon('alert')}</span>
      <p>${text}</p>
      <div class="ia-actions">
        <button type="button" class="ia-btn pc-retry" @click=${retry}>
          ${icon('regenerate')}<span>${this.t('inst.state.retry')}</span>
        </button>
        ${
          kind === 'missing' && c
            ? html`<a class="ia-btn pc-to-home" href=${c.href('catalog.home')}
                >${icon('list')}<span>${this.t('inst.pedagogy.cat.err.home')}</span></a
              >`
            : nothing
        }
      </div>
    </div>`;
  }

  /**
   * keeps what the person chose in the address (`query`, empty values left out) without a new history entry and without
   * drawing the screen again: Back, Forward and a copied link open this view
   */
  protected keepInAddress(screenId: string, query: Readonly<Record<string, string | undefined>>): void {
    const c = this.ctx;
    const w = this.ownerDocument.defaultView;
    if (!c || !w) return;
    const q: Record<string, string> = {};
    for (const [k, v] of Object.entries(query)) if (v) q[k] = v;
    const hash = c.href(screenId, c.params, q);
    if (w.location.hash !== hash) w.history.replaceState(w.history.state, '', hash);
  }

  /** the words alone (for an attribute, a sort or a label) */
  protected plain(texts: CatTexts | undefined): string {
    return pickText(texts, this.chain)?.text ?? '';
  }

  /** a term's evidence as a pill (none rated: a quiet one); a myth is marked as such */
  protected evidence(e: string | undefined, axis?: string): TemplateResult {
    if (axis === 'myth') return html`<span class="ia-pill pc-ev pc-bad">${this.t('inst.pedagogy.cat.myth')}</span>`;
    if (!e) return html`<span class="ia-pill pc-ev pc-none">${this.t('inst.pedagogy.cat.ev.none')}</span>`;
    const tone = { strong: 'pc-ok', moderate: '', weak: 'pc-warn', refuted: 'pc-bad' }[e] ?? '';
    return html`<span class="ia-pill pc-ev ${tone}">${this.t('inst.pedagogy.cat.ev.' + e)}</span>`;
  }

  /** the terms the person opened lately on this tab, newest first */
  protected recent(): readonly RecentTerm[] {
    const c = this.ctx;
    if (!c) return [];
    try {
      const raw = this.ownerDocument.defaultView?.sessionStorage.getItem(recentKey(c.person));
      const list = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(list)
        ? (list as (RecentTerm | null)[]).filter((x): x is RecentTerm => typeof x?.id === 'string' && typeof x.name === 'object')
        : [];
    } catch {
      return [];
    }
  }

  /** remembers a term opened */
  protected remember(t: RecentTerm): void {
    const c = this.ctx;
    if (!c) return;
    const list = [{ id: t.id, name: t.name }, ...this.recent().filter(x => x.id !== t.id)].slice(0, RECENT_MAX);
    try {
      this.ownerDocument.defaultView?.sessionStorage.setItem(recentKey(c.person), JSON.stringify(list));
    } catch {
      return; // no storage on this device: nothing is remembered
    }
  }

  /** the axis's number and name, for a crumb or a line */
  protected axisLine(a: { readonly number: number; readonly name: CatTexts }): TemplateResult {
    return html`${this.i18n.format.number(a.number)} · ${this.tx(a.name)}`;
  }

  protected muted(text: string | TemplateResult): TemplateResult {
    return html`<p class="ia-muted">${text}</p>`;
  }
}

/** The catalogue's own sheet: every rule under .ia-cat (pale, tokens only, nothing wider than 320 px). */
export const CATALOG_CSS = css`
  .ia-cat > .ia-head {
    flex-wrap: nowrap;
    align-items: flex-start;
  }
  .ia-cat > .ia-head > h1 {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ia-cat .pc-main {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-cat a.ia-btn {
    text-decoration: none;
  }
  .ia-cat .pc-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 10px;
    min-width: 0;
  }
  .ia-cat .pc-split > b,
  .ia-cat .pc-name {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ia-cat .pc-no {
    display: inline-grid;
    place-items: center;
    min-width: 28px;
    height: 28px;
    margin-inline-end: 8px;
    border-radius: 50%;
    background: var(--bg, #f6f4ef);
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }
  .ia-cat .pc-lead {
    display: inline-flex;
    align-items: center;
    min-width: 0;
  }
  .ia-cat .pc-ev {
    white-space: nowrap;
  }
  .ia-cat .pc-ok {
    background: var(--ok-soft, #e7f4ea);
    color: var(--ok-text, #1d6b34);
  }
  .ia-cat .pc-warn {
    background: var(--warn-soft, #fbf1dc);
    color: var(--warn-text, #7a5300);
  }
  .ia-cat .pc-bad {
    background: var(--bad-soft, #fbe7e5);
    color: var(--bad-text, #a3251f);
  }
  .ia-cat .pc-none {
    background: var(--bg, #f6f4ef);
    color: var(--ia-ink2);
  }
  .ia-cat .pc-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-cat .pc-chip {
    min-height: 44px;
    padding: 4px 14px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
    cursor: pointer;
  }
  .ia-cat .pc-chip[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-cat .pc-chip:focus-visible,
  .ia-cat details > summary:focus-visible,
  .ia-cat .pc-field :is(input, select, textarea):focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-cat details {
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ia-cat details > summary {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 6px 14px;
    cursor: pointer;
  }
  .ia-cat details > summary svg.i {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ia-cat details > .pc-body {
    display: grid;
    gap: 10px;
    padding: 0 14px 14px;
  }
  .ia-cat .pc-field {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-cat .pc-field :is(input, select, textarea) {
    width: 100%;
    min-height: 44px;
    max-width: 100%;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-cat .pc-field textarea {
    min-height: 88px;
    resize: vertical;
  }
  .ia-cat .pc-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 10px;
  }
  .ia-cat .pc-search {
    position: relative;
  }
  .ia-cat .pc-sug {
    display: grid;
    gap: 2px;
    margin: 4px 0 0;
    padding: 4px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    list-style: none;
  }
  .ia-cat .pc-sug [role='option'] {
    display: grid;
    gap: 2px;
    min-height: 44px;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
  }
  .ia-cat .pc-sug [role='option'][aria-selected='true'],
  .ia-cat .pc-sug [role='option']:hover {
    background: var(--ia-soft);
  }
  .ia-cat .pc-dl {
    display: grid;
    gap: 6px;
    margin: 0;
  }
  .ia-cat .pc-dl > div {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 10px;
    padding: 8px 0;
    border-block-end: 1px solid var(--ia-line);
  }
  .ia-cat .pc-dl dt {
    color: var(--ia-ink2);
  }
  .ia-cat .pc-dl dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .ia-cat .pc-tabs-panel {
    display: grid;
    gap: 12px;
  }
  .ia-cat .pc-summary {
    line-height: 1.55;
  }
  .ia-cat .pc-fallback {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.9rem;
  }
  .ia-cat .pc-fallback svg.i {
    flex: none;
    width: 16px;
    height: 16px;
    margin-top: 2px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
  }
`;
