/**
 * #/inst/admin/oversight — the oversight queue (docs/adr/024, AI Act art. 14): what an agent asked that waits for a person
 * (approve: it runs only once approved; review: its result waits to be seen). A manager approves or rejects each; the
 * decision is audited.
 */
import { html, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { AdminScreen, when } from './inst-admin-kit.ts';

export class AdminOversight extends AdminScreen {
  #data = new InstLoad(this, ctx => ctx.ops.auditListOversight({ tenantId: ctx.tenant.id }));

  async #decide(itemId: string, decision: 'approved' | 'rejected'): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, itemId, decision };
    if (await this.act('decide', input, key => c.ops.auditDecideOversight(input, { idempotencyKey: key }))) {
      this.toast('inst.admin.oversight.' + decision);
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.oversight.title')}</h1>
      <p class="ia-muted">${this.t('inst.admin.oversight.lead')}</p>
      ${this.failed()}
      ${this.#data.render(
        this.i18n,
        d =>
          html`<ul class="ia-list">
            ${d.items.map(
              i =>
                html`<li class="ia-item">
                  <span class="ia-row"
                    ><code>${i.operation}</code><span class="ia-pill">${this.t('inst.admin.oversight.kind.' + i.kind)}</span></span
                  >
                  <span class="ia-muted"
                    >${this.t('inst.admin.oversight.asked', { when: when(this.i18n, i.createdAt) })} · <code>${i.requestedBy}</code></span
                  >
                  <span class="ia-actions">
                    <button
                      class="ia-btn ia-main"
                      type="button"
                      ?disabled=${!!this.busy}
                      @click=${() => void this.#decide(i.id, 'approved')}
                    >
                      ${icon('check')}<span>${this.t('inst.admin.oversight.approve')}</span>
                    </button>
                    <button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${() => void this.#decide(i.id, 'rejected')}>
                      ${icon('close')}<span>${this.t('inst.admin.oversight.reject')}</span>
                    </button>
                  </span>
                </li>`,
            )}
          </ul>`,
        { when: d => !d.items.length, text: this.t('inst.admin.oversight.none') },
      )}
    </section>`;
  }
}
