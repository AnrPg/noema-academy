/**
 * #/inst/admin — the setup checklist (docs/adr/049): a manager's first screen. The server works the steps out from what the
 * tenant has (settings → DPA → an invitation → learners); each step links to the screen that does it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { AdminScreen } from './inst-admin-kit.ts';

/** the screen that does each step */
export const SETUP_SCREEN: Readonly<Record<string, string>> = {
  settings: 'admin.settings',
  dpa: 'admin.consent',
  invite: 'admin.members',
  learners: 'admin.members',
};

export class AdminSetup extends AdminScreen {
  #data = new InstLoad(this, ctx => ctx.ops.orgGetSetup({ tenantId: ctx.tenant.id }));

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.setup.title')}</h1>
      ${this.#data.render(this.i18n, s => {
        const done = s.steps.filter(x => x.done).length;
        return html`<p class="ia-muted">
            ${s.done ? this.t('inst.admin.setup.allDone') : this.t('inst.admin.setup.progress', { done, total: s.steps.length })}
          </p>
          <ol class="ia-list">
            ${s.steps.map(
              x =>
                html`<li>
                  <a
                    class="ia-item ia-step"
                    href=${c.href(SETUP_SCREEN[x.step] ?? 'admin.setup')}
                    aria-current=${s.next === x.step ? 'step' : nothing}
                    ><span class="ia-row"
                      ><span class="ia-ico ${x.done ? 'ia-done' : ''}" aria-hidden="true">${icon(x.done ? 'done' : 'forward')}</span
                      ><b>${this.t('inst.admin.setup.step.' + x.step)}</b
                      ><span class="ia-pill">${this.t(x.done ? 'inst.admin.setup.isDone' : 'inst.admin.setup.toDo')}</span></span
                    ><span class="ia-muted">${this.t('inst.admin.setup.hint.' + x.step)}</span></a
                  >
                </li>`,
            )}
          </ol>
          <p class="ia-muted">${this.t('inst.admin.setup.seats', { learners: s.learners, left: s.seatsLeft })}</p>`;
      })}
    </section>`;
  }
}
