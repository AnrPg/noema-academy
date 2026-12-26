/**
 * #/inst/grades/class/:classId/learner/:learnerId — one learner's grades in a class (docs/adr/045), for the learner, their
 * guardian, the class's teachers and the managers: grade.get_gradebook narrowed to the learner — each category's mean,
 * the final grade and whether it passes, and the entries that count (a correction with its reason). Teachers correct an
 * entry from here.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { bar, bookAndTitles, GradesScreen, isStaff, linkBtn } from './inst-common.ts';
import { BP, entriesView, parseReason } from './inst-view.ts';

export class GradesLearner extends GradesScreen {
  #data = new InstLoad(this, ctx => bookAndTitles(ctx, ctx.params['learnerId'] ?? ''));

  #reason(reason: string): string {
    const r = parseReason(reason);
    const code = r.code ? this.g('reason.' + r.code) : '';
    return [code, r.note].filter(Boolean).join(': ');
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '',
      learnerId = c.params['learnerId'] ?? '';
    const staff = isStaff(c);
    const f = this.i18n.format;
    return html`<section class="ia-page ia-grades gr-learner">
      ${this.#data.render(this.i18n, ({ book: b, titles }) => {
        const l = b.learners.find(x => x.learnerId === learnerId);
        const names = new Map((b.gradebook?.categories ?? []).map(k => [k.key, k.name]));
        return html`<div class="ia-head">
            <h1>${this.g('learner.title', { learner: this.who(learnerId), class: this.classTitle(titles, classId) })}</h1>
            <span class="ia-actions gr-links">
              ${linkBtn(c.href('grades.outcomes', { classId }, { learnerId }), 'target', this.g('outcomes.short'))}
              ${staff ? linkBtn(c.href('grades.record', { classId }, { learnerId }), 'plus', this.g('record.title')) : nothing}
              ${learnerId !== c.person ? linkBtn(c.href('grades.portfolio', { learnerId }), 'star', this.g('pf.short')) : linkBtn(c.href('grades.myportfolio'), 'star', this.g('pf.short'))}
            </span>
          </div>
          ${
            !l
              ? html`<p class="ia-muted">${this.g('learner.none')}</p>`
              : html`<div class="ia-card gr-sec gr-final">
                    <span class="ia-row"
                      ><span class="ia-muted">${this.g('book.final')}</span
                      ><b class="gr-num">${l.finalLabel ?? '—'}</b>${this.passPill(l.passes)}</span
                    >
                    ${l.final !== undefined ? bar(l.final / BP) : nothing}
                    <ul class="ia-list">
                      ${l.categories.map(
                        k =>
                          html`<li class="ia-row">
                            <span>${names.get(k.key) ?? k.key}</span><b>${k.label ?? '—'}</b
                            ><span class="ia-muted">${this.g('learner.entries', { n: k.entries })}</span>
                          </li>`,
                      )}
                    </ul>
                  </div>
                  <h2>${this.g('learner.entriesTitle')}</h2>
                  ${
                    l.entries.length
                      ? html`<ul class="ia-list">
                          ${entriesView(l.entries).map(
                            ({ entry: e }) =>
                              html`<li class="ia-item" data-entry=${e.id}>
                                <span class="ia-row"
                                  ><b>${e.raw}</b><span>${names.get(e.category) ?? e.category}</span
                                  ><span class="ia-muted">${this.date(e.takenAt)}</span>${
                                    e.replaces ? html`<span class="ia-pill">${this.g('learner.correction')}</span>` : nothing
                                  }</span
                                >
                                ${e.reason ? html`<span class="ia-muted">${this.#reason(e.reason)}</span>` : nothing}
                                ${e.outcomes.length ? html`<span class="ia-muted">${f.list(e.outcomes)}</span>` : nothing}
                                ${
                                  staff
                                    ? html`<span class="ia-actions"
                                        ><a
                                          class="ia-btn"
                                          href=${c.href('grades.record', { classId }, { learnerId, replaces: e.id })}
                                          aria-label=${this.g('learner.correctOne', { grade: e.raw })}
                                          >${icon('edit')}<span>${this.g('learner.correct')}</span></a
                                        ></span
                                      >`
                                    : nothing
                                }
                              </li>`,
                          )}
                        </ul>`
                      : html`<p class="ia-muted">${this.g('learner.noEntries')}</p>`
                  }`
          }`;
      })}
    </section>`;
  }
}
