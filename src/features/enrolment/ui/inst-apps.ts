/**
 * #/inst/enrol/applications — "Applications and waitlist" (the owner's choice B: a table with a filter; docs/adr/077).
 * Every application in one table, filtered by its state (and its intake when there are several); open one to see the
 * family's answers and decide — offer a place, put it on the waitlist or decline, always with a reason. A place that frees
 * up goes to the first on the waitlist by itself; the intakes fold below shows places and offers the free ones now.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { EnrolListApplicationsOutput, EnrolListIntakesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { APPLICATION_DECISIONS, APPLICATION_STATUSES } from '../../../contracts/enrolment.ts';
import { field, formValues, pill, SchoolScreen, viewPick } from '../../org/ui/school-kit.ts';

type Application = EnrolListApplicationsOutput['applications'][number];
type Intake = EnrolListIntakesOutput['intakes'][number];
type Status = Application['status'];

interface Apps {
  readonly intakes: readonly Intake[];
  readonly apps: readonly Application[];
  readonly classes: readonly { readonly id: string; readonly title: string }[];
}

export const STATUS_TONE: Readonly<Record<Status, '' | 'ok' | 'warn' | 'bad'>> = {
  submitted: '',
  waitlisted: 'warn',
  offered: 'ok',
  enrolled: 'ok',
  declined: 'bad',
  lapsed: 'bad',
};

/** the decisions an application in this state can take (the server refuses the others) */
export const decisionsFor = (s: Status): readonly (typeof APPLICATION_DECISIONS)[number][] =>
  s === 'submitted' ? APPLICATION_DECISIONS : s === 'waitlisted' ? ['offer', 'decline'] : s === 'offered' ? ['decline'] : [];

/** the applications a filter keeps: a state ('all' every one) and an intake ('' every one) */
export const filterApps = (apps: readonly Application[], status: string, intake: string): Application[] =>
  apps.filter(a => (status === 'all' || a.status === status) && (!intake || a.intakeId === intake));

