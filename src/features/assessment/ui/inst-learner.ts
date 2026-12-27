/**
 * The learner's and the family's exam pages (docs/adr/087, 089, 090), in the school learner space (Work, Grades) and Family:
 *   ExamMine     #/inst/exams/mine                       my exams with their day, and "For you in this exam" where an
 *                                                        accommodation applies (assess.list, get_effective_accommodations)
 *   ExamResults  #/inst/exams/results                    released results, mine or a child's (assess.get_results)
 *   ExamResult   #/inst/exams/:examId/result/:learnerId  one result: each question's points, asking for a question to be
 *                                                        marked again (assess.file_appeal — the learner, or a guardian of
 *                                                        a learner under the age of consent) and the appeals' state, and
 *                                                        the diagnosis once a person approved it (report, talk, progress)
 * Nothing here is shown before a person released or approved it: the server sends nothing earlier.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ExamScreen, field, pill } from './inst-common.ts';
import { forYouCard } from './inst-accom.ts';
import { appealTone } from './inst-appeals.ts';
import { diagLocked, diagView } from './inst-diagnosis.ts';
import { pickView, VIEWS } from './inst-view.ts';

async function loadMine(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const [list, eff] = await Promise.all([
    ctx.ops.assessList({ tenantId }),
    ctx.ops.assessGetEffectiveAccommodations({ tenantId, learnerId: ctx.person }).then(
      r => r.sittings,
      () => [],
    ),
  ]);
  return { exams: list.exams.filter(e => e.status !== 'draft'), sittings: eff };
}

export class ExamMine extends ExamScreen {
  #data = new InstLoad(this, loadMine);

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-exam ex-mine">
      <div class="ia-head">
        <h1>${this.x('mine.title')}</h1>
        <a class="ia-btn" href=${c.href('exam.results')}>${icon('report')}<span>${this.x('results.nav')}</span></a>
      </div>
      ${this.#data.render(
        this.i18n,
        d =>
          html`<ul class="ia-list">
              ${d.exams.map(e => {
                const s = d.sittings.find(x => x.examId === e.id && (x.accommodated || x.pending));
                return html`<li class="ia-item" data-exam=${e.id}>
                  <span class="ex-split"
                    ><b>${e.title}</b>${e.status === 'cancelled' ? pill(this.t('inst.exam.status.cancelled'), 'warn') : nothing}</span
                  >
                  <span class="ia-muted">${this.examLine(e)} · ${this.x('exam.minutes', { n: s?.minutes ?? e.minutes })}</span>
                  ${s ? forYouCard(this.i18n, s, e.minutes) : nothing}
                </li>`;
              })}
            </ul>
            <p class="ia-muted">${this.t('inst.exam.no_proctoring')}</p>`,
        { when: d => !d.exams.length, text: this.x('mine.none') },
      )}
    </section>`;
  }
}

/** the learners whose results the person reads: themselves, or a guardian's children */
async function wardsOf(ctx: InstContext): Promise<string[]> {
  if (ctx.can('learner')) return [ctx.person];
  const d = await ctx.ops.reportGetDashboard({ tenantId: ctx.tenant.id });
  return d.wards.map(w => w.learnerId);
}

async function loadResults(ctx: InstContext) {
  const learners = await wardsOf(ctx);
  await ctx.people.load(learners);
  const lists = await Promise.all(
    learners.map(l => ctx.ops.assessGetResults({ tenantId: ctx.tenant.id, learnerId: l }).then(r => r.results)),
  );
  return { learners, results: lists.flat().filter(r => r.released) };
}

