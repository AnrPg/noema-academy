/**
 * #/inst/grades/class/:classId/lock — lock a period of a class's gradebook (docs/adr/045): grade.lock_period. Work dated
 * before the lock is recorded only with a reason, and a lock never moves back (the server refuses an earlier date).
 */
import { html, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { bookAndTitles, GradesScreen } from './inst-common.ts';
import { dayStart } from './inst-view.ts';

export class GradesLock extends GradesScreen {
  #data = new InstLoad(this, ctx => bookAndTitles(ctx));

  #lock(ev: SubmitEvent): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const until = dayStart((ev.currentTarget as HTMLFormElement).querySelector('input')?.value ?? '');
    if (!until) {
      this.fail(this.g('lock.pick'));
      return;
    }
    void this.command(async idempotencyKey => {
      await c.ops.gradeLockPeriod({ tenantId: c.tenant.id, classId: c.params['classId'] ?? '', until }, { idempotencyKey });
      c.toast(this.g('lock.done'));
      await this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '';
    const t = (k: string): string => this.g('lock.' + k);
    return html`<section class="ia-page ia-grades gr-lock">
      ${this.#data.render(this.i18n, ({ book: b, titles }) => {
        const g = b.gradebook;
        return html`<div class="ia-head">
            <h1>${t('title')}</h1>
            <a class="ia-btn" href=${c.href('grades.book', { classId })}>${this.classTitle(titles, classId)}</a>
          </div>
          ${
            !g
              ? html`<p class="ia-muted">${this.g('book.none')}</p>`
              : html`<p class="ia-card gr-now">${g.lockedUntil ? this.g('book.locked', { when: this.date(g.lockedUntil) }) : t('open')}</p>
                  <form
                    class="gr-form"
                    novalidate
                    @submit=${(e: SubmitEvent) => {
                      this.#lock(e);
                    }}
                    @input=${() => {
                      this.changed();
                    }}
                  >
                    <div class="gr-field">
                      <span class="ia-row"
                        ><label for="gr-until">${t('until')}</label><noema-tip topic=${t('until')}>${t('about')}</noema-tip></span
                      >
                      <input id="gr-until" type="date" required />
                    </div>
                    ${this.errorView()}
                    <div class="ia-actions">
                      <button type="submit" class="ia-btn gr-primary" ?disabled=${this.busy}>${icon('lock')}<span>${t('do')}</span></button>
                    </div>
                  </form>`
          }`;
      })}
    </section>`;
  }
}
