/**
 * #/inst/admin/consent — the DPA and learners' consents (plan I1-CONS, docs/adr/023): the version of the data processing
 * agreement in force here, shown and signed by the owner only (audit.sign_dpa); a learner's consents per purpose with
 * their text versions, and a request for a guardian's consent, which marks the learner under the age of consent.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, instLoading, InstLoad } from '../../../ui/screens/inst/kit.ts';
import { CONSENT_PURPOSES, DPA_VERSION, type ConsentPurpose } from '../../../contracts/consent.ts';
import type { IamGetConsentsOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { I18n } from '../../../ports/i18n.ts';
import { AdminScreen, field, formValues, peopleSelect, tenantMembers, when } from './inst-admin-kit.ts';

/**
 * the version of the DPA in force (src/contracts/consent.ts, docs/compliance/DPA.md; its words here:
 * inst.admin.dpa.text.1–5). The screen shows and signs the version the server names (audit.get_dpa currentVersion);
 * this constant is only the version the app was built with.
 */
export { DPA_VERSION };
/** the date of the consent texts this app shows (inst.admin.purpose.<purpose>.text), the date of the compliance texts
 *  in force (the DPA's): version <purpose>@<date> */
export const CONSENT_TEXT_DATE = DPA_VERSION.slice(DPA_VERSION.indexOf('@') + 1);
export const consentVersion = (p: ConsentPurpose): string => `${p}@${CONSENT_TEXT_DATE}`;
export const DPA_POINTS = [1, 2, 3, 4, 5] as const;

/** per purpose: the consent in force, else the newest one, else none */
export function consentRows(
  c: IamGetConsentsOutput,
): readonly { readonly purpose: ConsentPurpose; readonly row: IamGetConsentsOutput['history'][number] | undefined }[] {
  return CONSENT_PURPOSES.map(purpose => ({
    purpose,
    row:
      c.inForce.find(x => x.purpose === purpose) ??
      [...c.history].filter(x => x.purpose === purpose).sort((a, b) => b.givenAt.localeCompare(a.givenAt))[0],
  }));
}

/** a learner's consents, purpose by purpose (shared with the person's own screen) */
export function consentList(
  i18n: I18n,
  c: IamGetConsentsOutput,
  extra?: (p: ConsentPurpose, given: boolean) => TemplateResult,
): TemplateResult {
  const s = i18n;
  return html`<ul class="ia-list">
    ${consentRows(c).map(
      ({ purpose, row }) =>
        html`<li class="ia-item">
          <span class="ia-row"
            ><b>${s.t('inst.admin.purpose.' + purpose)}</b
            ><span class="ia-pill">${s.t('inst.admin.consent.status.' + (row?.status ?? 'none'))}</span></span
          >
          ${
            row
              ? html`<span class="ia-muted"
                  >${s.t('inst.admin.consent.by.' + row.basis)} · <code>${row.textVersion}</code> ·
                  ${when(i18n, row.withdrawnAt ?? row.givenAt)}</span
                >`
              : nothing
          }
          ${extra ? extra(purpose, row?.status === 'given') : nothing}
        </li>`,
    )}
  </ul>`;
}

export class AdminConsent extends AdminScreen {
  static override properties = { ...AdminScreen.properties, learner: { state: true }, consents: { state: true } };
  declare learner: string;
  declare consents: { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; value: IamGetConsentsOutput } | null;
  #dpa = new InstLoad(this, ctx => ctx.ops.auditGetDpa({ tenantId: ctx.tenant.id }));
  #people = new InstLoad(this, ctx => tenantMembers(ctx, 'learner'));
  #guardians = new InstLoad(this, ctx => tenantMembers(ctx, 'guardian'));

  constructor() {
    super();
    this.learner = '';
    this.consents = null;
  }

