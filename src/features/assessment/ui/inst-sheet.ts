/**
 * #/inst/exams/:examId/sheet — the sheet of an oral or practical exam (docs/adr/087; the owner's choice C "Rubric table",
 * and B as well): table — criteria as rows and levels as columns, a press on a cell gives that level
 * (assess.mark_criterion, with the time it was given on the device); one — one criterion at a time with big buttons and a
 * timer at the top. A learner's sheet opens with Start (assess.start_oral).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { AssessGetOralSheetOutput } from '../../../contracts/generated/ops-sdk.ts';
import { ExamScreen, pill, table } from './inst-common.ts';
import { pickView, VIEWS } from './inst-view.ts';

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const [got, sheet] = await Promise.all([ctx.ops.assessGet({ tenantId, examId }), ctx.ops.assessGetOralSheet({ tenantId, examId })]);
  await ctx.people.load(got.sittings.map(s => s.learnerId));
  return { got, sheet };
}

type Sheet = AssessGetOralSheetOutput;

export class ExamSheet extends ExamScreen {
  static override properties = { ...ExamScreen.properties, learner: { state: true }, step: { state: true }, seconds: { state: true } };
  declare learner: string;
  declare step: number;
  declare seconds: number;
  #data = new InstLoad(this, load);
  #timer = 0;

  constructor() {
    super();
    this.learner = '';
    this.step = 0;
    this.seconds = 0;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#timer = window.setInterval(() => {
      if (pickView(this.ctx?.query ?? {}, VIEWS.sheet) === 'one') this.seconds++;
    }, 1000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.#timer);
  }

  #start(learnerId: string): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId, learnerId };
    void this.act('start', input, key => c.ops.assessStartOral(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      this.seconds = 0;
      void this.#data.reload();
    });
  }

  #mark(learnerId: string, criterion: string, level: string, then?: () => void): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId, learnerId, marks: [{ criterion, level }] };
    void this.act('mark', { learnerId, criterion, level }, key => c.ops.assessMarkCriterion(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      then?.();
      void this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.sheet);
    return html`<section class="ia-page ia-exam ex-sheet">
      ${this.#data.render(this.i18n, ({ got, sheet }) => {
        const learners = got.sittings.map(s => s.learnerId);
        const who = this.learner || learners[0] || '';
        const mine = sheet.learners.find(l => l.learnerId === who);
        return html`${this.examHead(got.exam, this.x('sheet.title'), pill(this.t('inst.exam.kind.' + got.exam.kind) + ' · ' + this.x('exam.minutes', { n: got.exam.minutes })))}
          ${this.views('exam.sheet', view, VIEWS.sheet)}
          <div class="ex-field">
            <label for="ex-sl">${this.x('variants.learner')}</label>
            <select
              id="ex-sl"
              @change=${(e: Event) => {
                this.learner = (e.target as HTMLSelectElement).value;
                this.step = 0;
              }}
            >
              ${learners.map(l => html`<option value=${l} ?selected=${l === who}>${this.who(l)}</option>`)}
            </select>
          </div>
          ${this.failure()}
          ${
            !sheet.criteria.length
              ? html`<p class="ia-state ia-empty">${this.t('inst.exam.problem.rubric_missing')}</p>`
              : !mine?.started
                ? html`<div class="ia-actions">
                    <button
                      type="button"
                      class="ia-btn ex-main ex-start"
                      ?disabled=${!!this.busy}
                      @click=${() => {
                        this.#start(who);
                      }}
                    >
                      ${icon('play')}<span>${this.x('sheet.start')}</span>
                    </button>
                  </div>`
                : view === 'one'
                  ? this.#one(sheet, who)
                  : this.#table(sheet, who)
          }
          ${mine ? html`<p class="ia-muted ex-total">${this.x('sheet.total', { n: mine.points, of: sheet.maxPoints })}</p>` : nothing}`;
      })}
    </section>`;
  }

  #table(sheet: Sheet, who: string): TemplateResult {
    const marks = sheet.learners.find(l => l.learnerId === who)?.marks ?? [];
    const width = Math.max(...sheet.criteria.map(c => c.levels.length));
    const head = [this.x('sheet.criterion'), ...Array.from({ length: width }, (_, i) => this.x('sheet.level', { n: i + 1 }))];
    return table(
      head,
      sheet.criteria.map(cr => ({
        key: cr.id,
        cells: [
          cr.title,
          ...Array.from({ length: width }, (_, i) => {
            const lv = cr.levels[i];
            if (!lv) return '—';
            const on = marks.some(m => m.criterion === cr.id && m.level === lv.id);
            return html`<button
              type="button"
              class="ia-btn ex-cell"
              data-level=${lv.id}
              aria-pressed=${on ? 'true' : 'false'}
              aria-label=${this.x('sheet.give', { criterion: cr.title, level: lv.label })}
              title=${lv.description ?? ''}
              @click=${() => {
                this.#mark(who, cr.id, lv.id);
              }}
            >
              ${lv.label}
            </button>`;
          }),
        ],
      })),
      'ex-rubric',
    );
  }

  #one(sheet: Sheet, who: string): TemplateResult {
    const n = sheet.criteria.length;
    const i = Math.min(this.step, n - 1);
    const cr = sheet.criteria[i];
    if (!cr) return html``;
    const mm = String(Math.floor(this.seconds / 60)).padStart(2, '0'),
      ss = String(this.seconds % 60).padStart(2, '0');
    const marks = sheet.learners.find(l => l.learnerId === who)?.marks ?? [];
    return html`<div class="ex-clock" role="timer" aria-label=${this.x('sheet.timer')}>${mm}:${ss}</div>
      <ol class="ex-steps">
        ${sheet.criteria.map((x, k) => html`<li class=${marks.some(m => m.criterion === x.id) ? 'ex-done' : ''} aria-current=${k === i ? 'step' : nothing}>${x.title}</li>`)}
      </ol>
      <h2>${cr.title}</h2>
      <div class="ex-big">
        ${cr.levels.map(
          lv =>
            html`<button
              type="button"
              class="ia-btn ex-lv"
              aria-pressed=${marks.some(m => m.criterion === cr.id && m.level === lv.id) ? 'true' : 'false'}
              @click=${() => {
                this.#mark(who, cr.id, lv.id, () => (this.step = Math.min(i + 1, n - 1)));
              }}
            >
              ${lv.label}
            </button>`,
        )}
      </div>
      ${
        cr.levels.some(l => l.description)
          ? html`<ul class="ia-muted">
              ${cr.levels.map(l => html`<li>${l.label}: ${l.description}</li>`)}
            </ul>`
          : nothing
      }
      <div class="ia-actions">
        <button type="button" class="ia-btn" ?disabled=${i === 0} @click=${() => (this.step = i - 1)}>
          ${icon('prev')}<span>${this.x('prev')}</span>
        </button>
        <button type="button" class="ia-btn" ?disabled=${i >= n - 1} @click=${() => (this.step = i + 1)}>
          ${icon('forward')}<span>${this.x('next')}</span>
        </button>
      </div>`;
  }
}
