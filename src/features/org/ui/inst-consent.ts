/**
 * #/inst/admin/consent — the DPA and learners' consents (plan I1-CONS, docs/adr/023): the version of the data processing
 * agreement in force here, shown and signed by the owner only (audit.sign_dpa); a learner's consents per purpose with
 * their text versions, and a request for a guardian's consent, which marks the learner under the age of consent.
 * The owner's design (phase 2 screens, B): two tabs, Agreement and Learners; the learners in a table with a mark per
 * purpose (a card per learner on a phone), read 50 at a time; a learner's name opens their consents and the request to a
 * guardian below the table.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { CONSENT_PURPOSES, DPA_VERSION, type ConsentPurpose } from '../../../contracts/consent.ts';
import type { IamGetConsentsOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { I18n } from '../../../ports/i18n.ts';
import { AdminScreen, field, formValues, peopleSelect, tenantMembers, when, type Member } from './inst-admin-kit.ts';

/**
 * the version of the DPA in force (src/contracts/consent.ts, docs/compliance/DPA.md; its words here:
 * inst.admin.dpa.text.1–5). The screen shows and signs the version the server names (audit.get_dpa currentVersion);
 * this constant is only the version the app was built with.
 */
export { DPA_VERSION };
/** the date of the consent texts and the version a consent records: one place for every screen (consent-text.ts) */
export { CONSENT_TEXT_DATE, consentVersion } from '../../../ui/screens/inst/consent-text.ts';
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

/** a learner's mark for one purpose in the table: given, waiting for a guardian, withdrawn, or none */
export type ConsentMark = 'given' | 'waits' | 'withdrawn' | 'none';
export function consentMark(c: IamGetConsentsOutput, purpose: ConsentPurpose): ConsentMark {
  const row = consentRows(c).find(r => r.purpose === purpose)?.row;
  if (row?.status === 'given') return 'given';
  if (c.requests.some(r => r.purposes.includes(purpose))) return 'waits';
  return row?.status === 'withdrawn' ? 'withdrawn' : 'none';
}

/** how many learners' consents the table reads at a time (one iam.get_consents each) */
export const CONSENT_PAGE = 50;

type Consents = ReadonlyMap<string, IamGetConsentsOutput | { readonly error: unknown }>;

/** the consents of these learners, six calls at a time (a failure is that learner's alone) */
async function readConsents(ctx: InstContext, ids: readonly string[]): Promise<Map<string, IamGetConsentsOutput | { error: unknown }>> {
  const out = new Map<string, IamGetConsentsOutput | { error: unknown }>();
  for (let i = 0; i < ids.length; i += 6)
    await Promise.all(
      ids.slice(i, i + 6).map(id =>
        ctx.ops.iamGetConsents({ tenantId: ctx.tenant.id, learnerId: id }).then(
          (v: IamGetConsentsOutput) => out.set(id, v),
          (error: unknown) => out.set(id, { error }),
        ),
      ),
    );
  return out;
}

