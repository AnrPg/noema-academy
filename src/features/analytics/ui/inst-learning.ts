/**
 * #/inst/reports/learning — learning across the school (docs/adr/096, UI-4 "School-wide learning": A, the goal coverage
 * table, is the default; B, the heat map of units × outcomes, and C, the trend over the term, are its other views,
 * ?view=coverage|heatmap|trend). report.get_programme_learning over a unit: how the classes teach, set work on and examine
 * each outcome, where the learners stand (only units above the classes, groups of at least 5 from more than one teacher:
 * else "hidden" with the reason), the gaps as suggestions. Outcomes in the school's order, never sorted by a result; no
 * teacher is ranked. For the managers and whoever's unit role allows `learning.overview`.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { hiddenCell, shareBar, viewOf, viewSwitch } from './inst-p4.ts';
import { ReportsScreen, unitsAndTerms } from './inst-base.ts';

export const LEARNING_VIEWS = ['coverage', 'heatmap', 'trend'] as const;
type View = (typeof LEARNING_VIEWS)[number];

export class ReportsLearning extends ReportsScreen {
  #unit = '';
  #outcome = '';
  #base = new InstLoad(this, unitsAndTerms);
  #data = new InstLoad(this, ctx =>
    ctx.ops.reportGetProgrammeLearning({
      tenantId: ctx.tenant.id,
      view: this.#view,
      ...(this.#unit ? { unitId: this.#unit } : {}),
      ...(this.#outcome && this.#view === 'trend' ? { outcomeId: this.#outcome } : {}),
    }),
  );

  get #view(): View {
    return viewOf(this.ctx?.query ?? {}, LEARNING_VIEWS) as View;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = this.#view;
    const why = (h: string | undefined): TemplateResult =>
      hiddenCell((k, p) => this.t(k, p), this.t('inst.programme.hidden.' + (h ?? 'few_learners')));
    return html`<section class="ia-page ia-p4 ia-reports rp-learning">
      <div class="ia-head"><h1>${this.r('learning.title')}</h1></div>
      ${this.#base.render(this.i18n, base =>
        this.pickers({ units: base.units, terms: [] }, this.#unit || base.units[0]?.id || '', '', u => {
          this.#unit = u;
          void this.#data.reload();
        }),
      )}
      ${viewSwitch(
        this.r('learning.views'),
        LEARNING_VIEWS.map(v => ({ key: v, label: this.t('inst.programme.view.' + v) })),
        view,
        v => {
          c.go(c.href('reports.learning', {}, v === 'coverage' ? {} : { view: v }));
        },
      )}
      ${this.#data.render(this.i18n, d => {
        if (d.pending) return html`<p class="ia-muted" data-state="pending">${this.t('inst.programme.pending')}</p>`;
        const note = html`${d.run?.stale ? html`<p class="ia-muted">${this.t('inst.programme.stale')}</p>` : nothing}
          <p class="p4-note">${this.t('inst.programme.never_ranked')}</p>`;
        if (view === 'heatmap') {
          const cols = d.columns ?? [];
          return html`<div class="p4-heat" tabindex="0" role="region" aria-label=${this.t('inst.programme.view.heatmap')}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">${this.word('unit')}</th>
                    ${cols.map(o => html`<th scope="col" title=${o.text}>${o.code || o.text}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${(d.units ?? []).map(
                    u =>
                      html`<tr>
                        <th scope="row">${u.name}</th>
                        ${cols.map(o => {
                          const cell = (d.cells ?? []).find(x => x.unitId === u.id && x.outcomeId === o.id);
                          if (!cell) return html`<td>—</td>`;
                          if (cell.hidden || cell.mastered === undefined) return html`<td>${why(cell.hidden)}</td>`;
                          return html`<td class="p4-h" style=${styleMap({ '--p4-h': String(cell.mastered / 10_000) })}>
                            ${this.pct(cell.mastered / 10_000)}
                          </td>`;
                        })}
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>
            ${note}`;
        }
        if (view === 'trend') {
          const s = (d.series ?? [])[0];
          return html`<div class="p4-field rp-outcome">
              <label for="rp-oc">${this.r('learning.outcome')}</label>
              <select
                id="rp-oc"
                @change=${(e: Event) => {
                  this.#outcome = (e.target as HTMLSelectElement).value;
                  void this.#data.reload();
                }}
              >
                <option value="">${this.r('learning.allOutcomes')}</option>
                ${(d.columns ?? []).map(o => html`<option value=${o.id} ?selected=${o.id === this.#outcome}>${[o.code, o.text].filter(Boolean).join(' · ')}</option>`)}
              </select>
            </div>
            ${
              !s || s.hidden
                ? why(s?.hidden)
                : html`<ul class="ia-list rp-trend">
                    ${s.weeks.map(w => {
                      const all = w.mastered + w.developing + w.notYet + w.none;
                      return html`<li>
                        ${shareBar(this.r('learning.week', { n: w.week, when: this.date(w.from) }), all ? w.mastered / all : 0, this.r('learning.masteredOf', { n: w.mastered, of: all }))}
                      </li>`;
                    })}
                  </ul>`
            }${note}`;
        }
        if (d.unit.kind === 'class') return html`<p class="ia-muted">${this.t('inst.programme.problem.class_unit')}</p>`;
        return html`<div class="p4-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">${this.t('inst.reports.column.outcomes')}</th>
                  <th scope="col">${this.t('inst.programme.column.taught')}</th>
                  <th scope="col">${this.t('inst.programme.column.assigned')}</th>
                  <th scope="col">${this.t('inst.programme.column.examined')}</th>
                  <th scope="col">${this.t('inst.reports.column.mastered')}</th>
                </tr>
              </thead>
              <tbody>
                ${(d.outcomes ?? []).map(
                  o =>
                    html`<tr data-outcome=${o.outcome.id}>
                      <th scope="row">
                        ${[o.outcome.code, o.outcome.text].filter(Boolean).join(' · ')}
                        ${o.gaps.length ? html`<span class="ia-row">${o.gaps.map(g => html`<span class="ia-pill p4-warn">${this.t('inst.programme.gap.' + g)}</span>`)}</span>` : nothing}
                      </th>
                      <td data-label=${this.t('inst.programme.column.taught')}>${this.r('ofClasses', { n: o.taught, of: o.classes })}</td>
                      <td data-label=${this.t('inst.programme.column.assigned')}>
                        ${this.r('ofClasses', { n: o.assigned, of: o.classes })}
                      </td>
                      <td data-label=${this.t('inst.programme.column.examined')}>
                        ${this.r('ofClasses', { n: o.examined, of: o.classes })}
                      </td>
                      <td data-label=${this.t('inst.reports.column.mastered')}>
                        ${o.result?.shares ? html`<span class="ia-pill ${o.result.shares.mastered >= 5000 ? 'p4-ok' : 'p4-warn'}">${this.pct(o.result.shares.mastered / 10_000)}</span>` : o.result?.hidden ? why(o.result.hidden) : html`<span class="ia-muted">${this.t('inst.programme.state.none')}</span>`}
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>
          ${note}`;
      })}
    </section>`;
  }
}
