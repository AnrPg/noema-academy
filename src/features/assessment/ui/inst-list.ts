/**
 * #/inst/exams — the exams of a term (docs/adr/087; the owner's choice A "List with kind and date", plus B "Exam period as
 * days"): one line per exam with its class, day and kind, filtered by kind; New opens a short form (assess.create). The days
 * view shows the exam period of the calendar day by day (assess.get_calendar), with a warning where one class has two.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ExamScreen, field, linkBtn, pill } from './inst-common.ts';
import { examDays, ofKind, pickView, VIEWS, type Exam } from './inst-view.ts';

const KINDS = ['', 'written', 'oral', 'practical'] as const;

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const [cal, classes] = await Promise.all([
    ctx.ops.orgGetCalendar({ tenantId }).catch(() => null),
    ctx.ops.classListSpaces({ tenantId }).then(
      r => r.spaces,
      () => [],
    ),
  ]);
  const terms = (cal?.periods ?? []).filter(p => p.kind === 'term');
  const termId = ctx.query['termId'] || cal?.currentTerm || terms[0]?.id || '';
  const list = await ctx.ops.assessList(termId ? { tenantId, termId } : { tenantId });
  const period =
    (cal?.periods ?? []).find(p => p.kind === 'exam_period' && p.endsOn >= (cal?.today ?? '')) ?? terms.find(t => t.id === termId);
  const days =
    period && cal
      ? await ctx.ops.assessGetCalendar({ tenantId, from: period.startsOn, to: period.endsOn, unitId: cal.unitId }).then(
          r => r.days,
          () => [],
        )
      : [];
  return { terms, termId, exams: list.exams, period, days, classes };
}

export class ExamList extends ExamScreen {
  static override properties = { ...ExamScreen.properties, kind: { state: true }, adding: { state: true } };
  declare kind: string;
  declare adding: boolean;
  // the same read for both views, and once when the area hands a new context with the same address (the school's words
  // arriving: phase-4 review round 2 S3-R2-13, org.get_calendar read twice)
  #data = new InstLoad(this, load, { sameOnView: true });

  constructor() {
    super();
    this.kind = '';
    this.adding = false;
  }

  #create(ev: SubmitEvent, termId: string): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const title = field(f, 'title').trim();
    const classId = field(f, 'classId');
    if (!title || !classId) {
      this.fail('create', this.x('list.missing'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      termId,
      classId,
      title,
      kind: field(f, 'kind', 'written') as Exam['kind'],
      minutes: Math.max(1, Number(f.get('minutes') ?? 60) || 60),
    };
    void this.act('create', input, key => c.ops.assessCreate(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('list.created'));
      c.go(c.href('exam.exam', { examId: r.exam.id }));
    });
  }

  #form(termId: string, classes: readonly { id: string; title: string }[]): TemplateResult {
    return html`<form
      class="ia-card ex-form ex-new"
      novalidate
      @submit=${(e: SubmitEvent) => {
        this.#create(e, termId);
      }}
      @input=${() => {
        this.clearFail();
      }}
    >
      <h2>${this.x('list.new')}</h2>
      <div class="ex-field">
        <label for="ex-title">${this.x('list.name')}</label><input id="ex-title" name="title" required maxlength="200" />
      </div>
      <div class="ex-field">
        <label for="ex-kind">${this.x('list.kind')}</label>
        <select id="ex-kind" name="kind">
          ${KINDS.slice(1).map(k => html`<option value=${k}>${this.t('inst.exam.kind.' + k)}</option>`)}
        </select>
      </div>
      <div class="ex-field">
        <label for="ex-class">${this.x('list.class')}</label>
        <select id="ex-class" name="classId" required>
          ${classes.map(k => html`<option value=${k.id}>${k.title}</option>`)}
        </select>
      </div>
      <div class="ex-field">
        <label for="ex-min">${this.x('list.minutes')}</label><input id="ex-min" name="minutes" type="number" min="1" max="600" value="60" />
      </div>
      ${this.failure('create')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy}>${icon('check')}<span>${this.x('list.create')}</span></button>
        <button type="button" class="ia-btn" @click=${() => (this.adding = false)}>${this.x('cancel')}</button>
      </div>
    </form>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.list);
    return html`<section class="ia-page ia-exam ex-list">
      ${this.#data.render(this.i18n, d => {
        const title = (id?: string) => d.classes.find(k => k.id === id)?.title ?? this.x('aClass');
        return html`<div class="ia-head">
            <h1>${this.x('list.title')}</h1>
            <div class="ia-actions">
              ${
                d.termId && d.classes.length
                  ? html`<button
                      type="button"
                      class="ia-btn ex-main ex-add"
                      aria-expanded=${this.adding ? 'true' : 'false'}
                      @click=${() => (this.adding = !this.adding)}
                    >
                      ${icon('plus')}<span>${this.x('list.new')}</span>
                    </button>`
                  : nothing
              }
              ${linkBtn(c.href('exam.appeals'), 'flag', this.x('appeals.title'))}
            </div>
          </div>
          ${this.adding ? this.#form(d.termId, d.classes) : nothing}
          ${
            d.terms.length > 1
              ? html`<div class="ex-field">
                  <label for="ex-term">${this.x('list.term')}</label>
                  <select
                    id="ex-term"
                    @change=${(e: Event) => {
                      c.go(c.href('exam.list', {}, { ...c.query, termId: (e.target as HTMLSelectElement).value }));
                    }}
                  >
                    ${d.terms.map(t => html`<option value=${t.id} ?selected=${t.id === d.termId}>${t.name}</option>`)}
                  </select>
                </div>`
              : nothing
          }
          ${this.views('exam.list', view, VIEWS.list)} ${view === 'days' ? this.#days(d.period, d.days, title) : this.#list(d.exams, title)}`;
      })}
    </section>`;
  }

  #list(exams: readonly Exam[], title: (id?: string) => string): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const shown = ofKind(exams, this.kind);
    return html`<div class="ex-chips" role="group" aria-label=${this.x('list.filter')}>
        ${KINDS.map(
          k =>
            html`<button
              type="button"
              class="ia-btn"
              data-kind=${k || 'all'}
              aria-pressed=${this.kind === k ? 'true' : 'false'}
              @click=${() => (this.kind = k)}
            >
              ${k ? this.t('inst.exam.kind.' + k) : this.x('list.all')}
            </button>`,
        )}
      </div>
      ${
        shown.length
          ? html`<ul class="ia-list">
              ${shown.map(
                e =>
                  html`<li data-exam=${e.id}>
                    <a class="ia-item" href=${c.href('exam.exam', { examId: e.id })}>
                      <span class="ex-split"
                        ><b>${e.title}</b
                        >${pill(this.t('inst.exam.status.' + e.status), e.status === 'draft' ? 'mute' : e.status === 'cancelled' ? 'warn' : '')}</span
                      >
                      <span class="ia-muted">${title(e.classId)} · ${this.examLine(e)}</span>
                    </a>
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-state ia-empty">${this.x('list.none')}</p>`
      }`;
  }

  #days(
    period: { name: string; startsOn: string; endsOn: string } | undefined,
    days: Parameters<typeof examDays>[0],
    title: (id?: string) => string,
  ): TemplateResult {
    const rows = examDays(days);
    return html`<h2>
        ${period ? this.x('list.period', { name: period.name, from: this.day(period.startsOn), to: this.day(period.endsOn) }) : this.x('list.noPeriod')}
      </h2>
      ${
        rows.length
          ? html`<ul class="ia-list ex-days">
              ${rows.map(
                r =>
                  html`<li class="ia-item" data-day=${r.day}>
                    <span class="ex-split"><b>${this.day(r.day)}</b>${pill(this.x('list.nExams', { n: r.exams.length }))}</span>
                    ${r.exams.map(e => html`<span class="ia-muted">${e.starts ?? ''} ${e.title} · ${title(e.classId)}${e.rooms.length ? ' · ' + this.x('list.rooms', { n: e.rooms.length }) : ''}</span>`)}
                    ${r.clashes.map(k => html`<span class="ex-warnt">${icon('alert')}${this.x('list.clash', { name: title(k) })}</span>`)}
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-state ia-empty">${this.x('list.noDays')}</p>`
      }`;
  }
}
