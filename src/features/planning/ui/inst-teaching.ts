/**
 * #/inst/teaching — the Teaching page (docs/adr/054 §Teaching, 073): the first sub-tab, "Overview", of the workspace's
 * Teaching section, whose other sub-tabs are lesson plans, the pedagogy catalogue and teacher training. Its tiles say
 * what waits in each (src/ui/screens/inst/teaching.ts): the number big, the words below without it (S3-11); a way in
 * with nothing waiting shows its icon. The tiles are the features' own (inst-teaching-tiles.ts lists them); each count is
 * read on its own and drawn as it comes. A failed read takes that tile's number away but keeps the tile (its icon and
 * name), and the page says, once, that counts could not be read, with Try again, which reads them again (S3R3-05).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, instEmpty } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { teachingTiles, type TeachingTile } from '../../../ui/screens/inst/teaching.ts';
import { TEACHING_TILES } from './inst-teaching-tiles.ts';
import { PlanScreen } from './inst-plan-kit.ts';

const TEACH_CSS = css`
  .ia-teach .lp-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 140px), 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-teach .lp-tile {
    display: grid;
    align-content: start;
    gap: 2px;
    height: 100%;
    min-height: 84px;
    padding: 10px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    text-decoration: none;
  }
  .ia-teach .lp-tile:hover,
  .ia-teach .lp-tile:focus-visible {
    border-color: var(--ia-acc);
  }
  .ia-teach .lp-tile b {
    font-size: 1.35rem;
    font-weight: 600;
    line-height: 1.2;
  }
  .ia-teach .lp-tile .lp-ico {
    color: var(--ia-acc);
    min-height: 1.6rem;
  }
  .ia-teach .lp-tile span:last-child {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-teach .lp-lost {
    margin: 0 0 8px;
  }
`;

export class TeachHome extends PlanScreen {
  static override properties = { ...PlanScreen.properties, counts: { state: true } };
  /** each tile's number as it arrives (absent: not read yet; null: none; 'failed': the read failed) */
  declare counts: ReadonlyMap<string, number | null | 'failed'>;
  #for: unknown = null;
  /** Try again was pressed: when its line goes, the focus goes to the heading, not to the page's body */
  #refocus = false;

  constructor() {
    super();
    this.counts = new Map();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-teach', TEACH_CSS);
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    this.#read(c);
  }

  /** reads every count (again: only those that failed) */
  #read(c: InstContext, again = false): void {
    if (!again) this.counts = new Map();
    for (const tile of teachingTiles(TEACHING_TILES, c.tenant.roles))
      if (tile.count && (!again || this.counts.get(tile.id) === 'failed')) {
        if (again) this.#set(tile.id, undefined);
        void tile.count(c).then(
          n => {
            if (this.#for === c) this.#set(tile.id, n);
          },
          () => {
            if (this.#for === c) this.#set(tile.id, 'failed');
          },
        );
      }
  }

  #set(id: string, n: number | null | 'failed' | undefined): void {
    const m = new Map(this.counts);
    if (n === undefined) m.delete(id);
    else m.set(id, n);
    this.counts = m;
  }

  #tile(tile: TeachingTile): TemplateResult | typeof nothing {
    const c = this.ctx;
    if (!c) return nothing;
    const n = this.counts.get(tile.id);
    const failed = n === 'failed';
    if (!tile.always && !failed && !(typeof n === 'number' && n > 0)) return nothing;
    // a number when something waits; a way in with nothing waiting (or no number) shows its icon; a failed count, its name
    const num = typeof n === 'number' && n > 0;
    const words = failed && tile.name ? this.t(tile.name) : this.t(tile.label, { n: num ? n : 0 });
    return html`<li>
      <a class=${'lp-tile' + (failed ? ' lp-nocount' : '')} data-tile=${tile.id} href=${c.href(tile.screen, tile.params, tile.query)}
        >${num ? html`<b>${this.i18n.format.number(n)}</b>` : html`<span class="lp-ico" aria-hidden="true">${icon(tile.icon)}</span>`}<span
          >${words}</span
        ></a
      >
    </li>`;
  }

  protected override updated(): void {
    if (!this.#refocus || this.querySelector('.lp-retry')) return;
    this.#refocus = false;
    const a = this.ownerDocument.activeElement;
    if (a && a !== this.ownerDocument.body) return;
    const h = this.querySelector<HTMLElement>('h1');
    h?.setAttribute('tabindex', '-1');
    h?.focus();
  }

  /** counts that could not be read: said once, muted, with Try again (S3R3-05) */
  #lost(c: InstContext): TemplateResult | typeof nothing {
    if (![...this.counts.values()].includes('failed')) return nothing;
    return html`<p class="ia-row lp-lost" role="status">
      <span class="ia-muted">${this.t('inst.teach.countsLost')}</span
      ><button
        type="button"
        class="ia-btn lp-retry"
        @click=${() => {
          this.#refocus = true;
          this.#read(c, true);
        }}
      >
        ${icon('regenerate')}<span>${this.t('inst.state.retry')}</span>
      </button>
    </p>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const tiles = teachingTiles(TEACHING_TILES, c.tenant.roles);
    return html`<section class="ia-page ia-plan ia-teach">
      <div class="ia-head"><h1>${this.t('inst.teach.title')}</h1></div>
      ${this.#lost(c)}
      ${
        tiles.length
          ? html`<ul class="lp-tiles" aria-label=${this.t('inst.teach.lead')}>
              ${tiles.map(t => this.#tile(t))}
            </ul>`
          : instEmpty(this.t('inst.teach.empty'))
      }
    </section>`;
  }
}
