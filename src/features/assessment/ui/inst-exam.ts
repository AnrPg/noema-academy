/**
 * #/inst/exams/:examId — one exam (docs/adr/087): its kind, day, minutes and learners, the way to each of its pages
 * (blueprint, variants, accommodations, the sheet of an oral or practical one, marking, appeals, item analysis, diagnosis),
 * and its day and start (assess.schedule).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { ExamScreen, field, pill } from './inst-common.ts';

export class ExamHub extends ExamScreen {
  /** the open screen's crumb is the exam's title (phase-4 review S3-18) */
  #crumbed(title: string): typeof nothing {
    this.nameCrumb(title);
    return nothing;
  }

  static override properties = { ...ExamScreen.properties, editing: { state: true } };
  declare editing: boolean;
  #data = new InstLoad(this, ctx => ctx.ops.assessGet({ tenantId: ctx.tenant.id, examId: ctx.params['examId'] ?? '' }));

  constructor() {
    super();
    this.editing = false;
  }

  #schedule(ev: SubmitEvent, revision: number): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const day = field(f, 'day'),
      starts = field(f, 'starts');
    if (!day || !starts) {
      this.fail('schedule', this.x('exam.pickDay'));
      return;
    }
    const input = { tenantId: c.tenant.id, examId: this.examId, revision, day, starts };
    void this.act('schedule', input, key => c.ops.assessSchedule(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('exam.scheduled'));
      this.editing = false;
      void this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-exam ex-hub">
      ${this.#data.render(this.i18n, d => {
        const e = d.exam;
        const at = (id: string) => c.href(id, { examId: e.id });
        const pages: [string, IconName, string, string][] = [
          ['exam.blueprint', 'cards', 'blueprint.title', 'exam.blueprintSub'],
          ['exam.variants', 'copy', 'variants.title', 'exam.variantsSub'],
          ['exam.accom', 'user', 'accom.title', 'exam.accomSub'],
          ...(e.kind === 'written'
            ? ([['exam.marking', 'edit', 'marking.title', 'exam.markingSub']] as [string, IconName, string, string][])
            : ([['exam.sheet', 'list', 'sheet.title', 'exam.sheetSub']] as [string, IconName, string, string][])),
          ['exam.analysis', 'progress', 'analysis.title', 'exam.analysisSub'],
          ['exam.diagnosis', 'target', 'diagnosis.title', 'exam.diagnosisSub'],
        ];
        return html`<div class="ia-head">
            <h1>${e.title}</h1>
            ${this.#crumbed(e.title)} ${pill(this.t('inst.exam.status.' + e.status), e.status === 'draft' ? 'mute' : '')}
          </div>
          <p class="ia-muted">
            ${this.examLine(e)} · ${this.x('exam.minutes', { n: e.minutes })} · ${this.x('exam.learners', { n: d.sittings.length })}
          </p>
          ${
            this.editing
              ? html`<form
                  class="ia-card ex-form"
                  novalidate
                  @submit=${(ev: SubmitEvent) => {
                    this.#schedule(ev, e.revision);
                  }}
                  @input=${() => {
                    this.clearFail();
                  }}
                >
                  <div class="ex-field">
                    <label for="ex-day">${this.x('exam.day')}</label
                    ><input id="ex-day" name="day" type="date" value=${e.day ?? ''} required />
                  </div>
                  <div class="ex-field">
                    <label for="ex-starts">${this.x('exam.starts')}</label
                    ><input id="ex-starts" name="starts" type="time" value=${e.starts ?? '09:00'} required />
                  </div>
                  ${this.failure('schedule')}
                  <div class="ia-actions">
                    <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy}>
                      ${icon('check')}<span>${this.x('save')}</span>
                    </button>
                    <button type="button" class="ia-btn" @click=${() => (this.editing = false)}>${this.x('cancel')}</button>
                  </div>
                </form>`
              : e.status !== 'cancelled'
                ? html`<div class="ia-actions">
                    <button type="button" class="ia-btn ex-when" @click=${() => (this.editing = true)}>
                      ${icon('edit')}<span>${this.x(e.day ? 'exam.move' : 'exam.schedule')}</span>
                    </button>
                  </div>`
                : nothing
          }
          <ul class="ia-list ex-pages">
            ${pages.map(
              ([id, ico, title, sub]) =>
                html`<li>
                  <a class="ia-item" data-page=${id} href=${at(id)}>
                    <span class="ex-split"><b>${this.x(title)}</b>${icon(ico)}</span>
                    <span class="ia-muted">${this.x(sub)}</span>
                  </a>
                </li>`,
            )}
            <li>
              <a class="ia-item" data-page="exam.appeals" href=${c.href('exam.appeals', {}, { examId: e.id })}>
                <span class="ex-split"><b>${this.x('appeals.title')}</b>${icon('flag')}</span>
                <span class="ia-muted">${this.x('exam.appealsSub')}</span>
              </a>
            </li>
          </ul>`;
      })}
    </section>`;
  }
}
