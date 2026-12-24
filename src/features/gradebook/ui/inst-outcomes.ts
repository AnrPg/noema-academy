/**
 * #/inst/grades/class/:classId/outcomes[?learnerId=] — progress on learning outcomes (docs/adr/045):
 * report.get_outcome_progress — per learner and outcome the mean of the entries tagged with it, mastered at or above the
 * class's threshold. A class's teachers and managers see every learner; a learner their own; a guardian their child's.
 */
import { html, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { bar, classTitles, GradesScreen } from './inst-common.ts';
import { BP } from './inst-view.ts';

export class GradesOutcomes extends GradesScreen {
  #data = new InstLoad(this, async ctx => {
    const classId = ctx.params['classId'] ?? '',
      learnerId = ctx.query['learnerId'];
    const [progress, titles] = await Promise.all([
      ctx.ops.reportGetOutcomeProgress(learnerId ? { tenantId: ctx.tenant.id, classId, learnerId } : { tenantId: ctx.tenant.id, classId }),
      classTitles(ctx),
    ]);
    await ctx.people.load(progress.learners.map(l => l.learnerId));
    return { progress, titles };
  });

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '';
    const pct = (bp: number): string => this.i18n.format.percent(bp / BP, { maximumFractionDigits: 0 });
    return html`<section class="ia-page ia-grades gr-outcomes">
      ${this.#data.render(
        this.i18n,
        ({ progress: p, titles }) =>
          html`<div class="ia-head">
              <h1>${this.g('outcomes.title', { class: this.classTitle(titles, classId) })}</h1>
              <span class="ia-pill">${this.g('outcomes.mastery', { pct: pct(p.mastery) })}</span>
            </div>
            ${p.learners.map(
              l =>
                html`<section class="ia-card gr-sec" data-learner=${l.learnerId}>
                  <h2>${this.who(l.learnerId)}</h2>
                  ${
                    l.outcomes.length
                      ? html`<ul class="ia-list">
                          ${l.outcomes.map(
                            o =>
                              html`<li class="gr-sec" data-outcome=${o.outcome}>
                                <span class="ia-row"
                                  ><b>${o.outcome}</b><span>${pct(o.mean)}</span
                                  ><span class=${o.mastered ? 'ia-pill gr-ok' : 'ia-pill'}
                                    >${this.t(o.mastered ? 'inst.grades.outcomes.mastered' : 'inst.grades.outcomes.notYet')}</span
                                  ><span class="ia-muted">${this.g('learner.entries', { n: o.entries })}</span></span
                                >
                                ${bar(o.mean / BP)}
                              </li>`,
                          )}
                        </ul>`
                      : html`<p class="ia-muted">${this.g('outcomes.none')}</p>`
                  }
                </section>`,
            )}`,
        { when: ({ progress: p }) => !p.learners.length, text: this.g('outcomes.empty') },
      )}
    </section>`;
  }
}
