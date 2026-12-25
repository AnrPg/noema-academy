/**
 * Search in the pedagogy catalogue (UI-3, docs/adr/055). The owner's layout (phase 3 choices, "C · Suggestions as you
 * type", with the owner's note "with filters as well"): one box (a combobox) with a short list of the best matches under
 * it as the person types (↑ ↓ choose, Enter opens the one chosen); Enter without a choice, or Show all, lists every match
 * grouped by axis, with how many there are. The terms opened lately on this tab are offered while the box is empty.
 * Filters fold under the box: family, axis, evidence (or none rated) and field of teaching, which narrow both the
 * suggestions and the results; with a filter and no words, the results are every term it lets through. The words and
 * the filters of the results shown live in the address (`?q=&family=&axis=&evidence=&field=`, replacing the history
 * entry), so Back from a term, Forward and a shared link show the same results. Data: pedagogy.search_terms, pedagogy.list_axes (the axes and fields of the filters).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PedagogyListAxesOutput, PedagogySearchTermsInput, PedagogySearchTermsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instLoading, InstLoad } from '../../../ui/screens/inst/kit.ts';
import { btn, CatalogScreen, EVIDENCE, FAMILIES } from './inst-base.ts';

type Hit = PedagogySearchTermsOutput['hits'][number];
type Filters = Pick<PedagogySearchTermsInput, 'family' | 'axis' | 'evidence' | 'field'>;
/** the filters, as the address names them */
const FILTER_KEYS = ['family', 'axis', 'evidence', 'field'] as const satisfies readonly (keyof Filters)[];

/** how many suggestions show under the box */
export const SUGGESTIONS = 6;
/** how many results a full search lists (the server's most) */
const RESULTS = 50;
/** the pause after a key before the suggestions are asked for */
const DEBOUNCE_MS = 180;

type Results =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly error: unknown }
  | { readonly kind: 'ready'; readonly value: PedagogySearchTermsOutput };

