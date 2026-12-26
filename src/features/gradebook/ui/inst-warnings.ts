/**
 * #/inst/grades/warnings — the weekly digest of early warnings (docs/adr/091, UI-4 "Early warnings", view C): one quiet
 * summary of the classes the person teaches (a manager: every class), how many suggestions each has and how many are new,
 * no names; each class opens its gradebook, whose warning column (inst-book.ts) holds the reasons. Staff only: learners and
 * families never see a warning.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { GradesScreen } from './inst-common.ts';

export class GradesWarnings extends GradesScreen {
  #data = new InstLoad(this, ctx => ctx.ops.agentsListWarnings({ tenantId: ctx.tenant.id }));

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-grades gr-warnings">
      <div class="ia-head"><h1>${this.g('warn.digestTitle')}</h1></div>
      ${this.#data.render(
        this.i18n,
        d => {
          const classes = [...d.classes].sort((a, b) => b.suggestions - a.suggestions || a.title.localeCompare(b.title));
          return html`<ul class="ia-list">
              ${classes.map(
                k =>
                  html`<li class="ia-item" data-class=${k.classId}>
                    <span class="ia-row"
                      ><b>${k.title || this.g('aClass')}</b>${
                        k.suggestions
                          ? html`<span class="ia-pill gr-warn">${this.g('warn.count', { n: k.suggestions })}</span>${
                                k.new ? html`<span class="ia-pill">${this.g('warn.newCount', { n: k.new })}</span>` : nothing
                              }`
                          : html`<span class="ia-pill gr-ok">${this.g('warn.none')}</span>`
                      }</span
                    >
                    ${
                      k.suggestions
                        ? html`<span class="ia-actions"
                            ><a class="ia-btn" href=${c.href('grades.book', { classId: k.classId })}
                              >${icon('forward')}<span>${this.g('warn.openClass')}</span></a
                            ></span
                          >`
                        : nothing
                    }
                  </li>`,
              )}
            </ul>
            <p class="ia-muted gr-only">${icon('lock')} ${this.g('warn.only')}</p>`;
        },
        { when: d => !d.classes.length, text: this.g('warn.noClasses') },
      )}
    </section>`;
  }
}
