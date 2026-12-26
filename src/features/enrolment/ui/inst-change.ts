/**
 * #/inst/enrol/learner/:personId/change — "Change enrolment" (the owner's choice C: steps; docs/adr/077). 1 · What
 * changes: the changes the enrolment allows now (the others are shown greyed, with why); 2 · Details: the reason (always),
 * and what the change needs — the end of a suspension, the other {class} of a change of section, where a transfer goes;
 * 3 · Check: what follows, then Confirm. A change the lifecycle refuses is said in plain words (inst.enrol.problem.<rule>).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { LIFECYCLE_ACTIONS } from '../../../contracts/enrolment.ts';
import { field, SchoolScreen, stepList } from '../../org/ui/school-kit.ts';
import { currentEnrolment, loadRecord } from './inst-record.ts';

type Action = (typeof LIFECYCLE_ACTIONS)[number];

/** what follows a change, as keys of inst.enrol.ui.change.follow.* */
export function followsOf(a: Action): readonly string[] {
  const freed = ['withdraw', 'graduate', 'transfer', 'change_section'].includes(a);
  return [
    ...(a === 'suspend' ? ['staysOnRoster'] : []),
    ...(a === 'resume' ? ['backActive'] : []),
    ...(a === 'change_section' ? ['newClass'] : []),
    ...(a === 'transfer' ? ['transfer'] : []),
    ...(['withdraw', 'graduate'].includes(a) ? ['ends'] : []),
    ...(a === 'archive' ? ['archived'] : []),
    'keptInRecord',
    ...(freed ? ['placeFreed'] : []),
  ];
}

