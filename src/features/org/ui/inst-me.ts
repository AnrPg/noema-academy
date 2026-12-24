/**
 * #/inst/admin/me — a person's own data in the tenant (plan I1-CONS, M2-RET; GDPR art. 7, 15, 17, 20): the name the
 * others see (iam.set_display_name), a learner gives or withdraws each consent (its text and version shown), a guardian
 * does it for a child picked by name (their guardian_of links, iam.list_relations); anyone downloads what the server
 * holds about them (a job polled with back-off, its id kept for the tab per tenant and person so coming back resumes
 * it: S3-26) and asks for its erasure, with the receipt — not an owner, who hands the institution over first (S3-27).
 * The person's proposed corrections to the pedagogy dictionary and their decisions (pedagogy.list_my_corrections) show
 * when there are any.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, instLoading, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { ConsentPurpose } from '../../../contracts/consent.ts';
import type {
  AuditGetErasureOutput,
  IamGetConsentsOutput,
  JobsGetOutput,
  PedagogyListMyCorrectionsOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import { AdminScreen, field, formValues, when } from './inst-admin-kit.ts';
import { consentList, consentVersion } from './inst-consent.ts';
import { erasureReceipt } from './inst-data.ts';

type Load<T> = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; value: T } | null;

/** where the tab keeps the export job's id, per tenant and person */
const jobKey = (c: InstContext): string => `noema.inst.export:${c.tenant.id}:${c.person}`;

export class AdminMe extends AdminScreen {
  static override properties = {
    ...AdminScreen.properties,
    learner: { state: true },
    consents: { state: true },
    job: { state: true },
    receipt: { state: true },
    wards: { state: true },
    corrections: { state: true },
  };
  /** the person's proposed corrections to the pedagogy dictionary (none read: []) */
  declare corrections: PedagogyListMyCorrectionsOutput['items'];
  declare learner: string;
  /** a guardian's children (their guardian_of links), by id */
  declare wards: readonly string[];
  declare consents: Load<IamGetConsentsOutput>;
  declare job: JobsGetOutput | null;
  declare receipt: AuditGetErasureOutput | null;
  #for: unknown = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.learner = '';
    this.wards = [];
    this.corrections = [];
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
      this.wards = [];
      clearTimeout(this.#timer);
      if (c.can('learner')) void this.#load(c.person);
      else if (c.can('guardian')) void this.#wards(c);
      void c.ops.pedagogyListMyCorrections({ limit: 50 }).then(
        r => {
          if (this.ctx === c) this.corrections = r.items;
        },
        () => undefined, // none shown: the section is only for people who proposed one
      );
      void c.people.load([c.person]).then(() => {
        this.requestUpdate();
      });
      const job = this.#stored(c);
      if (job) void this.#poll(job);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#timer);
    this.#for = null;
  }

