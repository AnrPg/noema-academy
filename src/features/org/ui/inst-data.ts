/**
 * #/inst/admin/data — retention and erasure (plan M2-RET, docs/adr/023): how long each kind of record is kept (within its
 * bounds, a manager sets it), the erasure of a member (an art. 17 request the person made in writing) and its receipt.
 * A person's own export and erasure are on #/inst/admin/me (a manager's export of someone else is not offered).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { AuditGetErasureOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { I18n } from '../../../ports/i18n.ts';
import { AdminScreen, field, formValues, peopleSelect, tenantMembers, when } from './inst-admin-kit.ts';

/** an erasure's receipt: its state, each context's step (what was kept), what is still to run */
export const erasureReceipt = (i18n: I18n, r: AuditGetErasureOutput): TemplateResult =>
  html`<div class="ia-form" role="status">
    <p class="ia-row">
      <span class="ia-pill">${i18n.t('inst.admin.erase.status.' + r.status)}</span>
      <span class="ia-muted">${i18n.t('inst.admin.erase.asked', { when: when(i18n, r.createdAt) })}</span>
    </p>
    <ul class="ia-list">
      ${r.steps.map(
        s =>
          html`<li class="ia-item">
            <span class="ia-row"
              ><span class="ia-ico ia-done" aria-hidden="true">${icon('done')}</span
              ><b>${i18n.t('inst.admin.context.' + s.context)}</b></span
            >
            ${s.retained.length ? html`<span class="ia-muted">${i18n.t('inst.admin.erase.kept', { n: s.retained.length })}</span>` : nothing}
          </li>`,
      )}
      ${r.pending.map(
        p =>
          html`<li class="ia-item">
            <span class="ia-row"
              ><b>${i18n.t('inst.admin.context.' + p)}</b><span class="ia-pill">${i18n.t('inst.admin.erase.pending')}</span></span
            >
          </li>`,
      )}
    </ul>
    <p class="ia-muted">${i18n.t('inst.admin.erase.receiptId')} <code>${r.requestId}</code></p>
  </div>`;

export class AdminData extends AdminScreen {
  static override properties = { ...AdminScreen.properties, receipt: { state: true } };
  declare receipt: AuditGetErasureOutput | null;
  #ret = new InstLoad(this, ctx => ctx.ops.auditGetRetention({ tenantId: ctx.tenant.id }));
  #people = new InstLoad(this, ctx => tenantMembers(ctx));

  constructor() {
    super();
    this.receipt = null;
  }

  /** one Save for every category changed (each within its bounds); each change is its own command (S3-19) */
  async #save(e: Event): Promise<void> {
    const c = this.ctx,
      cats = this.#ret.value?.categories;
    const v = formValues(e);
    if (!c || !cats) return;
    const changes = cats.flatMap(k => {
      const days = Number(v['days:' + k.id]);
      return Number.isInteger(days) && days >= k.minDays && days <= k.maxDays && days !== k.days
        ? [{ tenantId: c.tenant.id, category: k.id, days }]
        : [];
    });
    if (!changes.length) return;
    const done = await this.act('retain', changes, async key => {
      for (const [i, input] of changes.entries()) await c.ops.auditSetRetention(input, { idempotencyKey: `${key}-${String(i)}` });
      return true;
    });
    if (done) {
      this.toast('inst.admin.retention.saved');
      await this.#ret.reload();
    }
  }

  async #receipt(requestId: string): Promise<void> {
    const c = this.ctx;
    if (!c || !requestId) return;
    try {
      this.failure = null;
      this.receipt = await c.ops.auditGetErasure({ tenantId: c.tenant.id, requestId });
    } catch (e) {
      this.failure = e;
    }
  }

  async #erase(e: Event): Promise<void> {
    const c = this.ctx;
    const v = formValues(e);
    if (!c || v['sure'] !== 'on' || !v['person']) return;
    const input = { tenantId: c.tenant.id, subjectId: v['person'] };
    const r = await this.act('erase', input, key => c.ops.auditRequestErasure(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.admin.erase.requested');
      await this.#receipt(r.requestId);
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.data.title')}</h1>
      <h2>${this.t('inst.admin.retention.title')}</h2>
      ${this.#ret.render(
        this.i18n,
        r =>
          html`<form class="ia-card" @submit=${(e: Event) => void this.#save(e)}>
            <div class="ia-grid">
              ${r.categories.map(k =>
                field(
                  'ar-' + k.id,
                  this.t('inst.admin.retention.cat.' + k.id),
                  html`<input
                    id=${'ar-' + k.id}
                    name=${'days:' + k.id}
                    type="number"
                    inputmode="numeric"
                    required
                    min=${k.minDays}
                    max=${k.maxDays}
                    .value=${String(k.days)}
                  />`,
                  this.t('inst.admin.retention.bounds', { min: k.minDays, max: k.maxDays, def: k.defaultDays }) +
                    (k.setAt ? ' ' + this.t('inst.admin.retention.setAt', { when: when(this.i18n, k.setAt) }) : ''),
                ),
              )}
            </div>
            <div class="ia-actions">
              <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
                ${icon('check')}<span>${this.t('inst.admin.retention.save')}</span>
              </button>
            </div>
          </form>`,
      )}
      ${this.failed()}
      <div class="ia-card">
        <h2>${this.t('inst.admin.erase.title')}</h2>
        <form @submit=${(e: Event) => void this.#erase(e)}>
          <p class="ia-muted">${this.t('inst.admin.erase.lead')}</p>
          ${field(
            'ae-person',
            this.t('inst.admin.erase.person'),
            peopleSelect('ae-person', 'person', this.#people.value ?? [], k => this.t(k)),
            this.t('inst.admin.erase.personTip'),
          )}
          <label class="ia-check"><input type="checkbox" name="sure" required />${this.t('inst.admin.erase.sureOther')}</label>
          <div class="ia-actions">
            <button class="ia-btn" type="submit" ?disabled=${!!this.busy}>
              ${icon('trash')}<span>${this.t('inst.admin.erase.ask')}</span>
            </button>
          </div>
        </form>
        <form @submit=${(e: Event) => void this.#receipt(formValues(e)['id'] ?? '')}>
          ${field('ae-id', this.t('inst.admin.erase.receiptId'), html`<input id="ae-id" name="id" required pattern="er_[A-Za-z0-9_-]+" autocomplete="off" />`)}
          <div class="ia-actions">
            <button class="ia-btn" type="submit">${icon('search')}<span>${this.t('inst.admin.erase.lookup')}</span></button>
          </div>
        </form>
        ${this.receipt ? erasureReceipt(this.i18n, this.receipt) : nothing}
      </div>
    </section>`;
  }
}
