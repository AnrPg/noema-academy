/**
 * The pedagogy catalogue's home (UI-3, docs/adr/055). The owner's layout (phase 3 choices, "A · Four families, axis
 * rows"): the title with Search beside it, the release and its number of terms (what a release is in an ⓘ), then a
 * heading per family of axes and each axis a row with its number, its name and how many terms it has, opening the axis.
 * Data: pedagogy.list_axes.
 */
import { html, type TemplateResult } from 'lit';
import type { PedagogyListAxesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { CatalogScreen, FAMILIES } from './inst-base.ts';

export class CatalogHome extends CatalogScreen {
  #data = new InstLoad(this, ctx => ctx.ops.pedagogyListAxes({}));

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const t = (k: string, p?: Record<string, string | number>): string => this.t(k, p);
    return html`<section class="ia-page ia-cat pc-home">
      <div class="ia-head">
        <h1>${t('inst.pedagogy.cat.home.title')}</h1>
        <a class="ia-btn pc-to-search" href=${c.href('catalog.search')}
          >${icon('search')}<span>${t('inst.pedagogy.cat.search.open')}</span></a
        >
      </div>
      ${this.loaded(this.#data, d => {
        const { body, note } = this.withNote(() => this.#body(d));
        return html`${body}${note}`;
      })}
    </section>`;
  }

  #body(d: PedagogyListAxesOutput): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<p class="ia-muted pc-release">
        ${this.t('inst.pedagogy.cat.home.release', { version: d.release.version, n: d.counts.terms })}
        ${instTip(k => this.t(k), this.t('inst.pedagogy.cat.home.releaseTip'))}
      </p>
      ${FAMILIES.map(f => {
        const axes = d.axes.filter(a => a.family === f).sort((a, b) => a.number - b.number);
        if (!axes.length) return html``;
        const id = 'pc-fam-' + f;
        return html`<section aria-labelledby=${id} class="pc-family">
          <h2 id=${id}>${this.t('inst.pedagogy.cat.family.' + f)}</h2>
          <ul class="ia-list">
            ${axes.map(
              a =>
                html`<li>
                  <a class="ia-item pc-axis" href=${c.href('catalog.axis', { axis: a.id })} data-axis=${a.id}>
                    <span class="pc-split">
                      <span class="pc-lead"
                        ><span class="pc-no">${this.i18n.format.number(a.number)}</span><b class="pc-name">${this.tx(a.name)}</b></span
                      >
                      <span class="ia-muted">${this.t('inst.pedagogy.cat.terms', { n: a.terms })}</span>
                    </span>
                  </a>
                </li>`,
            )}
          </ul>
        </section>`;
      })}`;
  }
}