  #stored(c: InstContext): string | null {
    try {
      return this.ownerDocument.defaultView?.sessionStorage.getItem(jobKey(c)) ?? null;
    } catch {
      return null;
    }
  }

  #store(c: InstContext, id: string | null): void {
    try {
      const s = this.ownerDocument.defaultView?.sessionStorage;
      if (id) s?.setItem(jobKey(c), id);
      else s?.removeItem(jobKey(c));
    } catch {
      return; // no storage (a private window): the job is not resumed
    }
  }

  /** a guardian's children, by name; one child is picked at once */
  async #wards(c: InstContext): Promise<void> {
    const links = await c.ops.iamListRelations({ tenantId: c.tenant.id, personId: c.person }).then(
      r => r.items.filter(l => l.kind === 'guardian_of' && l.from === c.person).map(l => l.to),
      () => [],
    );
    await c.people.load(links);
    this.wards = [...new Set(links)];
    if (this.wards.length === 1) await this.#load(this.wards[0] ?? '');
  }

  async #name(e: Event): Promise<void> {
    const c = this.ctx;
    const displayName = formValues(e)['displayName'] ?? '';
    if (!c || !displayName) return;
    const input = { tenantId: c.tenant.id, displayName };
    const r = await this.act('name', input, key => c.ops.iamSetDisplayName(input, { idempotencyKey: key }));
    if (r) {
      c.people.set(c.person, r.displayName);
      this.toast('inst.admin.me.nameSaved');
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
    if (r) {
      this.#store(c, r.id);
      await this.#poll(r.id);
    }
  }

  /** reads the job, and again while it is queued or running: after 1 s, 2 s, 4 s … at most 30 s apart */
  async #poll(id: string, wait = 1000): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    clearTimeout(this.#timer);
    try {
      this.job = await c.ops.jobsGet({ id });
    } catch (e) {
      this.failure = e;
      this.#store(c, null);
      return;
    }
    if (this.ctx !== c) return;
    if (this.job.state === 'queued' || this.job.state === 'running') {
      this.#timer = setTimeout(() => void this.#poll(id, Math.min(wait * 2, 30_000)), wait);
    } else if (this.job.state !== 'done') this.#store(c, null);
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
              data-consent=${given ? 'given' : 'none'}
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
      <div class="ia-card">
        <h2>${this.t('inst.admin.me.name')}</h2>
        <form @submit=${(e: Event) => void this.#name(e)}>
          ${field(
            'am-name',
            this.t('inst.admin.me.nameLabel'),
            html`<input
              id="am-name"
              name="displayName"
              required
              maxlength="80"
              autocomplete="name"
              .value=${c.people.name(c.person) ?? ''}
            />`,
            this.t('inst.admin.me.nameTip'),
          )}
          <div class="ia-actions">
            <button class="ia-btn" type="submit" ?disabled=${!!this.busy}>
              ${icon('check')}<span>${this.t('inst.admin.me.nameSave')}</span>
            </button>
          </div>
        </form>
      </div>
      ${
        c.can('learner', 'guardian')
          ? html`<div class="ia-card">
              <h2>${this.t('inst.admin.me.consents')}</h2>
              ${
                c.can('guardian') && !c.can('learner')
                  ? this.wards.length > 1
                    ? html`<form @submit=${(e: Event) => void this.#load(formValues(e)['child'] ?? '')}>
                        ${field(
                          'am-child',
                          this.t('inst.admin.me.child'),
                          html`<select id="am-child" name="child" required>
                            ${this.wards.map(w => html`<option value=${w} ?selected=${w === this.learner}>${personName(c, this.t.bind(this), w)}</option>`)}
                          </select>`,
                          this.t('inst.admin.me.childTip'),
                        )}
                        <div class="ia-actions">
                          <button class="ia-btn" type="submit">${icon('search')}<span>${this.t('inst.admin.consent.show')}</span></button>
                        </div>
                      </form>`
                    : this.wards.length
                      ? html`<p class="ia-muted">
                          ${this.t('inst.admin.me.childOne', { name: personName(c, this.t.bind(this), this.wards[0]) })}
                        </p>`
                      : html`<p class="ia-muted">${this.t('inst.admin.me.noChild')}</p>`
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
                ? html`<span class="ia-muted">${this.t('inst.admin.export.waiting')}</span>`
                : html`<button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${() => void this.#export()}>
                    ${icon('download')}<span>${this.t('inst.admin.export.ask')}</span>
                  </button>`
          }
        </div>
      </div>
      ${
        this.corrections.length
          ? html`<section class="ia-card" aria-labelledby="am-corr">
              <h2 id="am-corr">${this.t('inst.admin.me.corrections')}</h2>
              <ul class="ia-list">
                ${this.corrections.map(
                  x =>
                    html`<li class="ia-item" data-status=${x.status}>
                      <span class="ia-row"
                        ><b>${x.targetId}</b><span class="ia-pill">${this.t('inst.admin.me.correction.' + x.status)}</span></span
                      >
                      <span>${x.proposed}</span>
                      <span class="ia-muted"
                        >${when(this.i18n, x.proposedAt)}${
                          x.decidedAt ? html` · ${this.t('inst.admin.me.decided', { when: when(this.i18n, x.decidedAt) })}` : nothing
                        }</span
                      >
                    </li>`,
                )}
              </ul>
            </section>`
          : nothing
      }
      <div class="ia-card">
        <h2>${this.t('inst.admin.erase.meTitle')}</h2>
        ${
          this.receipt
            ? erasureReceipt(this.i18n, this.receipt)
            : c.can('owner')
              ? html`<p class="ia-muted">${this.t('inst.admin.erase.ownerFirst')}</p>`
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