  async #sign(e: Event, version: string): Promise<void> {
    const c = this.ctx;
    const v = formValues(e);
    if (!c || v['agree'] !== 'on') return;
    const input = { tenantId: c.tenant.id, textVersion: version, signerName: v['name'] ?? '', signerRole: v['role'] ?? '' };
    if (await this.act('sign', input, key => c.ops.auditSignDpa(input, { idempotencyKey: key }))) {
      this.toast('inst.admin.dpa.signedNow');
      await this.#dpa.reload();
    }
  }

  async #show(learner: string): Promise<void> {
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

  async #ask(e: Event): Promise<void> {
    const c = this.ctx;
    const v = formValues(e);
    const purposes = (v['purposes'] ?? '')
      .split('\n')
      .filter((p): p is ConsentPurpose => (CONSENT_PURPOSES as readonly string[]).includes(p));
    if (!c || !this.learner || !purposes.length) return;
    const input = {
      tenantId: c.tenant.id,
      learnerId: this.learner,
      guardianId: v['guardian'] ?? '',
      purposes,
      ...(v['adultOn'] ? { adultOn: v['adultOn'] } : {}),
    };
    if (await this.act('ask', input, key => c.ops.iamRequestGuardianConsent(input, { idempotencyKey: key }))) {
      this.toast('inst.admin.consent.asked');
      await this.#show(this.learner);
    }
  }

  #dpaCard(): TemplateResult {
    const c = this.ctx;
    const owner = !!c?.can('owner');
    return this.#dpa.render(this.i18n, d => {
      const current = d.signed && d.textVersion === d.currentVersion;
      return html`${
        d.signed
          ? html`<p>
              ${icon('done')}
              ${this.t('inst.admin.dpa.signed', {
                version: d.textVersion ?? '',
                name: d.signerName ?? '',
                role: d.signerRole ?? '',
                when: d.signedAt ? when(this.i18n, d.signedAt) : '',
              })}
            </p>`
          : html`<p>${this.t('inst.admin.dpa.unsigned')}</p>`
      }
      ${
        current
          ? nothing
          : html`<details open>
                <summary>${this.t('inst.admin.dpa.read', { version: d.currentVersion })}</summary>
                <ol>
                  ${DPA_POINTS.map(n => html`<li>${this.t(`inst.admin.dpa.text.${n}`)}</li>`)}
                </ol>
              </details>
              ${
                owner
                  ? html`<form @submit=${(e: Event) => void this.#sign(e, d.currentVersion)}>
                      <div class="ia-grid">
                        ${field('ad-name', this.t('inst.admin.dpa.name'), html`<input id="ad-name" name="name" required maxlength="200" autocomplete="name" />`)}
                        ${field('ad-role', this.t('inst.admin.dpa.role'), html`<input id="ad-role" name="role" required maxlength="200" autocomplete="organization-title" />`)}
                      </div>
                      <label class="ia-check"
                        ><input
                          type="checkbox"
                          name="agree"
                          required
                        />${this.t('inst.admin.dpa.agree', { version: d.currentVersion })}</label
                      >
                      ${this.busy === 'sign' || this.failure ? this.failed() : nothing}
                      <div class="ia-actions">
                        <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
                          ${icon('edit')}<span>${this.t('inst.admin.dpa.sign')}</span>
                        </button>
                      </div>
                    </form>`
                  : html`<p class="ia-muted">${this.t('inst.admin.dpa.ownerOnly')}</p>`
              }`
      }`;
    });
  }

  #consentPart(): TemplateResult | typeof nothing {
    const s = this.consents;
    if (!s) return nothing;
    if (s.kind === 'loading') return instLoading((k, p) => this.t(k, p));
    if (s.kind === 'error') return instError(this.i18n, s.error, () => void this.#show(this.learner));
    const v = s.value;
    return html`<p class="ia-row">
        <span class="ia-pill">${this.t(v.underAge ? 'inst.admin.consent.underAge' : 'inst.admin.consent.adult')}</span>
        ${v.adultOn ? html`<span class="ia-muted">${this.t('inst.admin.consent.adultOn', { when: this.i18n.format.date(v.adultOn) })}</span>` : nothing}
        ${v.requests.length ? html`<span class="ia-muted">${this.t('inst.admin.consent.waiting', { n: v.requests.length })}</span>` : nothing}
      </p>
      ${consentList(this.i18n, v)}
      <details>
        <summary>${this.t('inst.admin.consent.askGuardian')}</summary>
        <form @submit=${(e: Event) => void this.#ask(e)}>
          ${field(
            'ac-guardian',
            this.t('inst.admin.consent.guardian'),
            peopleSelect('ac-guardian', 'guardian', this.#guardians.value ?? [], k => this.t(k)),
            this.t('inst.admin.consent.guardianTip'),
          )}
          <fieldset class="ia-form">
            <legend>${this.t('inst.admin.consent.purposes')}</legend>
            ${CONSENT_PURPOSES.map(
              p =>
                html`<label class="ia-check"
                  ><input type="checkbox" name="purposes" value=${p} checked />${this.t('inst.admin.purpose.' + p)}</label
                >`,
            )}
          </fieldset>
          ${field('ac-adult', this.t('inst.admin.consent.adultOnField'), html`<input id="ac-adult" name="adultOn" type="date" />`, this.t('inst.admin.consent.adultOnTip'))}
          ${this.failed()}
          <div class="ia-actions">
            <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
              ${icon('send')}<span>${this.t('inst.admin.consent.ask')}</span>
            </button>
          </div>
        </form>
      </details>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const people = this.#people.value ?? [];
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.consent.title')}</h1>
      <div class="ia-card">
        <h2>${this.t('inst.admin.dpa.title')}</h2>
        ${this.#dpaCard()}
      </div>
      <div class="ia-card">
        <h2>${this.t('inst.admin.consent.learners')}</h2>
        <form
          @submit=${(e: Event) => {
            void this.#show(formValues(e)['learner'] ?? '');
          }}
        >
          ${field(
            'ac-learner',
            this.t('inst.admin.consent.learner'),
            peopleSelect('ac-learner', 'learner', people, k => this.t(k), { value: this.learner }),
            this.t('inst.admin.consent.learnerTip'),
          )}
          <div class="ia-actions">
            <button class="ia-btn" type="submit">${icon('search')}<span>${this.t('inst.admin.consent.show')}</span></button>
          </div>
        </form>
        ${this.#consentPart()}
      </div>
    </section>`;
  }
}
