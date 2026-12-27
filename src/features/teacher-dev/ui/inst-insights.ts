/**
 * #/inst/teaching/training/insights — what happened in the teacher's classes after the pedagogy choices of the lessons
 * they reflected on (docs/adr/099, tdev.get_insights): for each catalogue term, the lessons with it against those without,
 * on three measures (remembered about a week later, errors on the day, active in the week after), each with its
 * difference, its 95 % interval and its sample. An indication, not a cause; small samples are held back with the reason.
 * These describe the classes' answers, never the teacher: no score of the teacher.
 *
 * The owner's layout (phase 6 choices, "B · One table"): terms in rows, the three measures in columns, each cell its
 * difference in points with the interval and n; a cell whose interval holds zero is grey (no clear difference); a term
 * held back everywhere is in a fold with its reasons. How it is computed is behind the ⓘ. Under 600 px the table
 * becomes cards (the training sheet's `.it-table`).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetInsightsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { INSIGHT_MEASURES } from '../../../contracts/tdev-reflection.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { linkBtn, muted, row } from './inst-base.ts';
import { Train6Screen } from './inst-home-kit.ts';
import { nameIn, termsNamed, type Names } from './inst-terms.ts';

type Insights = TdevGetInsightsOutput;
type Indication = Insights['indications'][number];

/** basis points of a share as signed whole points: 900 → "+9", −600 → "−6" */
const points = (bp: number): string => {
  const p = Math.round(bp / 100);
  return (p > 0 ? '+' : p < 0 ? '−' : '') + String(Math.abs(p));
};

export class TrainingInsights extends Train6Screen {
  #data = new InstLoad(this, async ctx => {
    const insights = await ctx.ops.tdevGetInsights({ tenantId: ctx.tenant.id, locale: this.locale });
    const names = await termsNamed(
      ctx,
      insights.indications.map(x => x.term),
    );
    return { insights, names };
  });

  #cell(x: Indication | undefined, label: string): TemplateResult {
    if (!x?.shown || x.difference === undefined || !x.differenceRange)
      return html`<td data-label=${label} class="it6-cell it6-unclear">
        <span>—</span>
        ${x?.heldBack ? html`<span class="ia-muted"> ${this.t('inst.tdev.t6home.insights.heldShort')}</span>` : nothing}
      </td>`;
    const lo = x.differenceRange[0] ?? 0,
      hi = x.differenceRange[1] ?? 0;
    const clear = !(lo <= 0 && hi >= 0);
    const n = x.with.n + x.without.n;
    return html`<td data-label=${label} class=${clear ? 'it6-cell' : 'it6-cell it6-unclear'} data-clear=${String(clear)}>
      <b>${points(x.difference)}</b>
      <span class="ia-muted">${this.t('inst.tdev.t6home.insights.band', { low: points(lo), high: points(hi) })}</span><br /><span
        class="ia-muted"
        >${this.t('inst.tdev.t6home.insights.n', { n })}</span
      >
    </td>`;
  }

  #table(d: Insights, names: ReadonlyMap<string, Names | null>): TemplateResult {
    const locale = this.i18n.locale();
    const terms = [...new Set(d.indications.map(x => x.term))];
    const shown = terms.filter(t => d.indications.some(x => x.term === t && x.shown));
    const held = terms.filter(t => !shown.includes(t));
    const name = (t: string): string => nameIn(names.get(t), locale, t);
    const by = (t: string, m: string): Indication | undefined => d.indications.find(x => x.term === t && x.measure === m);
    const termLabel = this.t('inst.tdev.t6home.insights.term');
    return html`${
      shown.length
        ? html`<table class="it-table it6-insights">
            <caption class="ia-muted">
              ${this.t('inst.tdev.t6home.insights.caption')}
            </caption>
            <thead>
              <tr>
                <th scope="col">${termLabel}</th>
                ${INSIGHT_MEASURES.map(m => html`<th scope="col">${this.t('inst.tdev.insight.measure.' + m)}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${shown.map(t => {
                const lessons = Math.max(...d.indications.filter(x => x.term === t).map(x => x.with.lessons));
                return html`<tr data-term=${t}>
                  <th scope="row" data-label=${termLabel}>
                    ${name(t)}<br /><span class="ia-muted">${this.t('inst.tdev.t6home.insights.lessons', { n: lessons })}</span>
                  </th>
                  ${INSIGHT_MEASURES.map(m => this.#cell(by(t, m), this.t('inst.tdev.insight.measure.' + m)))}
                </tr>`;
              })}
            </tbody>
          </table>`
        : muted(this.t('inst.tdev.t6home.insights.noneShown'))
    }
    ${muted(this.t('inst.tdev.t6home.insights.grey'))}
    ${
      held.length
        ? html`<details class="it6-held">
            <summary>${this.t('inst.tdev.t6home.insights.held', { n: held.length })}</summary>
            <ul class="ia-list">
              ${held.map(t => {
                const why = [...new Set(d.indications.filter(x => x.term === t && x.heldBack).map(x => x.heldBack ?? ''))];
                return html`<li class="ia-item">
                  <b>${name(t)}</b>
                  ${why.map(r => html`<span class="ia-muted">${this.t('inst.tdev.insight.held.' + r)}</span>`)}
                </li>`;
              })}
            </ul>
          </details>`
        : nothing
    }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it6 it6-insights-page">
      ${this.head(this.t('inst.tdev.t6home.insights.title'))}
      ${this.show(this.#data, ({ insights: d, names }) => {
        if (!d.indications.length)
          return html`${muted(this.t('inst.tdev.t6home.insights.empty'))}
          ${row(linkBtn(this.t('inst.tdev.t6home.reflect.title'), 'bulb', c.href('training.reflect'), true))}`;
        return html`<p class="ia-muted">
            ${this.t('inst.tdev.t6home.insights.lead', { lessons: d.lessons, classes: d.classes })}
            ${instTip(this.t.bind(this), this.t('inst.tdev.t6home.insights.how'))}
          </p>
          ${this.#table(d, names)}
          <p class="it-quote">${this.t(d.notice)}</p>`;
      })}
    </section>`;
  }
}
