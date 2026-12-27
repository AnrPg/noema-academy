/**
 * #/inst/qa/templates — the quality-assurance templates as a plugin catalogue (docs/adr/106, 103; the owner's choice C):
 * one tile per template (its standard, its title in the interface's language, its fields, its languages, how many of
 * its figures this institution can give today). A tile opens its sections and fields: where each figure comes from,
 * required or not, counted over learners (hidden under the minimum group) — and runs an export with it. The templates are
 * built in and versioned with the app (docs/adr/106): nothing to install or switch on here.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { QaScreen, type Source, type Template } from './qa-kit.ts';

export class QaTemplates extends QaScreen {
  static override properties = { ...QaScreen.properties, open: { state: true }, find: { state: true } };
  declare open: string;
  declare find: string;
  #data = new InstLoad(this, async ctx => {
    const r = await ctx.ops.reportListQaTemplates({ tenantId: ctx.tenant.id });
    const asked = typeof ctx.query['template'] === 'string' ? ctx.query['template'] : '';
    if (!this.open && r.templates.some(t => t.id === asked)) this.open = asked;
    return r;
  });

  constructor() {
    super();
    this.open = '';
    this.find = '';
  }

  /** the fields this institution can give today: their source is on */
  #ready(t: Template, sources: readonly Source[]): number {
    const on = new Set(sources.filter(s => s.available).map(s => s.source));
    return t.fields.filter(f => f.source !== 'manual' && on.has(f.source)).length;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 qa-templates">
      <div class="ia-head">
        <h1>${this.w('templates.title')}</h1>
        <a class="ia-btn qa-run-link" href=${c.href('qa.run')}>${icon('report')}<span>${this.w('templates.run')}</span></a>
      </div>
      <p class="p5-sub">${this.w('templates.lead')} ${instTip(k => this.t(k), this.w('templates.tip'))}</p>
      ${this.#data.render(this.i18n, ({ templates, sources, minGroup }) => {
        const q = this.find.trim().toLocaleLowerCase();
        const shown = templates.filter(
          t => !q || [t.standard.name, t.standard.version, this.local(t.title)].some(x => x.toLocaleLowerCase().includes(q)),
        );
        const open = templates.find(t => t.id === this.open);
        return html`<div class="ia-field qa-find">
            <label for="qa-find">${this.w('templates.find')}</label>
            <input
              id="qa-find"
              type="search"
              .value=${this.find}
              @input=${(e: Event) => {
                this.find = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          ${
            shown.length
              ? html`<div class="p5-tiles qa-tiles">
                  ${shown.map(t => {
                    const ready = this.#ready(t, sources);
                    return html`<button
                      type="button"
                      class="p5-tile qa-tile"
                      data-template=${t.id}
                      aria-pressed=${t.id === this.open ? 'true' : 'false'}
                      @click=${() => {
                        this.open = t.id === this.open ? '' : t.id;
                      }}
                    >
                      <span class="ia-row p5-split"
                        ><b>${this.templateName(t, t.id)}</b><span class="p5-chip p5-ok">${this.w('templates.builtIn')}</span></span
                      >
                      <span>${this.local(t.title)}</span>
                      <span class="ia-muted"
                        >${this.w('templates.sections', { n: t.sections.length })} · ${this.w('count.fields', { n: t.fields.length })} ·
                        ${this.i18n.format.list(t.locales.map(l => this.i18n.format.language(l)))}</span
                      >
                      <span class="ia-muted">${this.w('templates.ready', { n: ready, total: t.fields.length })}</span>
                    </button>`;
                  })}
                </div>`
              : html`<p class="ia-muted">${this.w('templates.noMatch')}</p>`
          }
          ${open ? this.#detail(c, open, sources, minGroup) : nothing}`;
      })}
    </section>`;
  }

  #detail(ctx: InstContext, t: Template, sources: readonly Source[], minGroup: number): TemplateResult {
    const on = new Set(sources.filter(s => s.available).map(s => s.source));
    return html`<div class="p5-block qa-detail" data-template=${t.id}>
      <div class="ia-row p5-split">
        <h2 class="p5-h">${this.local(t.title)}</h2>
        <a class="ia-btn p5-main qa-use" href=${ctx.href('qa.run', {}, { template: t.id })}
          >${icon('report')}<span>${this.w('templates.use')}</span></a
        >
      </div>
      <p class="ia-muted">
        ${this.w('templates.version', { version: t.version })} ·
        <a href=${t.standard.url} target="_blank" rel="noopener noreferrer"
          >${this.w('templates.standard', { name: t.standard.name, version: t.standard.version })}</a
        >
      </p>
      ${t.sections.map(sec => {
        const fields = t.fields.filter(f => f.section === sec.id);
        return fields.length
          ? html`<section class="qa-sec" data-section=${sec.id}>
              <h3 class="p5-sub">${sec.id} · ${this.local(sec.title)}</h3>
              <ul class="ia-list">
                ${fields.map(
                  f =>
                    html`<li class="ia-item qa-tfield" data-key=${f.key}>
                      <span class="ia-row p5-split"
                        ><b>${this.fieldName(f)}</b
                        ><span class="ia-row"
                          >${f.required ? html`<span class="p5-chip">${this.w('gap.required')}</span>` : nothing}${
                            f.source === 'manual'
                              ? html`<span class="p5-chip p5-warn">${this.t('inst.qa.reason.manual')}</span>`
                              : on.has(f.source)
                                ? html`<span class="p5-chip p5-ok">${this.w('templates.available')}</span>`
                                : html`<span class="p5-chip p5-bad">${this.t('inst.qa.reason.switched_off')}</span>`
                          }</span
                        ></span
                      >
                      <span class="ia-muted"
                        >${this.source(f.source)} ·
                        ${this.t('inst.qa.unit.' + f.unit)}${
                          f.learners
                            ? html` ·
                              ${this.w('templates.learners')}${instTip(k => this.t(k), this.w('templates.learnersTip', { n: minGroup }))}`
                            : nothing
                        }</span
                      >
                    </li>`,
                )}
              </ul>
            </section>`
          : nothing;
      })}
    </div>`;
  }
}
