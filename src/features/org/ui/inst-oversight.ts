/**
 * #/inst/admin/oversight — the oversight queue (docs/adr/024, AI Act art. 14): what an agent asked that waits for a person
 * (approve: it runs only once approved; review: its result waits to be seen). A manager approves or rejects each; the
 * decision is audited.
 * The owner's design (phase 2 screens, B): a review card per item that says in words what will happen (the operation's
 * code and kind in an ⓘ), for whom and when it was asked, what changes (folded), and Approve / Reject.
 */
import { html, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { AuditListOversightOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AdminScreen, when } from './inst-admin-kit.ts';

/** the operations an agent's call may wait on (their descriptors' humanOversight), said as what will happen */
export const OVERSIGHT_OPS: readonly string[] = [
  'agents.plan_session',
  'assign.draft_from_lesson',
  'comm.announce',
  'comm.schedule_announcement',
  'comm.send_message',
  'iam.add_relation',
  'iam.remove_member',
  'iam.remove_relation',
  'iam.set_member_role',
  'library.tag_distractor',
];

export class AdminOversight extends AdminScreen {
  #data = new InstLoad(this, ctx => ctx.ops.auditListOversight({ tenantId: ctx.tenant.id }));

  async #decide(itemId: string, decision: 'approved' | 'rejected'): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, itemId, decision };
    if (await this.act('decide', input, key => c.ops.auditDecideOversight(input, { idempotencyKey: key }))) {
      this.toast('inst.admin.oversight.' + decision);
      await this.#data.reload();
      await this.updateComplete;
      this.querySelector<HTMLElement>('.ov-card .ia-main, h1')?.focus();
    }
  }

  #card(i: AuditListOversightOutput['items'][number]): TemplateResult {
    const c = this.ctx;
    const what = OVERSIGHT_OPS.includes(i.operation)
      ? this.t('inst.admin.oversight.op.' + i.operation)
      : this.t('inst.admin.oversight.op.other');
    const head = 'ov-h-' + i.id;
    return html`<article class="ia-card ad-fold ov-card" aria-labelledby=${head}>
      <span class="as-split">
        <b id=${head}>${what}</b>
        <span class="ia-pill ${i.kind === 'approve' ? 'ia-warn' : ''}">${this.t('inst.admin.oversight.kind.' + i.kind)}</span>
      </span>
      <p class="ia-muted ia-row">
        <span
          >${this.t('inst.admin.oversight.by', {
            name: c ? personName(c, this.t.bind(this), i.requestedBy) : '',
            when: when(this.i18n, i.createdAt),
          })}</span
        ><noema-tip topic=${this.t('inst.admin.audit.code')}>${i.operation} · ${i.kind}${i.resultRef ? ' · ' + i.resultRef : ''}</noema-tip>
      </p>
      <details>
        <summary>${this.t('inst.admin.oversight.changes')}</summary>
        <p>${this.t('inst.admin.oversight.changes.' + i.kind)}</p>
      </details>
      <span class="ia-actions">
        <button class="ia-btn ia-main" type="button" ?disabled=${!!this.busy} @click=${() => void this.#decide(i.id, 'approved')}>
          ${icon('check')}<span>${this.t('inst.admin.oversight.approve')}</span>
        </button>
        <button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${() => void this.#decide(i.id, 'rejected')}>
          ${icon('close')}<span>${this.t('inst.admin.oversight.reject')}</span>
        </button>
      </span>
    </article>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const d = this.#data.value;
    return html`<section class="ia-page ia-admin">
      <span class="ia-row">
        <h1 tabindex="-1">${d ? this.t('inst.admin.oversight.heading', { n: d.items.length }) : this.t('inst.admin.oversight.title')}</h1>
        <noema-tip topic=${this.t('inst.admin.oversight.title')}>${this.t('inst.admin.oversight.lead')}</noema-tip>
      </span>
      ${this.failed()}
      ${this.#data.render(this.i18n, x => html`${x.items.map(i => this.#card(i))}`, {
        when: x => !x.items.length,
        text: this.t('inst.admin.oversight.none'),
      })}
    </section>`;
  }
}
