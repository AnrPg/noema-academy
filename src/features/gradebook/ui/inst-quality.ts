/**
 * #/inst/grades/quality[?classId=&subject=] — content quality from learners' mistakes (docs/adr/048), for a class's
 * teachers and the managers: library.get_distractor_stats. Without a subject, the subjects analysed (a class's, or the
 * whole tenant's for a manager); with one, the flagged exercises and their options. Counts and shares only; an exercise
 * answered by fewer than five learners is not shown (the server counts it as hidden). A flag is a sign to check, nothing more.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { classTitles, GradesScreen, linkBtn } from './inst-common.ts';
import { BP } from './inst-view.ts';

export class GradesQuality extends GradesScreen {
  #data = new InstLoad(this, async ctx => {
    const classId = ctx.query['classId'],
      subject = ctx.query['subject'];
    const manager = ctx.can('owner', 'admin');
    const titles = await classTitles(ctx);
    // a teacher reads a class's statistics: without a class, they choose one of theirs
    if (!classId && !manager) return { titles, stats: null };
    const stats = await ctx.ops.libraryGetDistractorStats({
      tenantId: ctx.tenant.id,
      ...(classId ? { classId } : {}),
      ...(subject ? { subject, flaggedOnly: true } : {}),
    });
    return { titles, stats };
  });

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.query['classId'],
      subject = c.query['subject'];
    const f = this.i18n.format;
    const pct = (bp: number): string => f.percent(bp / BP, { maximumFractionDigits: 0 });
    const q = (extra: Record<string, string>): Record<string, string> => ({ ...(classId ? { classId } : {}), ...extra });
    return html`<section class="ia-page ia-grades gr-quality">
      <div class="ia-head">
        <h1>${this.g('quality.title')}</h1>
        <noema-tip topic=${this.g('quality.title')}>${this.g('quality.about')}</noema-tip>
      </div>
      ${this.#data.render(this.i18n, ({ titles, stats: s }) => {
        if (!s)
          return html`<p class="ia-muted">${this.g('quality.pickClass')}</p>
            <ul class="ia-list">
              ${[...titles].map(
                ([id, title]) => html`<li><a class="ia-item" href=${c.href('grades.quality', {}, { classId: id })}>${title}</a></li>`,
              )}
            </ul>`;
        const scope = html`<p class="ia-muted">
          ${classId ? this.classTitle(titles, classId) : this.g('quality.tenant')}${subject ? html` · <b>${subject}</b>` : nothing}
        </p>`;
        if (!subject)
          return html`${scope}
          ${
            s.subjects?.length
              ? html`<ul class="ia-list">
                  ${s.subjects.map(
                    x =>
                      html`<li>
                        <a class="ia-item" href=${c.href('grades.quality', {}, q({ subject: x.subject }))}
                          ><b>${x.subject}</b
                          ><span class="ia-muted"
                            >${this.g('quality.subjectLine', { learners: x.learners, answers: x.answers, hidden: x.hidden })}</span
                          ></a
                        >
                      </li>`,
                  )}
                </ul>`
              : html`<p class="ia-muted">${this.g('quality.noSubjects')}</p>`
          }`;
        const items = s.items ?? [];
        return html`${scope} ${linkBtn(c.href('grades.quality', {}, q({})), 'back', this.g('quality.subjects'))}
        ${
          s.learners !== undefined
            ? html`<p class="ia-muted">
                ${this.g('quality.subjectLine', { learners: s.learners, answers: s.answers ?? 0, hidden: s.hidden ?? 0 })}
              </p>`
            : nothing
        }
        ${
          items.length
            ? html`<ul class="ia-list">
                ${items.map(
                  it =>
                    html`<li class="ia-item" data-item=${it.item}>
                      <span class="ia-row"
                        ><b>${it.item}</b
                        >${it.voided ? html`<span class="ia-pill gr-warn">${this.g('quality.voided')}</span>` : nothing}${it.flags.map(
                          fl => html`<span class="ia-pill">${this.g('flag.' + fl)}</span>`,
                        )}</span
                      >
                      <span class="ia-muted"
                        >${this.g('quality.itemLine', { n: it.n, p: pct(it.p), d: f.number(it.d / BP, { maximumFractionDigits: 2 }) })}</span
                      >
                      <ul class="ia-list">
                        ${it.options
                          .filter(o => o.key || o.flags.length)
                          .map(
                            o =>
                              html`<li class="ia-row">
                                <span>${o.key ? this.g('quality.key', { option: o.option }) : o.option}</span
                                ><span class="ia-muted"
                                  >${this.g('quality.optionLine', { share: pct(o.share), upper: pct(o.upper), lower: pct(o.lower) })}</span
                                >${o.flags.map(fl => html`<span class="ia-pill">${this.g('flag.' + fl)}</span>`)}
                              </li>`,
                          )}
                      </ul>
                    </li>`,
                )}
              </ul>`
            : html`<p class="ia-muted">${this.g('quality.noFlags')}</p>`
        }`;
      })}
    </section>`;
  }
}
