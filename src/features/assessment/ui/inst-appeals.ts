/**
 * Appeals and regrades (docs/adr/089; the owner's choice B "Appeals as a status list", with A and C built):
 *   #/inst/exams/appeals            the staff's list of appeals with their state (submitted, under review, decided), of
 *                                   one exam (?examId=) or every exam, filtered by state; each opens its page
 *   #/inst/exams/appeals/:appealId  one appeal: decide — the learner's reason and the mark, take it under review, then raise
 *                                   the mark or keep it with a reason (assess.review_appeal, decide_appeal); history — from
 *                                   filing to decision, each step with who and when (get_appeal_history)
 * The learner's and the guardian's form to file one is on their result's page (inst-learner.ts).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { AssessListAppealsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { ExamScreen, field, pill, type Tone } from './inst-common.ts';
import { appealSteps, pickView, VIEWS } from './inst-view.ts';

type Appeal = AssessListAppealsOutput['appeals'][number];
const STATUSES = ['', 'submitted', 'under_review', 'upheld', 'rejected'] as const;
export const appealTone = (s: Appeal['status']): Tone =>
  s === 'submitted' ? '' : s === 'under_review' ? 'warn' : s === 'upheld' ? 'ok' : 'mute';

async function loadList(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.query['examId'];
  const [list, exams] = await Promise.all([
    ctx.ops.assessListAppeals(examId ? { tenantId, examId } : { tenantId }),
    ctx.ops.assessList({ tenantId }),
  ]);
  await ctx.people.load(list.appeals.map(a => a.learnerId));
  return { ...list, titles: new Map(exams.exams.map(e => [e.id, e.title])) };
}

export class ExamAppeals extends ExamScreen {
  static override properties = { ...ExamScreen.properties, status: { state: true } };
  declare status: string;
  #data = new InstLoad(this, loadList);

  constructor() {
    super();
    this.status = '';
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-exam ex-appeals">
      ${this.#data.render(this.i18n, d => {
        const shown = d.appeals.filter(a => !this.status || a.status === this.status);
        const examId = c.query['examId'];
        return html`<div class="ia-head">
            <div class="ex-title">
              <h1>${this.x('appeals.title')}</h1>
              ${examId && d.titles.get(examId) ? html`<a class="ex-back" href=${c.href('exam.exam', { examId })}>${d.titles.get(examId)}</a>` : nothing}
            </div>
          </div>
          <div class="ex-chips" role="group" aria-label=${this.x('appeals.filter')}>
            ${STATUSES.map(
              s =>
                html`<button
                  type="button"
                  class="ia-btn"
                  data-status=${s || 'all'}
                  aria-pressed=${this.status === s ? 'true' : 'false'}
                  @click=${() => (this.status = s)}
                >
                  ${s ? this.t('inst.exam.marking.appeal.' + s) : this.x('list.all')}${s ? html` · ${d.counts[s]}` : nothing}
                </button>`,
            )}
          </div>
          ${
            shown.length
              ? html`<ul class="ia-list">
                  ${shown.map(
                    a =>
                      html`<li data-appeal=${a.id}>
                        <a class="ia-item" href=${c.href('exam.appeal', { appealId: a.id })}>
                          <span class="ex-split"
                            ><b>${this.who(a.learnerId)} · ${this.x('marking.q', { n: a.position })}</b>${pill(
                              a.status === 'upheld' && a.after !== undefined
                                ? this.x('appeals.raised', { from: a.before, to: a.after })
                                : this.t('inst.exam.marking.appeal.' + a.status),
                              appealTone(a.status),
                            )}</span
                          >
                          <span class="ia-muted">${d.titles.get(a.examId) ?? ''} · ${this.when(a.filedAt)}</span>
                        </a>
                      </li>`,
                  )}
                </ul>`
              : html`<p class="ia-state ia-empty">${this.x('appeals.none')}</p>`
          }
          <p class="ia-muted">${this.x('appeals.window')} ${this.tip(this.x('appeals.windowAbout'))}</p>`;
      })}
    </section>`;
  }
}

async function loadOne(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const h = await ctx.ops.assessGetAppealHistory({ tenantId, appealId: ctx.params['appealId'] ?? '' });
  const exam = await ctx.ops.assessGet({ tenantId, examId: h.appeal.examId }).then(
    r => r.exam,
    () => null,
  );
  await ctx.people.load([h.appeal.learnerId, h.appeal.reviewerId, h.appeal.decidedBy, h.appeal.filedBy, ...h.marks.map(m => m.markedBy)]);
  return { h, exam };
}

export class ExamAppeal extends ExamScreen {
  #data = new InstLoad(this, loadOne);

  #review(a: Appeal): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, appealId: a.id, revision: a.revision };
    void this.act('review', input, key => c.ops.assessReviewAppeal(input, { idempotencyKey: key })).then(r => {
      if (r) void this.#data.reload();
    });
  }

  #decide(ev: SubmitEvent, a: Appeal, decision: 'uphold' | 'reject'): void {
    ev.preventDefault();
    const c = this.ctx;
    const form = (ev.currentTarget as HTMLElement).closest('form');
    if (!c || !form) return;
    const f = new FormData(form);
    const reason = field(f, 'reason').trim();
    const points = Number(f.get('points'));
    if (!reason) {
      this.fail('decide', this.t('inst.exam.marking.problem.reason_required'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      appealId: a.id,
      revision: a.revision,
      decision,
      reason,
      ...(decision === 'uphold' ? { points } : {}),
    };
    void this.act('decide', input, key => c.ops.assessDecideAppeal(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x(decision === 'uphold' ? 'appeal.upheld' : 'appeal.kept'));
      void this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.appeal);
    return html`<section class="ia-page ia-exam ex-appeal">
      ${this.#data.render(this.i18n, ({ h, exam }) => {
        const a = h.appeal;
        return html`${this.examHead(exam ?? undefined, this.x('appeal.head', { q: a.position, name: this.who(a.learnerId) }), pill(this.t('inst.exam.marking.appeal.' + a.status), appealTone(a.status)))}
        ${this.views('exam.appeal', view, VIEWS.appeal)} ${view === 'history' ? this.#history(h) : this.#decideView(a)}`;
      })}
    </section>`;
  }

  #decideView(a: Appeal): TemplateResult {
    return html`<p class="ex-quote">${a.reason}</p>
      <p class="ia-muted">${this.x('appeal.mark', { n: a.before })}${a.sameMarker ? ' · ' + this.x('appeal.sameMarker') : ''}</p>
      ${this.failure()}
      ${
        a.status === 'submitted'
          ? html`<div class="ia-actions">
              <button
                type="button"
                class="ia-btn ex-main ex-review"
                ?disabled=${!!this.busy}
                @click=${() => {
                  this.#review(a);
                }}
              >
                ${icon('people')}<span>${this.x('appeal.review')}</span>
              </button>
            </div>`
          : a.status === 'under_review'
            ? html`<form
                class="ex-form ex-decide"
                novalidate
                @input=${() => {
                  this.clearFail();
                }}
                @submit=${(e: SubmitEvent) => {
                  this.#decide(e, a, 'uphold');
                }}
              >
                <p class="ia-muted">${this.x('appeal.reviewer', { name: this.who(a.reviewerId) })}</p>
                <div class="ex-field">
                  <label for="ex-pts">${this.x('appeal.newMark')}</label
                  ><input id="ex-pts" name="points" type="number" min="0" step="0.5" value=${a.before + 1} />
                </div>
                <div class="ex-field">
                  <label for="ex-reason">${this.x('appeal.reason')}</label
                  ><textarea id="ex-reason" name="reason" rows="2" required></textarea>
                </div>
                <div class="ia-actions">
                  <button type="submit" class="ia-btn ex-main ex-uphold" ?disabled=${!!this.busy}>
                    ${icon('check')}<span>${this.x('appeal.raise')}</span>
                  </button>
                  <button
                    type="button"
                    class="ia-btn ex-reject"
                    ?disabled=${!!this.busy}
                    @click=${(e: Event) => {
                      this.#decide(e as SubmitEvent, a, 'reject');
                    }}
                  >
                    ${icon('close')}<span>${this.x('appeal.keep', { n: a.before })}</span>
                  </button>
                </div>
              </form>`
            : html`<p class="ex-note">${icon('info')}<span>${a.decision ?? ''}</span></p>`
      }`;
  }

  #history(h: Parameters<typeof appealSteps>[0]): TemplateResult {
    return html`<ol class="ex-timeline">
      ${appealSteps(h).map(s => {
        const text =
          s.key === 'filed'
            ? this.x('appeal.step.filed', { name: this.who(s.by) })
            : s.key === 'mark'
              ? this.x('appeal.step.mark', { round: this.t('inst.exam.marking.round.' + s.round), n: s.points, name: this.who(s.by) })
              : s.key === 'review'
                ? this.x('appeal.step.review', { name: this.who(s.by) })
                : s.upheld
                  ? this.x('appeal.step.upheld', { from: s.before, to: s.after ?? s.before, name: this.who(s.by) })
                  : this.x('appeal.step.rejected', { name: this.who(s.by) });
        return html`<li data-step=${s.key}>
          ${'when' in s ? html`<span class="ia-muted">${this.when(s.when)}</span>` : nothing}<b>${text}</b>
        </li>`;
      })}
    </ol>`;
  }
}