export class EnrolChange extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, step: { state: true }, action: { state: true } };
  declare step: number;
  declare action: Action | '';
  #reason = '';
  #until = '';
  #toClass = '';
  #destination = '';
  #data = new InstLoad(this, loadRecord);

  constructor() {
    super();
    this.step = 0;
    this.action = '';
  }

  async #confirm(c: InstContext, enrolmentId: string, revision: number): Promise<void> {
    const a = this.action;
    if (!a) return;
    const base = { tenantId: c.tenant.id, enrolmentId, reason: this.#reason.trim(), revision };
    const k = (key: string) => ({ idempotencyKey: key });
    const run = (key: string): Promise<unknown> => {
      switch (a) {
        case 'suspend':
          return c.ops.enrolSuspend({ ...base, ...(this.#until ? { until: this.#until + 'T00:00:00Z' } : {}) }, k(key));
        case 'resume':
          return c.ops.enrolResume(base, k(key));
        case 'withdraw':
          return c.ops.enrolWithdraw(base, k(key));
        case 'graduate':
          return c.ops.enrolGraduate(base, k(key));
        case 'transfer':
          return c.ops.enrolTransfer(
            { ...base, ...(this.#toClass ? { toClassId: this.#toClass } : { destination: this.#destination.trim() }) },
            k(key),
          );
        case 'change_section':
          return c.ops.enrolChangeSection({ ...base, toClassId: this.#toClass }, k(key));
        case 'archive':
          return c.ops.enrolArchive(base, k(key));
      }
    };
    const r = await this.act('confirm', { a, base, u: this.#until, t: this.#toClass, d: this.#destination }, run);
    if (r) {
      this.toast('inst.enrol.ui.change.done', { change: this.t('inst.enrol.action.' + a, this.words4) });
      c.go(c.href('enrol.record', { personId: c.params['personId'] ?? '' }));
    }
  }

  #next(): void {
    const a = this.action;
    if (this.step === 0 && !a) {
      this.refuse('next', this.t('inst.enrol.ui.change.pickOne'));
      return;
    }
    if (this.step === 1) {
      if (!this.#reason.trim()) {
        this.refuse('next', this.t('inst.enrol.problem.reason_missing'));
        return;
      }
      if (a === 'change_section' && !this.#toClass) {
        this.refuse('next', this.t('inst.enrol.ui.change.pickClass', this.words4));
        return;
      }
      if (a === 'transfer' && !this.#toClass && !this.#destination.trim()) {
        this.refuse('next', this.t('inst.enrol.problem.no_target', this.words4));
        return;
      }
    }
    this.forget();
    this.step++;
  }

  #page(c: InstContext, d: Awaited<ReturnType<typeof loadRecord>>): TemplateResult {
    const e = currentEnrolment(d.history.enrolments);
    const name = personName(c, this.t.bind(this), d.record.personId);
    const names = [
      this.t('inst.enrol.ui.change.stepWhat'),
      this.t('inst.enrol.ui.change.stepDetails'),
      this.t('inst.enrol.ui.change.stepCheck'),
    ];
    const head = html`<div class="ia-head">
        <h1 tabindex="-1">${this.t('inst.enrol.ui.change.title')} <span class="ia-muted">· ${name}</span></h1>
      </div>
      ${stepList(this.t('inst.enrol.ui.change.steps'), names, this.step)}`;
    if (!e)
      return html`${head}
        <p class="ia-muted">${this.t('inst.enrol.ui.change.noEnrolment')}</p>`;
    const cls = e.classId ? (d.classes.get(e.classId) ?? this.word('class')) : '';
    const back = html`<button type="button" class="ia-btn" @click=${() => (this.step = Math.max(0, this.step - 1))}>
      ${icon('prev')}<span>${this.t('inst.enrol.ui.back')}</span>
    </button>`;
    const next = html`<button
      type="button"
      class="ia-btn ia-main ec-next"
      @click=${() => {
        this.#next();
      }}
    >
      ${icon('forward')}<span>${this.t('inst.enrol.ui.next')}</span>
    </button>`;
    let body: TemplateResult;
    if (this.step === 0)
      body = html`<fieldset class="ec-what">
          <legend>
            ${this.t('inst.enrol.ui.change.now', { state: this.t('inst.enrol.state.' + e.state, this.words4) })}${cls ? ' · ' + cls : ''}
          </legend>
          ${LIFECYCLE_ACTIONS.map(a => {
            const ok = e.allowed.includes(a);
            return html`<label class="ia-check ${ok ? '' : 'ec-off'}">
              <input
                type="radio"
                name="ec-action"
                value=${a}
                ?checked=${this.action === a}
                ?disabled=${!ok}
                @change=${() => {
                  this.action = a;
                  this.forget();
                }}
              />
              <span
                >${this.t('inst.enrol.action.' + a, this.words4)}${ok ? nothing : html` <span class="ia-muted">— ${this.t('inst.enrol.ui.change.notNow', { state: this.t('inst.enrol.state.' + e.state, this.words4) })}</span>`}</span
              >
            </label>`;
          })}
        </fieldset>
        ${this.failed('next')}
        <div class="ia-actions">
          <a class="ia-btn" href=${c.href('enrol.record', { personId: d.record.personId })}
            >${icon('close')}<span>${this.t('inst.enrol.ui.close')}</span></a
          >${next}
        </div>`;
    else if (this.step === 1) {
      const a = this.action;
      const others = [...d.classes].filter(([id]) => id !== e.classId);
      body = html`<div class="sc-two">
          ${field('ec-reason', this.t('inst.enrol.ui.reason'), html`<input id="ec-reason" .value=${this.#reason} maxlength="500" required @input=${(x: Event) => (this.#reason = (x.target as HTMLInputElement).value)} />`, this.t('inst.enrol.ui.reasonTip'))}
          ${a === 'suspend' ? field('ec-until', this.t('inst.enrol.ui.change.until'), html`<input id="ec-until" type="date" .value=${this.#until} @input=${(x: Event) => (this.#until = (x.target as HTMLInputElement).value)} />`) : nothing}
          ${
            a === 'change_section' || a === 'transfer'
              ? field(
                  'ec-class',
                  this.t(a === 'transfer' ? 'inst.enrol.ui.change.toClassHere' : 'inst.enrol.ui.change.toClass', this.words4),
                  html`<select id="ec-class" @change=${(x: Event) => (this.#toClass = (x.target as HTMLSelectElement).value)}>
                    <option value="">${this.t('inst.enrol.ui.change.pickClassOption', this.words4)}</option>
                    ${others.map(([id, title]) => html`<option value=${id} ?selected=${id === this.#toClass}>${title}</option>`)}
                  </select>`,
                )
              : nothing
          }
          ${
            a === 'transfer'
              ? field(
                  'ec-dest',
                  this.t('inst.enrol.ui.change.destination'),
                  html`<input
                    id="ec-dest"
                    .value=${this.#destination}
                    maxlength="200"
                    @input=${(x: Event) => (this.#destination = (x.target as HTMLInputElement).value)}
                  />`,
                  this.t('inst.enrol.ui.change.destinationTip', this.words4),
                )
              : nothing
          }
        </div>
        ${this.failed('next')}
        <div class="ia-actions">${back}${next}</div>`;
    } else {
      const a = this.action || 'suspend';
      const to = this.#toClass ? (d.classes.get(this.#toClass) ?? '') : this.#destination;
      body = html`<h2>${this.t('inst.enrol.action.' + a, this.words4)}</h2>
        <ul class="ec-follows">
          ${followsOf(a).map(f => html`<li>${this.t('inst.enrol.ui.change.follow.' + f, { ...this.words4, cls, to })}</li>`)}
        </ul>
        <p class="ia-muted">${this.t('inst.enrol.ui.change.because', { reason: this.#reason })}</p>
        ${this.failed('confirm')}
        <div class="ia-actions">
          ${back}
          <button
            type="button"
            class="ia-btn ia-main ec-confirm"
            ?disabled=${!!this.busy}
            @click=${() => void this.#confirm(c, e.id, e.revision)}
          >
            ${icon('check')}<span>${this.t('inst.enrol.ui.change.confirm')}</span>
          </button>
        </div>`;
    }
    return html`${head}
      <div class="ec-step" data-step=${this.step}>${body}</div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page ec-page">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }
}
