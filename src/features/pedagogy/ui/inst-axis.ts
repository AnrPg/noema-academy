/**
 * One axis of the pedagogy catalogue (UI-3, docs/adr/055). The owner's layout (phase 3 choices, "C · Cards with a summary
 * line"): the axis's number and name, the question it answers (its summary in an ⓘ), a row of chips that filters the
 * terms — All, each sub-axis, "Needs item data" (a term that asks something of every item) — and each term a card with
 * its name, its evidence and the first sentence of its summary, opening the term. `?sub=<sub-axis>` or `?sub=needs` opens
 * one filter, and a chip pressed writes it there. Data: pedagogy.get_axis.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PedagogyGetAxisInput, PedagogyGetAxisOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { CatalogScreen } from './inst-base.ts';

type Axis = PedagogyGetAxisInput['axis'];
/** the chip of the terms that need item data */
const NEEDS = 'needs';

export class CatalogAxis extends CatalogScreen {
  #data = new InstLoad(this, ctx => ctx.ops.pedagogyGetAxis({ axis: (ctx.params['axis'] ?? '') as Axis }));
  #filter: string | null = null;

  #chosen(d: PedagogyGetAxisOutput): string {
    const want = this.#filter ?? this.ctx?.query['sub'] ?? '';
    return want === NEEDS || d.axis.subAxes.some(s => s.id === want) ? want : '';
  }

  /** another address (Back, Forward, a link): the chip starts from its ?sub= again */
  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    super.willUpdate(changed);
    if (changed.has('ctx')) this.#filter = null;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-cat pc-axis-page">${this.loaded(this.#data, d => this.#page(d), true)}</section>`;
  }

  #page(d: PedagogyGetAxisOutput): TemplateResult {
    const { body, note } = this.withNote(() => this.#body(d));
    return html`${body}${note}`;
  }

  #body(d: PedagogyGetAxisOutput): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const chosen = this.#chosen(d);
    const chips: { id: string; label: TemplateResult | string; n: number }[] = [
      { id: '', label: this.t('inst.pedagogy.cat.axis.all'), n: d.terms.length },
      ...d.axis.subAxes.map(s => ({ id: s.id, label: this.tx(s.name), n: d.terms.filter(x => x.subAxis === s.id).length })),
      { id: NEEDS, label: this.t('inst.pedagogy.cat.axis.needs'), n: d.terms.filter(x => x.needs > 0).length },
    ].filter(x => x.id === '' || x.n > 0);
    const terms = d.terms
      .filter(x => (chosen === '' ? true : chosen === NEEDS ? x.needs > 0 : x.subAxis === chosen))
      .slice()
      .sort((a, b) => this.plain(a.name).localeCompare(this.plain(b.name), this.i18n.locale()));
    const summary = this.plain(d.axis.summary);
    return html`<h1>${this.axisLine(d.axis)}</h1>
      <p class="pc-question">${this.tx(d.axis.question)} ${summary ? instTip(k => this.t(k), this.rich(d.axis.summary)) : nothing}</p>
      ${
        chips.length > 1
          ? html`<div class="pc-chips" role="group" aria-label=${this.t('inst.pedagogy.cat.axis.filter')}>
              ${chips.map(
                x =>
                  html`<button
                    type="button"
                    class="pc-chip"
                    data-sub=${x.id || 'all'}
                    aria-pressed=${chosen === x.id ? 'true' : 'false'}
                    @click=${() => {
                      this.#filter = x.id;
                      this.keepInAddress('catalog.axis', { sub: x.id });
                      this.requestUpdate();
                    }}
                  >
                    ${x.label} · ${this.i18n.format.number(x.n)}
                  </button>`,
              )}
            </div>`
          : nothing
      }
      <p class="ia-muted" role="status">${this.t('inst.pedagogy.cat.terms', { n: terms.length })}</p>
      <ul class="ia-list pc-terms">
        ${terms.map(
          x =>
            html`<li>
              <a class="ia-card pc-term" href=${c.href('catalog.term', { term: x.id })} data-term=${x.id}>
                <span class="pc-split"
                  ><b class="pc-name">${this.tx(x.name)}</b
                  >${x.evidence || d.axis.id === 'myth' ? this.evidence(x.evidence, x.axis) : nothing}</span
                >
                ${x.line ? html`<span class="ia-muted pc-line">${this.tx(x.line)}</span>` : nothing}
              </a>
            </li>`,
        )}
      </ul>`;
  }
}
