/**
 * #/inst/grades/class/:classId — a class's gradebook for its teachers and the managers (docs/adr/045): grade.get_gradebook
 * as a table (per-learner cards on a narrow screen), each category's mean and the final grade in the class's scale as the
 * server works them out; the way to record a grade, set up categories and the scale, lock a period, see outcomes. A class
 * linked to a learning platform has a column per piece of work it sends grades to, each cell with its mark (docs/adr/103,
 * LtiMarks), after the final grade.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instEmpty, InstLoad } from '../../../ui/screens/inst/kit.ts';
import { LtiMarks, ltiStatus } from '../../integrations/ui/inst-lms-marks.ts';
import { bookAndTitles, GradesScreen, linkBtn } from './inst-common.ts';

export class GradesBook extends GradesScreen {
  #data = new InstLoad(this, ctx => bookAndTitles(ctx));
  #lti = new InstLoad(this, ctx => ltiStatus(ctx, ctx.params['classId'] ?? ''));
  #marks = new LtiMarks(this);

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '';
    const p = { classId };
    const link = (screen: string, ico: Parameters<typeof icon>[0], key: string): TemplateResult =>
      linkBtn(c.href(screen, p), ico, this.t(key));
    return html`<section class="ia-page ia-grades gr-bookpage">
      ${this.#data.render(this.i18n, ({ book: b, titles }) => {
        const g = b.gradebook;
        const head = html`<div class="ia-head">
          <h1>${this.g('book.title', { class: this.classTitle(titles, classId) })}</h1>
          ${
            g
              ? html`<span class="ia-row"
                  ><span class="ia-pill">${b.scale?.name ?? g.scale}</span>${
                    g.lockedUntil
                      ? html`<span class="ia-pill gr-warn"
                          >${icon('lock')} ${this.g('book.locked', { when: this.date(g.lockedUntil) })}</span
                        >`
                      : nothing
                  }</span
                >`
              : nothing
          }
        </div>`;
        if (!g)
          return html`${head}${instEmpty(this.g('book.none'), {
            label: this.g('setup.title'),
            run: () => {
              c.go(c.href('grades.setup', p));
            },
          })}`;
        const cats = g.categories;
        const lti = this.#lti.value ?? null;
        return html`${head}
          <div class="ia-actions gr-links">
            ${link('grades.record', 'plus', 'inst.grades.record.title')} ${link('grades.setup', 'settings', 'inst.grades.setup.short')}
            ${link('grades.lock', 'lock', 'inst.grades.lock.short')} ${link('grades.outcomes', 'target', 'inst.grades.outcomes.short')}
            ${linkBtn(c.href('grades.quality', {}, { classId }), 'flag', this.g('quality.short'))}
          </div>
          ${
            b.learners.length
              ? html`<div class="gr-book">
                  <table>
                    <caption class="ia-muted">
                      ${this.g('book.caption', {
                        categories: this.i18n.format.list(cats.map(k => this.g('book.weight', { name: k.name, weight: k.weight }))),
                      })}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">${this.g('book.learner')}</th>
                        ${cats.map(k => html`<th scope="col">${k.name}</th>`)}
                        <th scope="col">${this.g('book.final')}</th>
                        ${lti ? this.#marks.columns(lti).map(li => this.#marks.head(lti, li)) : nothing}
                      </tr>
                    </thead>
                    <tbody>
                      ${b.learners.map(
                        l =>
                          html`<tr data-learner=${l.learnerId}>
                            <th scope="row">
                              <a href=${c.href('grades.learner', { classId, learnerId: l.learnerId })}>${this.who(l.learnerId)}</a>
                            </th>
                            ${cats.map(k => {
                              const m = l.categories.find(x => x.key === k.key);
                              return html`<td data-label=${k.name}>
                                ${m?.label ?? '—'}${m?.entries ? html` <span class="ia-muted">(${this.i18n.format.number(m.entries)})</span>` : nothing}
                              </td>`;
                            })}
                            <td data-label=${this.g('book.final')}>
                              <b>${l.finalLabel ?? '—'}</b>
                              ${this.passPill(l.passes)}
                            </td>
                            ${
                              lti
                                ? this.#marks.columns(lti).map(li =>
                                    this.#marks.cell(c, lti, li, l.learnerId, classId, () => {
                                      void this.#lti.reload();
                                    }),
                                  )
                                : nothing
                            }
                          </tr>`,
                      )}
                    </tbody>
                  </table>
                </div>`
              : html`<p class="ia-muted">${this.g('book.noLearners')}</p>`
          }
          ${
            this.#lti.state.kind === 'error'
              ? this.#marks.unread(() => {
                  void this.#lti.reload();
                })
              : this.#marks.section(c, lti, classId, () => {
                  void this.#lti.reload();
                })
          }`;
      })}
    </section>`;
  }
}
