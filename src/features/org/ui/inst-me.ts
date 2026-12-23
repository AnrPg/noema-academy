/**
 * #/inst/admin/me — a person's own data in the tenant (plan I1-CONS, M2-RET; GDPR art. 7, 15, 17, 20): a learner gives or
 * withdraws each consent (its text and version shown), a guardian does it for their child; anyone downloads what the
 * server holds about them (a job) and asks for its erasure, with the receipt.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, instLoading } from '../../../ui/screens/inst/kit.ts';
import type { ConsentPurpose } from '../../../contracts/consent.ts';
import type { AuditGetErasureOutput, IamGetConsentsOutput, JobsGetOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AdminScreen, field, formValues } from './inst-admin-kit.ts';
import { consentList, consentVersion } from './inst-consent.ts';
import { erasureReceipt } from './inst-data.ts';

type Load<T> = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; value: T } | null;

export class AdminMe extends AdminScreen {
  static override properties = {
    ...AdminScreen.properties,
    learner: { state: true },
    consents: { state: true },
    job: { state: true },
    receipt: { state: true },
  };
  declare learner: string;
  declare consents: Load<IamGetConsentsOutput>;
  declare job: JobsGetOutput | null;
  declare receipt: AuditGetErasureOutput | null;
  #for: unknown = null;

  constructor() {
    super();
    this.learner = '';
    this.consents = null;
    this.job = null;
    this.receipt = null;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (c && c !== this.#for) {
      this.#for = c;
      this.job = this.receipt = null;
      this.consents = null;
      if (c.can('learner')) void this.#load(c.person);
    }
  }

  async #load(learner: string): Promise<void> {
    const c = this.ctx;
    if (!c || !learner) return;
    this.learner = learner;
    this.consents = { kind: 'loading' };
    try {
      this.consents = { kind: 'ready', value: await c.ops.iamGetConsents({ tenantId: c.tenant.id, learnerId: learner }) };
    } catch (error) {
      this.consents = { kind: 'error', error };
    }
  }

  async #toggle(purpose: ConsentPurpose, given: boolean): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const base = { tenantId: c.tenant.id, learnerId: this.learner, purpose };
    const done = given
      ? await this.act('withdraw', base, key => c.ops.iamWithdrawConsent(base, { idempotencyKey: key }))
      : await this.act('give', base, key =>
          c.ops.iamRecordConsent({ ...base, textVersion: consentVersion(purpose) }, { idempotencyKey: key }),
        );
    if (done) {
      this.toast(given ? 'inst.admin.me.withdrawn' : 'inst.admin.me.given');
      await this.#load(this.learner);
    }
  }

  async #export(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, subjectId: c.person };
    const r = await this.act('export', input, key => c.ops.auditRequestExport(input, { idempotencyKey: key }));
    if (r) await this.#poll(r.id);
  }

  async #poll(id: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    try {
      this.job = await c.ops.jobsGet({ id });
    } catch (e) {
      this.failure = e;
    }
  }

  #download(): void {
    const result = this.job?.result;
    if (!result) return;
    const a = this.ownerDocument.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
    a.download = 'noema-my-data.json';
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
    }, 1000);
  }

  async #erase(e: Event): Promise<void> {
    const c = this.ctx;
    if (!c || formValues(e)['sure'] !== 'on') return;
    const input = { tenantId: c.tenant.id, subjectId: c.person };
    const r = await this.act('erase', input, key => c.ops.auditRequestErasure(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.admin.erase.requested');
      try {
        this.receipt = await c.ops.auditGetErasure({ tenantId: c.tenant.id, requestId: r.requestId });
      } catch (err) {
        this.failure = err;
      }
    }
  }

  #consents(): TemplateResult | typeof nothing {
    const s = this.consents;
    if (!s) return nothing;
    if (s.kind === 'loading') return instLoading((k, p) => this.t(k, p));
    if (s.kind === 'error') return instError(this.i18n, s.error, () => void this.#load(this.learner));
    return consentList(
      this.i18n,
      s.value,
      (p, given) =>
        html`<details>
            <summary>${this.t('inst.admin.me.readText')}</summary>
            <p>${this.t('inst.admin.purpose.' + p + '.text')}</p>
            <p class="ia-muted"><code>${consentVersion(p)}</code></p>
          </details>
          <span class="ia-actions">
            <button
              class="ia-btn"
              type="button"
              aria-pressed=${given ? 'true' : 'false'}
              ?disabled=${!!this.busy}
              @click=${() => void this.#toggle(p, given)}
            >
              ${icon(given ? 'close' : 'check')}<span>${this.t(given ? 'inst.admin.me.withdraw' : 'inst.admin.me.give')}</span>
            </button>
          </span>`,
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const j = this.job;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.me.title')}</h1>
      ${this.failed()}
      ${
        c.can('learner', 'guardian')
          ? html`<div class="ia-card">
              <h2>${this.t('inst.admin.me.consents')}</h2>
              ${
                c.can('guardian') && !c.can('learner')
                  ? html`<form @submit=${(e: Event) => void this.#load(formValues(e)['child'] ?? '')}>
                      ${field('am-child', this.t('inst.admin.me.child'), html`<input id="am-child" name="child" required autocomplete="off" />`, this.t('inst.admin.me.childTip'))}
                      <div class="ia-actions">
                        <button class="ia-btn" type="submit">${icon('search')}<span>${this.t('inst.admin.consent.show')}</span></button>
                      </div>
                    </form>`
                  : nothing
              }
              ${this.#consents()}
            </div>`
          : nothing
      }
      <div class="ia-card">
        <h2>${this.t('inst.admin.export.title')}</h2>
        <p class="ia-muted">${this.t('inst.admin.export.lead')}</p>
        ${j ? html`<p role="status"><span class="ia-pill">${this.t('inst.admin.job.' + j.state)}</span></p>` : nothing}
        <div class="ia-actions">
          ${
            j?.state === 'done' && j.result
              ? html`<button
                  class="ia-btn ia-main"
                  type="button"
                  @click=${() => {
                    this.#download();
                  }}
                >
                  ${icon('download')}<span>${this.t('inst.admin.export.download')}</span>
                </button>`
              : j && (j.state === 'queued' || j.state === 'running')
                ? html`<button class="ia-btn" type="button" @click=${() => void this.#poll(j.id)}>
                    ${icon('regenerate')}<span>${this.t('inst.admin.export.check')}</span>
                  </button>`
                : html`<button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${() => void this.#export()}>
                    ${icon('download')}<span>${this.t('inst.admin.export.ask')}</span>
                  </button>`
          }
        </div>
      </div>
      <div class="ia-card">
        <h2>${this.t('inst.admin.erase.meTitle')}</h2>
        ${
          this.receipt
            ? erasureReceipt(this.i18n, this.receipt)
            : html`<form @submit=${(e: Event) => void this.#erase(e)}>
                <p class="ia-muted">${this.t('inst.admin.erase.meLead')}</p>
                <label class="ia-check"><input type="checkbox" name="sure" required />${this.t('inst.admin.erase.sure')}</label>
                <div class="ia-actions">
                  <button class="ia-btn" type="submit" ?disabled=${!!this.busy}>
                    ${icon('trash')}<span>${this.t('inst.admin.erase.me')}</span>
                  </button>
                </div>
              </form>`
        }
      </div>
    </section>`;
  }
}