export class CatalogSearch extends CatalogScreen {
  #meta = new InstLoad(this, ctx => ctx.ops.pedagogyListAxes({}));
  #q = '';
  #filters: Filters = {};
  #sugs: readonly Hit[] = [];
  #open = false;
  #active = -1;
  #results: Results = { kind: 'none' };
  #timer: ReturnType<typeof setTimeout> | undefined;
  #run = 0;
  /** the address's query the words and filters were last read from (JSON); null: none read yet */
  #from: string | null = null;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#timer);
  }

  /** an address (the first, Back, Forward, a link): its words and filters, and their results */
  override updated(): void {
    const c = this.ctx;
    if (!c) return;
    const key = JSON.stringify(c.query);
    if (key === this.#from) return;
    const first = this.#from === null;
    this.#from = key;
    if (first && key === '{}') return; // a bare address: nothing to read (and what the person typed meanwhile stays)
    this.#q = (c.query['q'] ?? '').trim().slice(0, 120);
    const f: Record<string, string> = {};
    for (const k of FILTER_KEYS) {
      const v = c.query[k];
      if (v) f[k] = v;
    }
    this.#filters = f;
    if (this.#q || this.#hasFilter) void this.#all();
    else {
      this.#results = { kind: 'none' };
      this.requestUpdate();
    }
  }

  /** the words and filters of the results shown, in the address */
  #keep(): void {
    this.keepInAddress('catalog.search', { q: this.#q.trim() || undefined, ...this.#filters });
  }

  get #hasFilter(): boolean {
    return Object.keys(this.#filters).length > 0;
  }

  #input(limit: number): PedagogySearchTermsInput {
    const q = this.#q.trim();
    return { ...(q ? { q: q.slice(0, 120) } : {}), ...this.#filters, limit };
  }

  #typed(e: Event): void {
    this.#q = (e.currentTarget as HTMLInputElement).value;
    this.#active = -1;
    clearTimeout(this.#timer);
    if (!this.#q.trim()) {
      this.#sugs = [];
      this.#open = false;
      this.requestUpdate();
      return;
    }
    this.#timer = setTimeout(() => void this.#suggest(), DEBOUNCE_MS);
  }

  async #suggest(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.#q.trim()) return;
    const run = ++this.#run;
    try {
      const r = await c.ops.pedagogySearchTerms(this.#input(SUGGESTIONS));
      if (run !== this.#run) return;
      this.#sugs = r.hits;
      this.#open = true;
    } catch {
      if (run !== this.#run) return;
      this.#sugs = [];
      this.#open = false;
    }
    this.requestUpdate();
  }

  /** every match, grouped by axis */
  async #all(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    clearTimeout(this.#timer);
    ++this.#run;
    this.#open = false;
    this.#active = -1;
    this.#keep();
    if (!this.#q.trim() && !this.#hasFilter) {
      this.#results = { kind: 'none' };
      this.requestUpdate();
      return;
    }
    const run = ++this.#run;
    this.#results = { kind: 'loading' };
    this.requestUpdate();
    try {
      const value = await c.ops.pedagogySearchTerms(this.#input(RESULTS));
      if (run === this.#run) this.#results = { kind: 'ready', value };
    } catch (error) {
      if (run === this.#run) this.#results = { kind: 'error', error };
    }
    this.requestUpdate();
  }

  #key(e: KeyboardEvent): void {
    const n = this.#open ? this.#sugs.length : 0;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      this.#active = (this.#active + 1) % n;
      this.requestUpdate();
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      this.#active = (this.#active - 1 + n) % n;
      this.requestUpdate();
    } else if (e.key === 'Escape' && this.#open) {
      e.preventDefault();
      this.#open = false;
      this.#active = -1;
      this.requestUpdate();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = this.#open ? this.#sugs[this.#active] : undefined;
      if (hit) this.#openTerm(hit.term.id);
      else void this.#all();
    }
  }

  #openTerm(id: string): void {
    const c = this.ctx;
    if (c) c.go(c.href('catalog.term', { term: id }));
  }

  #filter(name: keyof Filters, value: string): void {
    const next: Record<string, string | undefined> = { ...this.#filters, [name]: value || undefined };
    // an axis outside the family chosen is dropped
    if (name === 'family' && value && next['axis']) {
      const a = this.#meta.value?.axes.find(x => x.id === next['axis']);
      if (a && a.family !== value) next['axis'] = undefined;
    }
    this.#filters = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
    void this.#all(); // the results follow the filters; the suggestions come again with the next key
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-cat pc-search-page">
      <h1>${this.t('inst.pedagogy.cat.search.title')}</h1>
      ${this.#withNote()}
    </section>`;
  }

  #withNote(): TemplateResult {
    const { body, note } = this.withNote(() => {
      // an outage fails both reads: it is said once, and its Try again reads both again (S3R3-12)
      const m = this.#meta.state,
        r = this.#results;
      if (m.kind === 'error' && (r.kind === 'error' || r.kind === 'none'))
        return html`${this.#box()}
        ${this.failed(m.error, () => {
          void this.#meta.reload();
          if (r.kind === 'error') void this.#all();
        })}`;
      return html`${this.#box()} ${this.loaded(this.#meta, x => this.#filtersFold(x))} ${this.#resultsPart()}`;
    });
    return html`${body}${note}`;
  }

  #box(): TemplateResult {
    const open = this.#open && this.#q.trim() !== '';
    const recent = this.recent();
    const c = this.ctx;
    return html`<div class="pc-search">
      <label class="pc-field">
        <span>${this.t('inst.pedagogy.cat.search.label')}</span>
        <input
          type="search"
          class="pc-q"
          role="combobox"
          autocomplete="off"
          aria-autocomplete="list"
          aria-controls="pc-sug"
          aria-expanded=${open ? 'true' : 'false'}
          aria-activedescendant=${open && this.#active >= 0 ? 'pc-sug-' + String(this.#active) : nothing}
          placeholder=${this.t('inst.pedagogy.cat.search.hint')}
          .value=${this.#q}
          @input=${(e: Event) => {
            this.#typed(e);
          }}
          @keydown=${(e: KeyboardEvent) => {
            this.#key(e);
          }}
          @blur=${() => {
            // a press on a suggestion lands before the blur closes the list
            setTimeout(() => {
              if (!this.contains(this.ownerDocument.activeElement)) {
                this.#open = false;
                this.requestUpdate();
              }
            }, 150);
          }}
        />
      </label>
      <ul id="pc-sug" class="pc-sug" role="listbox" aria-label=${this.t('inst.pedagogy.cat.search.suggestions')} ?hidden=${!open}>
        ${
          open && !this.#sugs.length
            ? html`<li class="ia-muted" role="presentation">${this.t('inst.pedagogy.cat.search.noSuggestion')}</li>`
            : nothing
        }
        ${this.#sugs.map(
          (h, i) =>
            html`<li
              id=${'pc-sug-' + String(i)}
              role="option"
              class="pc-sug-opt"
              aria-selected=${i === this.#active ? 'true' : 'false'}
              @mousedown=${(e: Event) => {
                e.preventDefault();
              }}
              @click=${() => {
                this.#openTerm(h.term.id);
              }}
            >
              <span class="pc-split"
                ><b class="pc-name">${this.tx(h.term.name)}</b>${h.term.axis === 'myth' ? this.evidence(undefined, 'myth') : nothing}</span
              >
              <span class="ia-muted">${this.#axisName(h.term.axis)}</span>
            </li>`,
        )}
      </ul>
      <div class="ia-actions">
        ${btn(this.t('inst.pedagogy.cat.search.all'), 'search', () => void this.#all(), { main: true, cls: 'pc-all' })}
      </div>
      ${
        !this.#q.trim() && recent.length && c
          ? html`<p class="ia-muted pc-recent">
              ${this.t('inst.pedagogy.cat.search.recent')}
              ${recent.map((r, i) => html`${i ? ' · ' : ''}<a href=${c.href('catalog.term', { term: r.id })}>${this.tx(r.name)}</a>`)}
            </p>`
          : nothing
      }
    </div>`;
  }

  #axisName(id: string): TemplateResult | string {
    const a = this.#meta.value?.axes.find(x => x.id === id);
    return a ? this.axisLine(a) : '';
  }

  #filtersFold(m: PedagogyListAxesOutput): TemplateResult {
    const f = this.#filters;
    const n = Object.keys(f).length;
    const axes = m.axes.filter(a => !f.family || a.family === f.family).sort((a, b) => a.number - b.number);
    const depth = (id: string): number => {
      let d = 0;
      for (let p = m.fields.find(x => x.id === id)?.parent; p && d < 6; p = m.fields.find(x => x.id === p)?.parent) d++;
      return d;
    };
    const sel = (name: keyof Filters, label: string, any: string, opts: readonly { v: string; l: string }[]): TemplateResult =>
      html`<label class="pc-field">
        <span>${label}</span>
        <select
          class=${'pc-f-' + name}
          @change=${(e: Event) => {
            this.#filter(name, (e.currentTarget as HTMLSelectElement).value);
          }}
        >
          <option value="" ?selected=${!f[name]}>${any}</option>
          ${opts.map(o => html`<option value=${o.v} ?selected=${f[name] === o.v}>${o.l}</option>`)}
        </select>
      </label>`;
    return html`<details class="pc-filter-fold" ?open=${n > 0}>
      <summary>
        ${icon('filter')}<span>${n ? this.t('inst.pedagogy.cat.filter.titleN', { n }) : this.t('inst.pedagogy.cat.filter.title')}</span>
      </summary>
      <div class="pc-body">
        <div class="pc-filters">
          ${sel(
            'family',
            this.t('inst.pedagogy.cat.filter.family'),
            this.t('inst.pedagogy.cat.filter.anyFamily'),
            FAMILIES.map(x => ({ v: x, l: this.t('inst.pedagogy.cat.family.' + x) })),
          )}
          ${sel(
            'axis',
            this.t('inst.pedagogy.cat.filter.axis'),
            this.t('inst.pedagogy.cat.filter.anyAxis'),
            axes.map(a => ({ v: a.id, l: `${this.i18n.format.number(a.number)} · ${this.plain(a.name)}` })),
          )}
          ${sel('evidence', this.t('inst.pedagogy.cat.filter.evidence'), this.t('inst.pedagogy.cat.filter.anyEvidence'), [
            ...EVIDENCE.map(x => ({ v: x, l: this.t('inst.pedagogy.cat.ev.' + x) })),
            { v: 'unrated', l: this.t('inst.pedagogy.cat.ev.none') },
          ])}
          ${sel(
            'field',
            this.t('inst.pedagogy.cat.filter.field'),
            this.t('inst.pedagogy.cat.filter.anyField'),
            m.fields.map(x => ({ v: x.id, l: '\u2002'.repeat(depth(x.id)) + this.plain(x.name) })),
          )}
        </div>
        ${
          n
            ? html`<div class="ia-actions">
                ${btn(
                  this.t('inst.pedagogy.cat.filter.clear'),
                  'close',
                  () => {
                    this.#filters = {};
                    if (this.#q.trim()) void this.#suggest();
                    void this.#all();
                  },
                  { cls: 'pc-clear' },
                )}
              </div>`
            : nothing
        }
      </div>
    </details>`;
  }

  #resultsPart(): TemplateResult {
    const r = this.#results;
    if (r.kind === 'none') return html``;
    if (r.kind === 'loading') return instLoading((k, p) => this.t(k, p));
    if (r.kind === 'error') return this.failed(r.error, () => void this.#all());
    const c = this.ctx;
    const v = r.value;
    const axes = this.#meta.value?.axes ?? [];
    const groups = new Map<string, Hit[]>();
    for (const h of v.hits) groups.set(h.term.axis, [...(groups.get(h.term.axis) ?? []), h]);
    const order = [...groups.keys()].sort(
      (a, b) => (axes.find(x => x.id === a)?.number ?? 99) - (axes.find(x => x.id === b)?.number ?? 99),
    );
    const count =
      v.total > v.hits.length
        ? this.t('inst.pedagogy.cat.search.firstOf', { n: v.hits.length, total: v.total })
        : this.t('inst.pedagogy.cat.search.matches', { n: v.total });
    return html`<p class="ia-muted pc-count" role="status">${count}</p>
      ${
        !v.hits.length
          ? this.muted(this.t('inst.pedagogy.cat.search.none'))
          : order.map(axisId => {
              const id = 'pc-g-' + axisId;
              return html`<section aria-labelledby=${id} class="pc-group">
                <h2 id=${id}>${this.#axisName(axisId)}</h2>
                <ul class="ia-list">
                  ${(groups.get(axisId) ?? []).map(
                    h =>
                      html`<li>
                        <a class="ia-item pc-hit" href=${c ? c.href('catalog.term', { term: h.term.id }) : '#'} data-term=${h.term.id}>
                          <span class="pc-split"
                            ><b class="pc-name">${this.tx(h.term.name)}</b
                            >${h.term.evidence || h.term.axis === 'myth' ? this.evidence(h.term.evidence, h.term.axis) : nothing}</span
                          >
                        </a>
                      </li>`,
                  )}
                </ul>
              </section>`;
            })
      }`;
  }
}
