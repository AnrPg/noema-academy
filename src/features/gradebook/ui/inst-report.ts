/**
 * #/inst/grades/report/:reportId — a sent progress report as the family reads it (docs/adr/091, UI-4 "Progress reports
 * for families"): the learner and the guardians it went to open it from its notification (grades.report). The period, the
 * final grade, goals, attendance and work, and the teacher's comment — never who drafted or approved it. The class's
 * staff read the same report here.
 */
import { html, type TemplateResult } from 'lit';
import { adoptInstCss, InstLoad } from '../../../ui/screens/inst/kit.ts';
import { P4_CSS } from '../../analytics/ui/inst-p4.ts';
import { classTitles, GradesScreen } from './inst-common.ts';
import { familyCard, type WireReport } from './inst-reports.ts';

export class GradesReport extends GradesScreen {
  #data = new InstLoad(this, async ctx => {
    const [r, titles] = await Promise.all([
      ctx.ops.gradeGetReport({ tenantId: ctx.tenant.id, reportId: ctx.params['reportId'] ?? '' }),
      classTitles(ctx),
    ]);
    const report = r.report as unknown as WireReport;
    await ctx.people.load([report.learnerId]);
    return { report, titles };
  });

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-p4', P4_CSS);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const st = this.#data.state;
    return html`<section class="ia-page ia-grades ia-p4 gr-sent">
      ${st.kind === 'error' ? this.failedHead() : ''}
      ${this.#data.render(this.i18n, ({ report: r, titles }) => {
        const guardian = c.can('guardian') && r.learnerId !== c.person;
        return html`<div class="ia-head">
            <h1>${this.g('reports.sentTitle', { learner: this.who(r.learnerId), class: this.classTitle(titles, r.classId) })}</h1>
            ${r.sentAt ? html`<span class="ia-muted">${this.g('reports.sentOn', { when: this.date(r.sentAt) })}</span>` : ''}
          </div>
          <div class="ia-card">
            ${familyCard(
              (k, p) => this.t(k, p),
              x => this.i18n.format.percent(x, { maximumFractionDigits: 0 }),
              r,
              guardian ? 'guardian' : 'learner',
            )}
          </div>`;
      })}
    </section>`;
  }
}
