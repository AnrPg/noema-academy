/**
 * #/inst/exams/:examId/accommodations — accommodations at an exam (docs/adr/087; the owner's choice A "Learners with their
 * accommodations", with B and C as other views): learners — one line per learner who has any, a pill per accommodation
 * from the student record and a flag where the result is not comparable; one that changes what the exam measures waits for
 * a person (Apply · Don't apply, assess.apply_accommodations); kinds — grouped by accommodation; learner — what one learner
 * reads before they start. Read again from the records: apply_accommodations without decisions.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { I18n } from '../../../ports/i18n.ts';
import { ExamScreen, pill } from './inst-common.ts';
import { accommodated, byKind, forYou, pickView, VIEWS, type Applied, type Sitting } from './inst-view.ts';

/** an accommodation's words (the student record's, i18n/inst-enrol) */
export const accomWord = (i18n: I18n, a: Applied): string =>
  i18n.t('inst.enrol.accommodation.' + a.kind, {
    percent: a.extraTimePercent ?? a.textScalePercent ?? 0,
    minutes: a.breakMinutesPerHour ?? 0,
  });

/** "For you in this exam": what applies to the learner, in plain words (also the learner's own page) */
export function forYouCard(i18n: I18n, s: Sitting, examMinutes: number, title?: string): TemplateResult {
  const lines = forYou(s, examMinutes);
  return html`<div class="ia-card ex-soft ex-foryou">
    <b>${title ?? i18n.t('inst.exam.ui.accom.forYou')}</b>
    ${lines.map(l =>
      l.key === 'minutes'
        ? html`<span>${i18n.t('inst.exam.ui.accom.minutes', { n: l.minutes, of: l.of })}</span>`
        : html`<span>${accomWord(i18n, l.applied)}</span>`,
    )}
    ${s.pending ? html`<span class="ia-muted">${i18n.t('inst.exam.ui.accom.waiting')}</span>` : nothing}
  </div>`;
}

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const [got, eff] = await Promise.all([
    ctx.ops.assessGet({ tenantId, examId }),
    ctx.ops.assessGetEffectiveAccommodations({ tenantId, examId }),
  ]);
  await ctx.people.load(eff.sittings.map(s => s.learnerId));
  return { exam: got.exam, sittings: eff.sittings };
}

export class ExamAccom extends ExamScreen {
  static override properties = { ...ExamScreen.properties, learner: { state: true } };
  declare learner: string;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.learner = '';
  }

  #apply(decisions?: { learnerId: string; accommodationId: string; decision: 'apply' | 'decline' }[]): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId, ...(decisions ? { decisions } : {}) };
    void this.act('apply', input, key => c.ops.assessApplyAccommodations(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x(decisions ? 'accom.decided' : 'accom.read'));
      void this.#data.reload();
    });
  }

  #pills(s: Sitting): TemplateResult {
    return html`<span class="ia-row">
      ${s.accommodations.map(a =>
        a.decision === 'pending'
          ? html`<span class="ex-pending"
              >${pill(accomWord(this.i18n, a), 'mute')}${pill(this.t('inst.exam.decision.pending'), 'warn')}
              <button
                type="button"
                class="ia-btn ex-apply"
                @click=${() => {
                  this.#apply([{ learnerId: s.learnerId, accommodationId: a.accommodationId, decision: 'apply' }]);
                }}
              >
                ${icon('check')}<span>${this.x('accom.apply')}</span>
              </button>
              <button
                type="button"
                class="ia-btn ex-decline"
                @click=${() => {
                  this.#apply([{ learnerId: s.learnerId, accommodationId: a.accommodationId, decision: 'decline' }]);
                }}
              >
                ${icon('close')}<span>${this.x('accom.decline')}</span>
              </button></span
            >`
          : pill(accomWord(this.i18n, a), a.decision === 'declined' ? 'mute' : ''),
      )}
      ${!s.comparable ? html`${pill(this.x('accom.notComparable'), 'warn')}${this.tip(this.t('inst.exam.not_comparable'))}` : nothing}
    </span>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.accom);
    return html`<section class="ia-page ia-exam ex-accom">
      ${this.#data.render(this.i18n, d => {
        const some = accommodated(d.sittings);
        const body = !some.length
          ? html`<p class="ia-state ia-empty">${this.x('accom.none')}</p>`
          : view === 'kinds'
            ? html`${byKind(some).map(
                (g, i) =>
                  html`<details class="ia-card ex-kind" ?open=${i === 0}>
                    <summary>
                      ${this.x('accom.group', { what: g.learners[0] ? accomWord(this.i18n, g.learners[0].applied) : '', n: g.learners.length })}
                    </summary>
                    <p class="ia-muted">${g.learners.map(l => this.who(l.learnerId)).join(', ')}</p>
                  </details>`,
              )}`
            : view === 'learner'
              ? this.#learnerView(some, d.exam.minutes, d.exam.title)
              : html`<ul class="ia-list">
                  ${some.map(s => html`<li class="ia-item" data-learner=${s.learnerId}><b>${this.who(s.learnerId)}</b>${this.#pills(s)}</li>`)}
                </ul>`;
        return html`${this.examHead(
            d.exam,
            this.x('accom.title'),
            html`<button
              type="button"
              class="ia-btn ex-read"
              ?disabled=${!!this.busy}
              @click=${() => {
                this.#apply();
              }}
            >
              ${icon('regenerate')}<span>${this.x('accom.readAgain')}</span>
            </button>`,
          )}
          ${this.views('exam.accom', view, VIEWS.accom)} ${this.failure('apply')} ${body}
          <p class="ia-muted">${this.x('accom.from')} ${this.tip(this.x('accom.private'))}</p>`;
      })}
    </section>`;
  }

  #learnerView(some: readonly Sitting[], minutes: number, title: string): TemplateResult {
    const chosen = some.find(s => s.learnerId === this.learner) ?? some[0];
    if (!chosen) return html``;
    return html`<div class="ex-field">
        <label for="ex-who">${this.x('variants.learner')}</label>
        <select id="ex-who" @change=${(e: Event) => (this.learner = (e.target as HTMLSelectElement).value)}>
          ${some.map(s => html`<option value=${s.learnerId} ?selected=${s === chosen}>${this.who(s.learnerId)}</option>`)}
        </select>
      </div>
      <h2>${title}</h2>
      ${forYouCard(this.i18n, chosen, minutes)}`;
  }
}