export class ExamResults extends ExamScreen {
  #data = new InstLoad(this, loadResults);

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-exam ex-results">
      <h1>${this.x('results.title')}</h1>
      ${this.#data.render(
        this.i18n,
        d =>
          html`<ul class="ia-list">
            ${d.results.map(
              r =>
                html`<li data-exam=${r.examId}>
                  <a class="ia-item" href=${c.href('exam.result', { examId: r.examId, learnerId: r.learnerId ?? '' })}>
                    <span class="ex-split"
                      ><b>${r.examTitle ?? ''}</b>${pill(this.x('of', { n: r.total ?? 0, of: r.max ?? 0 }), 'ok')}</span
                    >
                    ${d.learners.length > 1 || !c.can('learner') ? html`<span class="ia-muted">${this.who(r.learnerId)}</span>` : nothing}
                    ${r.comparable ? nothing : html`<span class="ia-muted">${this.x('accom.notComparable')}</span>`}
                  </a>
                </li>`,
            )}
          </ul>`,
        { when: d => !d.results.length, text: this.t('inst.exam.released_later') },
      )}
    </section>`;
  }
}

async function loadResult(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '',
    learnerId = ctx.params['learnerId'] ?? '';
  const [results, appeals, diag] = await Promise.all([
    ctx.ops.assessGetResults({ tenantId, learnerId }).then(r => r.results),
    ctx.ops.assessListAppeals({ tenantId, learnerId }).then(
      r => r.appeals.filter(a => a.examId === examId),
      () => [],
    ),
    ctx.ops.assessGetDiagnosis({ tenantId, examId, learnerId }).catch(() => null),
  ]);
  await ctx.people.load([learnerId]);
  return { result: results.find(r => r.examId === examId) ?? null, appeals, diag };
}

export class ExamResult extends ExamScreen {
  static override properties = { ...ExamScreen.properties, at: { state: true }, asking: { state: true } };
  declare at: number;
  declare asking: boolean;
  #data = new InstLoad(this, loadResult);

  constructor() {
    super();
    this.at = 0;
    this.asking = false;
  }

  #file(ev: SubmitEvent): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const reason = field(f, 'reason').trim();
    if (!reason) {
      this.fail('file', this.x('result.whyMissing'));
      return;
    }
    const learnerId = c.params['learnerId'] ?? '';
    const input = {
      tenantId: c.tenant.id,
      examId: this.examId,
      position: Number(f.get('position') ?? 1),
      reason,
      ...(learnerId !== c.person ? { learnerId } : {}),
    };
    void this.act('file', input, key => c.ops.assessFileAppeal(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('result.sent'));
      this.asking = false;
      void this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.diagnosis);
    return html`<section class="ia-page ia-exam ex-result">
      ${this.#data.render(this.i18n, d => {
        const r = d.result;
        if (!r)
          return html`${this.failedHead()}
            <p class="ia-state ia-empty">${this.t('inst.exam.released_later')}</p>`;
        const until = (r as { appealUntil?: string }).appealUntil;
        const report = d.diag?.report;
        return html`<div class="ia-head">
            <div class="ex-title">
              <h1>${r.examTitle ?? ''}</h1>
              ${c.can('learner') ? nothing : html`<span class="ia-muted">${this.who(r.learnerId)}</span>`}
            </div>
            ${pill(this.x('of', { n: r.total ?? 0, of: r.max ?? 0 }), 'ok')}
          </div>
          ${r.comparable ? nothing : html`<p class="ex-note">${icon('info')}<span>${this.t('inst.exam.not_comparable')}</span></p>`}
          <ul class="ia-list ex-items">
            ${(r.items ?? []).map(i => html`<li class="ex-split"><span>${this.x('marking.q', { n: i.position })}</span><span>${this.x('of', { n: i.points, of: i.max })}</span></li>`)}
          </ul>
          <h2>${this.x('result.appeals')}</h2>
          ${d.appeals.map(
            a =>
              html`<div class="ia-item ex-mine-appeal" data-appeal=${a.id}>
                <span class="ex-split"
                  ><b>${this.x('marking.q', { n: a.position })}</b>${pill(
                    a.status === 'upheld' && a.after !== undefined
                      ? this.x('appeals.raised', { from: a.before, to: a.after })
                      : this.t('inst.exam.marking.appeal.' + a.status),
                    appealTone(a.status),
                  )}</span
                >
                <span class="ia-muted">${a.reason}</span>
              </div>`,
          )}
          ${
            this.asking
              ? html`<form
                  class="ia-card ex-form ex-ask"
                  novalidate
                  @submit=${(e: SubmitEvent) => {
                    this.#file(e);
                  }}
                  @input=${() => {
                    this.clearFail();
                  }}
                >
                  <div class="ex-field">
                    <label for="ex-pos">${this.x('result.question')}</label>
                    <select id="ex-pos" name="position">
                      ${(r.items ?? []).filter(i => !d.appeals.some(a => a.position === i.position && (a.status === 'submitted' || a.status === 'under_review'))).map(i => html`<option value=${i.position}>${this.x('marking.q', { n: i.position })} · ${this.x('of', { n: i.points, of: i.max })}</option>`)}
                    </select>
                  </div>
                  <div class="ex-field">
                    <label for="ex-why">${this.x('result.why')}</label
                    ><textarea id="ex-why" name="reason" rows="3" required maxlength="2000"></textarea>
                  </div>
                  ${this.failure('file')}
                  <div class="ia-actions">
                    <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy}>
                      ${icon('send')}<span>${this.x('result.send')}</span>
                    </button>
                    <button type="button" class="ia-btn" @click=${() => (this.asking = false)}>${this.x('cancel')}</button>
                  </div>
                </form>`
              : html`<div class="ia-actions">
                  <button type="button" class="ia-btn ex-askbtn" @click=${() => (this.asking = true)}>
                    ${icon('flag')}<span>${this.x('result.ask')}</span>
                  </button>
                  ${until ? html`<span class="ia-muted">${this.x('result.until', { when: this.when(until) })}</span>` : nothing}
                </div>`
          }
          <h2>${this.x('result.diagnosis')}</h2>
          ${
            report
              ? html`${this.views('exam.result', view, VIEWS.diagnosis, 'diagnosis')}${diagView(this.dw, view, report, d.diag?.outcomes ?? [], this.at, n => (this.at = n))}`
              : diagLocked(this.dw, true)
          }`;
      })}
    </section>`;
  }
}