export class EnrolApps extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, status: { state: true }, intake: { state: true }, open: { state: true } };
  declare status: string;
  declare intake: string;
  /** the application open now ('' none) */
  declare open: string;
  #data = new InstLoad<Apps>(this, async ctx => {
    const [i, a, classes] = await Promise.all([
      ctx.ops.enrolListIntakes({ tenantId: ctx.tenant.id }),
      ctx.ops.enrolListApplications({ tenantId: ctx.tenant.id }),
      ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
        r => r.spaces,
        () => [],
      ),
    ]);
    return { intakes: i.intakes, apps: a.applications, classes };
  });

  constructor() {
    super();
    this.status = 'all';
    this.intake = '';
    this.open = '';
  }

  #day(iso: string): string {
    return this.i18n.format.date(iso, { dateStyle: 'medium' });
  }

  async #decide(e: Event, c: InstContext, a: Application): Promise<void> {
    const v = formValues(e);
    const decision = (APPLICATION_DECISIONS as readonly string[]).includes(v['decision'] ?? '')
      ? (v['decision'] as (typeof APPLICATION_DECISIONS)[number])
      : null;
    if (!decision || !v['reason']) {
      this.refuse('decide', this.t('inst.enrol.problem.reason_missing'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      applicationId: a.id,
      decision,
      reason: v['reason'],
      revision: a.revision,
      ...(decision === 'offer' && v['classId'] ? { classId: v['classId'] } : {}),
    };
    const r = await this.act('decide', input, key => c.ops.enrolDecideApplication(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.enrol.ui.apps.decided.' + decision, { name: a.details?.learner.name ?? '' });
      this.open = '';
      await this.#data.reload();
    }
  }

  async #promote(c: InstContext, i: Intake): Promise<void> {
    const input = { tenantId: c.tenant.id, intakeId: i.id };
    const r = await this.act('promote', input, key => c.ops.enrolPromoteFromWaitlist(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.enrol.ui.apps.promoted', { n: r.offered.length });
      await this.#data.reload();
    }
  }

  async #intake(e: Event, c: InstContext): Promise<void> {
    const v = formValues(e);
    const input = {
      tenantId: c.tenant.id,
      name: v['name'] ?? '',
      places: Math.max(0, Number(v['places']) || 0),
      open: v['open'] === 'on',
      ...(Number(v['days']) > 0 ? { offerDays: Number(v['days']) } : {}),
    };
    const r = await this.act('intake', input, key => c.ops.enrolSetIntake(input, { idempotencyKey: key }));
    if (r) {
      (e.target as HTMLFormElement).reset();
      this.toast('inst.enrol.ui.apps.intakeSaved', { name: r.intake.name });
      await this.#data.reload();
    }
  }

  #panel(c: InstContext, d: Apps, a: Application): TemplateResult {
    const det = a.details;
    const can = decisionsFor(a.status);
    const facts: [string, string][] = [
      [
        this.t('inst.enrol.ui.apps.born'),
        det?.learner.dateOfBirth
          ? this.i18n.format.date(det.learner.dateOfBirth + 'T00:00:00Z', { dateStyle: 'medium', timeZone: 'UTC' })
          : '—',
      ],
      [
        this.t('inst.enrol.ui.apps.guardian'),
        det ? `${det.guardian.name} · ${this.t('inst.enrol.relationship.' + det.guardian.relationship)}` : '—',
      ],
      [this.t('inst.enrol.ui.apps.contact'), [det?.guardian.email, det?.guardian.phone].filter(Boolean).join(' · ') || '—'],
      [this.t('inst.enrol.ui.apps.school'), det?.learner.currentSchool || '—'],
    ];
    return html`<section class="ia-card ea-open" aria-labelledby="ea-oh">
      <div class="ia-head">
        <h2 id="ea-oh" tabindex="-1">${det?.learner.name ?? this.t('inst.person.unnamed')}</h2>
        ${pill(this.t('inst.enrol.application.' + a.status), STATUS_TONE[a.status])}
      </div>
      <dl class="sc-facts">
        ${facts.map(
          ([k, v]) =>
            html`<div>
              <dt>${k}</dt>
              <dd>${v}</dd>
            </div>`,
        )}
      </dl>
      ${det?.notes ? html`<p class="ia-muted">${det.notes}</p>` : nothing}
      ${a.reason ? html`<p class="ia-muted">${this.t('inst.enrol.ui.apps.lastReason', { reason: a.reason })}</p>` : nothing}
      ${
        can.length
          ? html`<form @submit=${(e: Event) => void this.#decide(e, c, a)} novalidate>
              <fieldset class="ea-decision">
                <legend>${this.t('inst.enrol.ui.apps.decide')}</legend>
                ${can.map(
                  (x, i) =>
                    html`<label class="ia-check"
                      ><input type="radio" name="decision" value=${x} ?checked=${i === 0} />${this.t('inst.enrol.decision.' + x)}</label
                    >`,
                )}
              </fieldset>
              <div class="sc-two">
                ${field('ea-reason', this.t('inst.enrol.ui.reason'), html`<input id="ea-reason" name="reason" required maxlength="500" />`, this.t('inst.enrol.ui.reasonTip'))}
                ${
                  can.includes('offer') && d.classes.length
                    ? field(
                        'ea-class',
                        this.t('inst.enrol.ui.apps.into', this.words4),
                        html`<select id="ea-class" name="classId">
                          <option value="">${this.t('inst.enrol.ui.apps.anyClass', this.words4)}</option>
                          ${d.classes.map(x => html`<option value=${x.id}>${x.title}</option>`)}
                        </select>`,
                      )
                    : nothing
                }
              </div>
              ${this.failed('decide')}
              <div class="ia-actions">
                <button type="submit" class="ia-btn ia-main ea-go" ?disabled=${!!this.busy}>
                  ${icon('check')}<span>${this.t('inst.enrol.ui.apps.decideGo')}</span>
                </button>
                <button type="button" class="ia-btn" @click=${() => (this.open = '')}>
                  ${icon('close')}<span>${this.t('inst.enrol.ui.close')}</span>
                </button>
              </div>
            </form>`
          : html`<div class="ia-actions">
              <button type="button" class="ia-btn" @click=${() => (this.open = '')}>
                ${icon('close')}<span>${this.t('inst.enrol.ui.close')}</span>
              </button>
            </div>`
      }
    </section>`;
  }

  #table(d: Apps, list: readonly Application[]): TemplateResult {
    const intakeName = (id: string): string => d.intakes.find(i => i.id === id)?.name ?? '—';
    const col = (k: string): string => this.t('inst.enrol.ui.apps.col.' + k);
    return html`<div class="ad-table ea-table">
      <table>
        <thead>
          <tr>
            <th scope="col">${col('learner')}</th>
            <th scope="col">${col('intake')}</th>
            <th scope="col">${col('status')}</th>
            <th scope="col">${col('applied')}</th>
          </tr>
        </thead>
        <tbody>
          ${list.map(
            a =>
              html`<tr data-app=${a.id} data-status=${a.status}>
                <th scope="row">
                  <button
                    type="button"
                    class="ad-link ea-name"
                    aria-expanded=${this.open === a.id ? 'true' : 'false'}
                    @click=${() => {
                      this.open = this.open === a.id ? '' : a.id;
                      this.forget();
                      void this.updateComplete.then(() => this.querySelector<HTMLElement>('#ea-oh')?.focus());
                    }}
                  >
                    ${a.details?.learner.name ?? this.t('inst.person.unnamed')}
                  </button>
                </th>
                <td data-label=${col('intake')}>${intakeName(a.intakeId)}</td>
                <td data-label=${col('status')}>
                  ${pill(this.t('inst.enrol.application.' + a.status), STATUS_TONE[a.status])}
                  ${a.waitlistPosition ? html`<span class="ia-muted">${this.t('inst.enrol.ui.apps.position', { n: a.waitlistPosition })}</span>` : nothing}
                </td>
                <td data-label=${col('applied')}>${this.#day(a.submittedAt)}</td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
  }

  #intakes(c: InstContext, d: Apps): TemplateResult {
    return html`<details class="ad-fold ea-intakes" ?open=${!d.intakes.length}>
      <summary>${icon('list')}<span>${this.t('inst.enrol.ui.apps.intakes', { n: d.intakes.length })}</span></summary>
      <ul class="ia-list">
        ${d.intakes.map(
          i =>
            html`<li class="ia-item" data-intake=${i.id}>
              <span class="as-split"
                ><b>${i.name}</b>${i.open ? pill(this.t('inst.enrol.ui.apps.open'), 'ok') : pill(this.t('inst.enrol.ui.apps.closed'))}</span
              >
              <span class="ia-muted"
                >${this.t('inst.enrol.ui.apps.places', { places: i.places, free: i.free ?? 0, waiting: i.waiting ?? 0 })}</span
              >
              ${
                (i.free ?? 0) > 0 && (i.waiting ?? 0) > 0
                  ? html`<span
                      ><button type="button" class="ia-btn ea-promote" ?disabled=${!!this.busy} @click=${() => void this.#promote(c, i)}>
                        ${icon('forward')}<span>${this.t('inst.enrol.ui.apps.promote')}</span>
                      </button></span
                    >`
                  : nothing
              }
            </li>`,
        )}
      </ul>
      ${this.failed('promote')}
      <form class="ea-newintake" @submit=${(e: Event) => void this.#intake(e, c)} novalidate>
        <h3>${this.t('inst.enrol.ui.apps.newIntake')}</h3>
        <div class="sc-two">
          ${field('ei-name', this.t('inst.enrol.ui.apps.intakeName'), html`<input id="ei-name" name="name" required maxlength="120" />`)}
          ${field('ei-places', this.t('inst.enrol.ui.apps.placesLabel'), html`<input id="ei-places" name="places" type="number" min="0" value="25" inputmode="numeric" />`)}
          ${field('ei-days', this.t('inst.enrol.ui.apps.offerDays'), html`<input id="ei-days" name="days" type="number" min="1" value="5" inputmode="numeric" />`)}
        </div>
        <label class="ia-check"><input type="checkbox" name="open" checked />${this.t('inst.enrol.ui.apps.openNow')}</label>
        ${this.failed('intake')}
        <div class="ia-actions">
          <button type="submit" class="ia-btn" ?disabled=${!!this.busy}>
            ${icon('plus')}<span>${this.t('inst.enrol.ui.apps.saveIntake')}</span>
          </button>
        </div>
      </form>
    </details>`;
  }

  #page(c: InstContext, d: Apps): TemplateResult {
    const seen = APPLICATION_STATUSES.filter(s => d.apps.some(a => a.status === s));
    const list = filterApps(d.apps, this.status, this.intake);
    const open = d.apps.find(a => a.id === this.open);
    const waiting = d.apps.filter(a => a.status === 'submitted' || a.status === 'waitlisted').length;
    return html`<div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${this.t('inst.enrol.ui.apps.title')}</h1>
          ${instTip(this.t.bind(this), this.t('inst.enrol.ui.apps.tip'))}</span
        >
        ${waiting ? pill(this.t('inst.enrol.ui.apps.openCount', { n: waiting })) : nothing}
      </div>
      <div class="ia-row ea-filters">
        ${viewPick(
          this.t('inst.enrol.ui.apps.filter'),
          [
            { id: 'all', label: this.t('inst.enrol.ui.apps.all', { n: d.apps.length }) },
            ...seen.map(s => ({ id: s, label: this.t('inst.enrol.application.' + s) })),
          ],
          this.status,
          v => {
            this.status = v;
          },
          'ea-status',
        )}
        ${
          d.intakes.length > 1
            ? html`<label class="ia-vh" for="ea-intake">${this.t('inst.enrol.ui.apps.col.intake')}</label>
                <select id="ea-intake" class="ea-intake" @change=${(e: Event) => (this.intake = (e.target as HTMLSelectElement).value)}>
                  <option value="">${this.t('inst.enrol.ui.apps.allIntakes')}</option>
                  ${d.intakes.map(i => html`<option value=${i.id} ?selected=${i.id === this.intake}>${i.name}</option>`)}
                </select>`
            : nothing
        }
      </div>
      ${list.length ? this.#table(d, list) : html`<p class="ia-muted">${this.t('inst.enrol.ui.apps.none')}</p>`}
      ${open ? this.#panel(c, d, open) : nothing} ${this.#intakes(c, d)}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page ea-page">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }
}