export class AdminConsent extends AdminScreen {
  static override properties = { ...AdminScreen.properties, learner: { state: true }, tab: { state: true }, more: { state: true } };
  /** the learner whose consents are open below the table ('' none) */
  declare learner: string;
  declare tab: string;
  /** the next page of the table is being read */
  declare more: boolean;
  #dpa = new InstLoad(this, ctx => ctx.ops.auditGetDpa({ tenantId: ctx.tenant.id }));
  #table = new InstLoad(this, async ctx => {
    const learners = await tenantMembers(ctx, 'learner');
    return {
      learners,
      consents: await readConsents(
        ctx,
        learners.slice(0, CONSENT_PAGE).map(l => l.id),
      ),
    };
  });
  #guardians = new InstLoad(this, ctx => tenantMembers(ctx, 'guardian'));

  constructor() {
    super();
    this.learner = '';
    this.tab = 'dpa';
    this.more = false;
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

  /** one learner's consents read again (after a request to a guardian) */
  async #refresh(id: string): Promise<void> {
    const c = this.ctx,
      t = this.#table.value;
    if (!c || !t) return;
    const m = await readConsents(c, [id]);
    (t.consents as Map<string, unknown>).set(id, m.get(id));
    this.requestUpdate();
  }

  async #showMore(learners: readonly Member[], consents: Consents): Promise<void> {
    const c = this.ctx;
    if (!c || this.more) return;
    this.more = true;
    const next = learners.filter(l => !consents.has(l.id)).slice(0, CONSENT_PAGE);
    const m = await readConsents(
      c,
      next.map(l => l.id),
    );
    for (const [k, v] of m) (consents as Map<string, unknown>).set(k, v);
    this.more = false;
  }

  async #open(id: string): Promise<void> {
    this.learner = this.learner === id ? '' : id;
    this.failure = null;
    await this.updateComplete;
    if (this.learner) this.querySelector<HTMLElement>('#ac-detail')?.focus();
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
      await this.#refresh(this.learner);
    }
  }

  #dpaPanel(): TemplateResult {
    const c = this.ctx;
    const owner = !!c?.can('owner');
    return this.#dpa.render(this.i18n, d => {
      const current = d.signed && d.textVersion === d.currentVersion;
      return html`${
          d.signed
            ? html`<p class="ia-row">
                <span class="ia-pill ${current ? 'ia-ok' : 'ia-warn'}"
                  >${this.t('inst.admin.dpa.signedPill', { version: d.textVersion ?? '', when: d.signedAt ? this.i18n.format.date(d.signedAt) : '' })}</span
                ><noema-tip topic=${this.t('inst.admin.dpa.title')}
                  >${this.t('inst.admin.dpa.signed', {
                    version: d.textVersion ?? '',
                    name: d.signerName ?? '',
                    role: d.signerRole ?? '',
                    when: d.signedAt ? when(this.i18n, d.signedAt) : '',
                  })}</noema-tip
                >
              </p>`
            : html`<p><span class="ia-pill ia-warn">${this.t('inst.admin.dpa.needed')}</span> ${this.t('inst.admin.dpa.unsigned')}</p>`
        }
        <details ?open=${!current}>
          <summary>${current ? this.t('inst.admin.dpa.readIt') : this.t('inst.admin.dpa.read', { version: d.currentVersion })}</summary>
          <ol>
            ${DPA_POINTS.map(n => html`<li>${this.t(`inst.admin.dpa.text.${n}`)}</li>`)}
          </ol>
        </details>
        ${
          current
            ? nothing
            : owner
              ? html`<form @submit=${(e: Event) => void this.#sign(e, d.currentVersion)}>
                  <div class="ia-grid">
                    ${field('ad-name', this.t('inst.admin.dpa.name'), html`<input id="ad-name" name="name" required maxlength="200" autocomplete="name" />`)}
                    ${field('ad-role', this.t('inst.admin.dpa.role'), html`<input id="ad-role" name="role" required maxlength="200" autocomplete="organization-title" />`)}
                  </div>
                  <label class="ia-check"
                    ><input type="checkbox" name="agree" required />${this.t('inst.admin.dpa.agree', { version: d.currentVersion })}</label
                  >
                  ${this.failed('sign')}
                  <div class="ia-actions">
                    <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
                      ${icon('edit')}<span>${this.t('inst.admin.dpa.sign')}</span>
                    </button>
                  </div>
                </form>`
              : html`<p class="ia-muted">${this.t('inst.admin.dpa.ownerOnly')}</p>`
        }`;
    });
  }

  /** a learner's mark for one purpose: a tick, "Waits", "Withdrawn" or a dash, each with words for a screen reader */
  #mark(m: ConsentMark): TemplateResult {
    const words = this.t('inst.admin.consent.mark.' + m);
    if (m === 'given') return html`<span class="ad-mark" title=${words}>${icon('check')}<span class="ia-vh">${words}</span></span>`;
    if (m === 'none') return html`<span aria-hidden="true">—</span><span class="ia-vh">${words}</span>`;
    return html`<span class="ia-pill ${m === 'waits' ? 'ia-warn' : ''}">${words}</span>`;
  }

  #learnersPanel(): TemplateResult {
    return this.#table.render(
      this.i18n,
      ({ learners, consents }) => {
        const shown = learners.filter(l => consents.has(l.id));
        const waiting = shown.filter(l => {
          const v = consents.get(l.id);
          return v && !('error' in v) && v.requests.length > 0;
        }).length;
        return html`<div class="ad-table">
            <table>
              <caption class="ia-vh">
                ${this.t('inst.admin.consent.learners')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">${this.t('inst.admin.consent.learner')}</th>
                  ${CONSENT_PURPOSES.map(p => html`<th scope="col">${this.t('inst.admin.purpose.' + p)}</th>`)}
                </tr>
              </thead>
              <tbody>
                ${shown.map(l => {
                  const v = consents.get(l.id);
                  return html`<tr>
                    <th scope="row">
                      <button
                        class="ad-link"
                        type="button"
                        data-id=${l.id}
                        aria-expanded=${String(this.learner === l.id)}
                        aria-controls="ac-detail"
                        @click=${() => void this.#open(l.id)}
                      >
                        ${l.name ?? this.t('inst.person.unnamed')}
                      </button>
                      ${v && !('error' in v) && v.underAge ? html`<span class="ia-pill">${this.t('inst.admin.consent.minor')}</span>` : nothing}
                    </th>
                    ${
                      !v || 'error' in v
                        ? html`<td colspan=${CONSENT_PURPOSES.length} class="ia-err">${this.t('inst.admin.consent.unread')}</td>`
                        : CONSENT_PURPOSES.map(
                            p => html`<td data-label=${this.t('inst.admin.purpose.' + p)}>${this.#mark(consentMark(v, p))}</td>`,
                          )
                    }
                  </tr>`;
                })}
              </tbody>
            </table>
          </div>
          ${waiting ? html`<p class="ia-muted">${this.t('inst.admin.consent.waitingAll', { n: waiting })}</p>` : nothing}
          ${
            shown.length < learners.length
              ? html`<div class="ia-actions">
                  <button class="ia-btn" type="button" ?disabled=${this.more} @click=${() => void this.#showMore(learners, consents)}>
                    ${icon('down')}<span>${this.t('inst.admin.consent.more')}</span>
                  </button>
                </div>`
              : nothing
          }
          ${this.#detail(consents)}`;
      },
      { when: t => !t.learners.length, text: this.t('inst.admin.consent.noLearners') },
    );
  }

  /** the open learner's consents and the request to a guardian (the part the table opens) */
  #detail(consents: Consents): TemplateResult | typeof nothing {
    const c = this.ctx,
      v = this.learner ? consents.get(this.learner) : undefined;
    if (!c || !v || 'error' in v) return nothing;
    return html`<div class="ia-card ad-fold" id="ac-detail" tabindex="-1">
      <div class="as-split">
        <h2>${this.t('inst.admin.consent.of', { name: personName(c, this.t.bind(this), this.learner) })}</h2>
        <button class="ia-btn" type="button" aria-label=${this.t('inst.admin.consent.close')} @click=${() => void this.#close()}>
          ${icon('close')}
        </button>
      </div>
      <p class="ia-row">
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
          ${this.failed('ask')}
          <div class="ia-actions">
            <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
              ${icon('send')}<span>${this.t('inst.admin.consent.ask')}</span>
            </button>
          </div>
        </form>
      </details>
    </div>`;
  }

  async #close(): Promise<void> {
    const id = this.learner;
    this.learner = '';
    await this.updateComplete;
    this.querySelector<HTMLButtonElement>(`.ad-table button[data-id="${CSS.escape(id)}"]`)?.focus();
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const t = this.#table.value;
    const waits = t ? [...t.consents.values()].filter(v => !('error' in v) && v.requests.length > 0).length : 0;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.consent.title')}</h1>
      <noema-tabs
        label=${this.t('inst.admin.consent.title')}
        .tabs=${[
          { id: 'dpa', label: this.t('inst.admin.consent.tab.dpa') },
          { id: 'learners', label: this.t('inst.admin.consent.tab.learners'), ...(waits ? { badge: waits } : {}) },
        ]}
        selected=${this.tab}
        @noema-change=${(e: CustomEvent<{ id: string }>) => {
          this.tab = e.detail.id;
        }}
      >
        <div slot="dpa" class="ad-fold">${this.#dpaPanel()}</div>
        <div slot="learners" class="ad-fold">${this.#learnersPanel()}</div>
      </noema-tabs>
    </section>`;
  }
}
