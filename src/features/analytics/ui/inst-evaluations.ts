/**
 * The anonymous course evaluation (docs/adr/095, UI-4 "Anonymous course evaluation": A, the learner's form then the
 * results, is the default; B, the results with the minimum, and C, the comments grouped, are built too):
 *
 *   #/inst/reports/evaluations                 the staff's list (B): each evaluation with its answers, a lock under 5 or
 *                                              while it is open; open one for a class; questionnaires; comments to review
 *   #/inst/reports/evaluations/:evaluationId   one evaluation: Results (A's results), Comments (C), As the learner sees it
 *   #/inst/reports/evaluations/review          the free texts waiting for a person who does not teach the course
 *   #/inst/reports/evaluate/:evaluationId?     the learner's form (A), in their school space's Classes: sent anonymously
 *
 * Results show only once the evaluation is closed with at least 5 answers; only approved texts reach the teachers.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { field, hiddenCell, shareBar, viewOf, viewSwitch } from './inst-p4.ts';
import { ReportsScreen } from './inst-base.ts';

const DAY = 86_400_000;
type Q = {
  readonly id: string;
  readonly kind: 'likert' | 'choice' | 'text';
  readonly prompt: string;
  readonly options: readonly string[];
  readonly multiple: boolean;
  readonly required: boolean;
};

/** the questions a new questionnaire starts with (the school changes them) */
export const starterQuestions = (t: (k: string) => string): Q[] => [
  { id: 'q1', kind: 'likert', prompt: t('inst.reports.eval.starter.clear'), options: [], multiple: false, required: true },
  { id: 'q2', kind: 'likert', prompt: t('inst.reports.eval.starter.homework'), options: [], multiple: false, required: true },
  { id: 'q3', kind: 'likert', prompt: t('inst.reports.eval.starter.pace'), options: [], multiple: false, required: true },
  { id: 'q4', kind: 'text', prompt: t('inst.reports.eval.starter.comment'), options: [], multiple: false, required: false },
];

/** the answers of a learner's form as the server takes them (Likert 1–5, a choice's index or indices, text) */
export function answersOf(
  qs: readonly Q[],
  form: { get(name: string): unknown; getAll(name: string): unknown[] },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const q of qs) {
    if (q.kind === 'text') {
      const v = typeof form.get(q.id) === 'string' ? String(form.get(q.id)).trim() : '';
      if (v) out[q.id] = v;
    } else if (q.kind === 'likert') {
      const v = form.get(q.id);
      if (typeof v === 'string' && v) out[q.id] = Number(v);
    } else {
      const picks = form.getAll(q.id).map(Number);
      if (picks.length) out[q.id] = q.multiple ? picks : picks[0];
    }
  }
  return out;
}

async function titles(ctx: InstContext): Promise<Map<string, string>> {
  const r = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).catch(() => ({ spaces: [] as { id: string; title: string }[] }));
  return new Map(r.spaces.map(s => [s.id, s.title]));
}

/* ── the staff's list (B) ─────────────────────────────────────────────────────────────────────────────────────────── */

export class ReportsEvaluations extends ReportsScreen {
  #mode: '' | 'open' | 'form' = '';
  #qs: Q[] = [];
  #data = new InstLoad(this, async ctx => {
    const t = ctx.tenant.id;
    const [list, forms, names, comments] = await Promise.all([
      ctx.ops.reportListEvaluations({ tenantId: t }),
      ctx.ops.reportListEvaluationForms({ tenantId: t }).then(
        r => r.forms.filter(f => f.status === 'active'),
        () => [],
      ),
      titles(ctx),
      ctx.ops.reportListEvaluationComments({ tenantId: t }).then(
        r => r.comments.length,
        () => 0,
      ),
    ]);
    return { list: list.staff, forms, names, comments };
  });

  async #open(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(e.target as HTMLFormElement);
    const closes = Date.parse(field(f, 'closes') + 'T23:00:00Z');
    const ok = await this.run('open', async () => {
      await c.ops.reportOpenEvaluation({
        tenantId: c.tenant.id,
        formId: field(f, 'form'),
        classId: field(f, 'class'),
        closesAt: new Date(closes).toISOString(),
      });
    });
    if (ok) {
      c.toast(this.r('eval.opened'));
      this.#mode = '';
      await this.#data.reload();
    }
  }

  async #saveForm(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(e.target as HTMLFormElement);
    const questions = this.#qs.map(q => ({
      ...q,
      prompt: field(f, 'p-' + q.id).trim(),
      options:
        q.kind === 'choice'
          ? field(f, 'o-' + q.id)
              .split('\n')
              .map(x => x.trim())
              .filter(Boolean)
          : [],
    }));
    const ok = await this.run('form', async () => {
      await c.ops.reportSaveEvaluationForm({ tenantId: c.tenant.id, title: field(f, 'title').trim(), questions, revision: 0 });
    });
    if (ok) {
      c.toast(this.r('eval.formSaved'));
      this.#mode = 'open';
      await this.#data.reload();
    }
  }

  async #close(id: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    if (
      await this.run('close', async () => {
        await c.ops.reportCloseEvaluation({ tenantId: c.tenant.id, evaluationId: id });
      })
    ) {
      c.toast(this.r('eval.closed'));
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p4 ia-reports rp-evals">
      ${this.#data.render(this.i18n, d => {
        const manage = c.can('owner', 'admin');
        return html`<div class="ia-head">
            <h1>${this.r('eval.title')}</h1>
            <span class="ia-actions">
              ${
                manage
                  ? html`<button
                      type="button"
                      class="ia-btn rp-primary"
                      data-act="new"
                      @click=${() => {
                        this.#mode = d.forms.length ? 'open' : 'form';
                        this.#qs = starterQuestions(k => this.t(k));
                        this.changed();
                        this.requestUpdate();
                      }}
                    >
                      ${icon('plus')}<span>${this.r('eval.new')}</span>
                    </button>`
                  : nothing
              }
              ${d.comments ? html`<a class="ia-btn" href=${c.href('reports.moderation')} data-act="review">${icon('chat')}<span>${this.r('eval.toReview', { n: d.comments })}</span></a>` : nothing}
            </span>
          </div>
          <p class="p4-note">${icon('lock')}<span>${this.r('eval.minNote')}</span></p>
          ${this.#mode === 'open' ? this.#openForm(d.forms, d.names) : this.#mode === 'form' ? this.#formEditor() : nothing}
          ${this.failure('close')}
          ${
            d.list.length
              ? html`<ul class="ia-list">
                  ${d.list.map(ev => {
                    const shown = ev.state === 'closed' && (ev.answered ?? 0) >= 5;
                    return html`<li class="ia-item" data-evaluation=${ev.id} data-state=${ev.state}>
                      <span class="ia-row">
                        ${shown ? html`<a href=${c.href('reports.evaluation', { evaluationId: ev.id })}><b>${d.names.get(ev.classId) ?? this.word('class')}</b></a>` : html`<b>${d.names.get(ev.classId) ?? this.word('class')}</b>`}
                        <span class="ia-pill ${ev.state === 'open' ? 'p4-ok' : 'p4-plain'}"
                          >${this.t('inst.reports.evaluation.state.' + ev.state)}</span
                        >
                        ${shown ? nothing : hiddenCell((k, p) => this.t(k, p), ev.state === 'closed' ? this.t('inst.reports.problem.too_few_answers', { min: 5 }) : this.t('inst.reports.problem.not_closed'))}
                        ${ev.state !== 'closed' && manage ? instMenu(this.r('more'), [{ label: this.r('eval.closeNow'), icon: 'stop', cls: 'rp-close', run: () => void this.#close(ev.id) }]) : nothing}
                      </span>
                      <span class="ia-muted"
                        >${ev.title} · ${this.r('eval.answers', { n: ev.answered ?? 0 })} ·
                        ${this.r('eval.window', { from: this.date(ev.opensAt), to: this.date(ev.closesAt) })}</span
                      >
                    </li>`;
                  })}
                </ul>`
              : html`<p class="ia-muted">${this.r('eval.none')}</p>`
          }`;
      })}
    </section>`;
  }

  #openForm(forms: readonly { id: string; title: string }[], names: ReadonlyMap<string, string>): TemplateResult {
    const day = new Date(Date.now() + 14 * DAY).toISOString().slice(0, 10);
    return html`<form
      class="ia-card p4-form rp-openform"
      @submit=${(e: Event) => void this.#open(e)}
      @input=${() => {
        this.changed();
      }}
    >
      <h2>${this.r('eval.new')}</h2>
      <div class="p4-grid2">
        <div class="p4-field">
          <label for="rp-ef">${this.r('eval.form')}</label
          ><select id="rp-ef" name="form" required>
            ${forms.map(f => html`<option value=${f.id}>${f.title}</option>`)}
          </select>
        </div>
        <div class="p4-field">
          <label for="rp-ec">${this.word('class')}</label
          ><select id="rp-ec" name="class" required>
            ${[...names].map(([id, t]) => html`<option value=${id}>${t}</option>`)}
          </select>
        </div>
        <div class="p4-field">
          <label for="rp-ed">${this.r('eval.closes')}</label><input id="rp-ed" name="closes" type="date" required .value=${day} />
        </div>
      </div>
      ${this.failure('open')}
      <div class="ia-actions">
        <button class="ia-btn rp-primary" type="submit" ?disabled=${!!this.cmd.busy}>
          ${icon('send')}<span>${this.r('eval.openIt')}</span>
        </button>
        <button
          class="ia-btn"
          type="button"
          @click=${() => {
            this.#mode = 'form';
            this.#qs = starterQuestions(k => this.t(k));
            this.requestUpdate();
          }}
        >
          ${icon('edit')}<span>${this.r('eval.newForm')}</span>
        </button>
        <button
          class="ia-btn"
          type="button"
          @click=${() => {
            this.#mode = '';
            this.requestUpdate();
          }}
        >
          ${this.r('cancel')}
        </button>
      </div>
    </form>`;
  }

  #formEditor(): TemplateResult {
    const set = (i: number, q: Partial<Q>): void => {
      this.#qs = this.#qs.map((x, j) => (j === i ? { ...x, ...q } : x));
      this.requestUpdate();
    };
    return html`<form
      class="ia-card p4-form rp-formedit"
      @submit=${(e: Event) => void this.#saveForm(e)}
      @input=${() => {
        this.changed();
      }}
    >
      <h2>${this.r('eval.newForm')}</h2>
      <div class="p4-field">
        <label for="rp-ft">${this.r('eval.formTitle')}</label
        ><input id="rp-ft" name="title" required maxlength="120" .value=${this.r('eval.starter.title')} />
      </div>
      ${this.#qs.map(
        (q, i) =>
          html`<fieldset class="p4-fs" data-q=${q.id}>
            <legend>${this.r('eval.question', { n: i + 1 })}</legend>
            <div class="p4-field">
              <label for=${'rp-k-' + q.id}>${this.r('eval.kind')}</label>
              <select
                id=${'rp-k-' + q.id}
                @change=${(e: Event) => {
                  set(i, { kind: (e.target as HTMLSelectElement).value as Q['kind'] });
                }}
              >
                ${(['likert', 'choice', 'text'] as const).map(k => html`<option value=${k} ?selected=${q.kind === k}>${this.t('inst.reports.question.kind.' + k)}</option>`)}
              </select>
            </div>
            <div class="p4-field">
              <label for=${'rp-p-' + q.id}>${this.r('eval.prompt')}</label
              ><input id=${'rp-p-' + q.id} name=${'p-' + q.id} required maxlength="300" .value=${q.prompt} />
            </div>
            ${q.kind === 'choice' ? html`<div class="p4-field"><label for=${'rp-o-' + q.id}>${this.r('eval.options')}</label><textarea id=${'rp-o-' + q.id} name=${'o-' + q.id} required></textarea></div>` : nothing}
            <div class="ia-actions">
              <label class="p4-check"
                ><input
                  type="checkbox"
                  .checked=${q.required}
                  @change=${(e: Event) => {
                    set(i, { required: (e.target as HTMLInputElement).checked });
                  }}
                /><span>${this.r('eval.required')}</span></label
              >
              ${
                this.#qs.length > 1
                  ? html`<button
                      type="button"
                      class="ia-btn"
                      @click=${() => {
                        this.#qs = this.#qs.filter((_, j) => j !== i);
                        this.requestUpdate();
                      }}
                    >
                      ${icon('trash')}<span>${this.r('eval.remove')}</span>
                    </button>`
                  : nothing
              }
            </div>
          </fieldset>`,
      )}
      <div class="ia-actions">
        ${
          this.#qs.length < 30
            ? html`<button
                type="button"
                class="ia-btn"
                @click=${() => {
                  const n = Math.max(0, ...this.#qs.map(q => Number(q.id.slice(1)))) + 1;
                  this.#qs = [
                    ...this.#qs,
                    { id: `q${String(n)}`, kind: 'likert', prompt: '', options: [], multiple: false, required: true },
                  ];
                  this.requestUpdate();
                }}
              >
                ${icon('plus')}<span>${this.r('eval.addQuestion')}</span>
              </button>`
            : nothing
        }
      </div>
      ${this.failure('form')}
      <div class="ia-actions">
        <button class="ia-btn rp-primary" type="submit" ?disabled=${!!this.cmd.busy}>
          ${icon('check')}<span>${this.r('eval.saveForm')}</span>
        </button>
        <button
          class="ia-btn"
          type="button"
          @click=${() => {
            this.#mode = '';
            this.requestUpdate();
          }}
        >
          ${this.r('cancel')}
        </button>
      </div>
    </form>`;
  }
}

/* ── one evaluation: results (A), comments grouped (C), the learner's form as a preview ───────────────────────────── */

export const EVAL_VIEWS = ['results', 'comments', 'learner'] as const;

export class ReportsEvaluation extends ReportsScreen {
  #data = new InstLoad(this, async ctx => {
    const t = ctx.tenant.id,
      id = ctx.params['evaluationId'] ?? '';
    const [ev, res, names] = await Promise.all([
      ctx.ops.reportGetEvaluation({ tenantId: t, evaluationId: id }),
      ctx.ops.reportGetEvaluationResults({ tenantId: t, evaluationId: id }),
      titles(ctx),
    ]);
    return { ev, res, names };
  });

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = viewOf(c.query, EVAL_VIEWS);
    return html`<section class="ia-page ia-p4 ia-reports rp-eval">
      ${this.#data.state.kind === 'error' ? this.failedHead() : nothing}
      ${this.#data.render(this.i18n, ({ ev, res, names }) => {
        const qs = (res.questions ?? ev.questions ?? []) as readonly Q[];
        const results = res.results ?? [];
        return html`<div class="ia-head"><h1>${this.r('eval.oneTitle', { class: names.get(ev.classId) ?? this.word('class') })}</h1></div>
          <dl class="rp-facts">
            <div>
              <dt>${this.r('eval.answersShort')}</dt>
              <dd>${this.i18n.format.number(res.answered)}</dd>
            </div>
            <div>
              <dt>${this.r('eval.stateShort')}</dt>
              <dd>${this.t('inst.reports.evaluation.state.' + ev.state)}</dd>
            </div>
          </dl>
          ${viewSwitch(
            this.r('eval.views'),
            EVAL_VIEWS.map(v => ({ key: v, label: this.r('eval.view.' + v) })),
            view,
            v => {
              c.go(c.href('reports.evaluation', { evaluationId: ev.id }, v === 'results' ? {} : { view: v }));
            },
          )}
          ${
            view === 'learner'
              ? html`<div class="ia-card p4-soft">${evaluationForm({ t: (k, p) => this.t(k, p) }, qs, true)}</div>`
              : !res.shown
                ? html`<p class="ia-muted" data-state="hidden">
                    ${icon('lock')} ${this.t('inst.reports.problem.' + (res.reason ?? 'too_few_answers'), { min: 5 })}
                  </p>`
                : view === 'comments'
                  ? this.#comments(qs, results, !!res.textsWithheld)
                  : html`<div class="p4-sec rp-results">
                      ${qs
                        .filter(q => q.kind !== 'text')
                        .map(q => {
                          const r = results.find(x => x.questionId === q.id);
                          if (!r || r.suppressed)
                            return html`<div>
                              <b>${q.prompt}</b> ${hiddenCell((k, p) => this.t(k, p), this.t('inst.reports.suppressed', { min: 5 }))}
                            </div>`;
                          if (q.kind === 'likert')
                            return shareBar(
                              q.prompt,
                              (r.mean ?? 0) / 500,
                              this.r('eval.mean', { mean: this.i18n.format.number((r.mean ?? 0) / 100, { maximumFractionDigits: 1 }) }),
                            );
                          const all = (r.counts ?? []).reduce((a, b) => a + b, 0) || 1;
                          return html`<fieldset class="p4-fs">
                            <legend>${q.prompt}</legend>
                            ${q.options.map((o, i) => shareBar(o, (r.counts?.[i] ?? 0) / all, this.i18n.format.number(r.counts?.[i] ?? 0)))}
                          </fieldset>`;
                        })}
                    </div>`
          }`;
      })}
    </section>`;
  }

  #comments(qs: readonly Q[], results: readonly { questionId: string; texts?: readonly string[] }[], withheld: boolean): TemplateResult {
    const groups = qs.filter(q => q.kind === 'text').map(q => ({ q, texts: results.find(r => r.questionId === q.id)?.texts ?? [] }));
    if (withheld) return html`<p class="ia-muted">${this.r('eval.withheld')}</p>`;
    return html`${groups.map(
        (g, i) =>
          html`<details class="p4-fold" ?open=${i === 0}>
            <summary>${this.r('eval.commentsOn', { q: g.q.prompt, n: g.texts.length })}</summary>
            ${g.texts.length ? g.texts.map(x => html`<p class="p4-quote">${x}</p>`) : html`<p class="ia-muted">${this.r('eval.noComments')}</p>`}
          </details>`,
      )}
      <p class="p4-note">${this.r('eval.approvedOnly')}</p>`;
  }
}

/** the questions as the learner answers them (disabled: the staff's preview) */
export function evaluationForm(
  s: { t(k: string, p?: Record<string, string | number>): string },
  qs: readonly Q[],
  preview: boolean,
): TemplateResult {
  return html`${qs.map(q =>
    q.kind === 'text'
      ? html`<div class="p4-field">
          <label for=${'ev-' + q.id}>${q.prompt}</label
          ><textarea id=${'ev-' + q.id} name=${q.id} maxlength="2000" ?disabled=${preview} ?required=${q.required}></textarea>
        </div>`
      : html`<fieldset class="p4-fs" data-q=${q.id}>
          <legend>${q.prompt}${q.required ? '' : html` <span class="ia-muted">(${s.t('inst.reports.eval.optional')})</span>`}</legend>
          <div class="p4-rate">
            ${
              q.kind === 'likert'
                ? [1, 2, 3, 4, 5].map(
                    n =>
                      html`<label title=${s.t(`inst.reports.likert.${String(n)}`)}
                        ><input
                          type="radio"
                          name=${q.id}
                          value=${n}
                          ?disabled=${preview}
                          ?required=${q.required}
                          aria-label=${`${String(n)} · ${s.t(`inst.reports.likert.${String(n)}`)}`}
                        /><span>${n}</span></label
                      >`,
                  )
                : q.options.map(
                    (o, i) =>
                      html`<label class="p4-check"
                        ><input type=${q.multiple ? 'checkbox' : 'radio'} name=${q.id} value=${i} ?disabled=${preview} /><span
                          >${o}</span
                        ></label
                      >`,
                  )
            }
          </div>
          ${q.kind === 'likert' ? html`<span class="ia-muted">${s.t('inst.reports.eval.scale')}</span>` : nothing}
        </fieldset>`,
  )}`;
}

/* ── the comments waiting for review ──────────────────────────────────────────────────────────────────────────────── */

export class ReportsModeration extends ReportsScreen {
  #data = new InstLoad(this, async ctx => {
    const [r, names] = await Promise.all([ctx.ops.reportListEvaluationComments({ tenantId: ctx.tenant.id }), titles(ctx)]);
    return { comments: r.comments, names };
  });

  async #decide(id: string, decision: 'approve' | 'reject'): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    if (
      await this.run('mod', async () => {
        await c.ops.reportModerateEvaluationComment({ tenantId: c.tenant.id, commentId: id, decision });
      })
    ) {
      c.toast(this.r('eval.moderated.' + decision));
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-p4 ia-reports rp-mod">
      <div class="ia-head">
        <h1>${this.r('eval.reviewTitle')}</h1>
        ${instTip(k => this.t(k), this.r('eval.reviewTip'))}
      </div>
      ${this.failure('mod')}
      ${this.#data.render(
        this.i18n,
        d =>
          html`<ul class="ia-list">
            ${d.comments.map(
              x =>
                html`<li class="ia-item" data-comment=${x.id}>
                  <span class="ia-muted">${d.names.get(x.classId) ?? this.word('class')}</span>
                  <p class="p4-quote">${x.body}</p>
                  <span class="ia-actions">
                    <button type="button" class="ia-btn rp-primary" data-act="approve" @click=${() => void this.#decide(x.id, 'approve')}>
                      ${icon('check')}<span>${this.r('eval.approve')}</span>
                    </button>
                    <button type="button" class="ia-btn" data-act="reject" @click=${() => void this.#decide(x.id, 'reject')}>
                      ${icon('close')}<span>${this.r('eval.reject')}</span>
                    </button>
                  </span>
                </li>`,
            )}
          </ul>`,
        { when: d => !d.comments.length, text: this.r('eval.nothingToReview') },
      )}
    </section>`;
  }
}

/* ── the learner's form ───────────────────────────────────────────────────────────────────────────────────────────── */

export class ReportsAnswer extends ReportsScreen {
  #data = new InstLoad(this, async ctx => {
    const [r, names] = await Promise.all([ctx.ops.reportListEvaluations({ tenantId: ctx.tenant.id }), titles(ctx)]);
    // the questions of each one still to answer (the list names the evaluations; its form is read by its id)
    const list = await Promise.all(
      r.toAnswer.map(async x =>
        x.done || x.questions
          ? x
          : { ...x, questions: (await ctx.ops.reportGetEvaluation({ tenantId: ctx.tenant.id, evaluationId: x.id })).questions },
      ),
    );
    return { list, names };
  });

  async #send(e: Event, id: string, qs: readonly Q[]): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const answers = answersOf(qs, new FormData(e.target as HTMLFormElement));
    if (
      await this.run('send', async () => {
        await c.ops.reportSubmitEvaluation({ tenantId: c.tenant.id, evaluationId: id, answers });
      })
    ) {
      c.toast(this.r('eval.sent'));
      c.go(c.href('reports.answer'));
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const id = c.params['evaluationId'] ?? '';
    return html`<section class="ia-page ia-p4 ia-reports rp-answer">
      ${this.#data.render(this.i18n, d => {
        const ev = d.list.find(x => x.id === id);
        if (!ev)
          return html`<div class="ia-head"><h1>${this.r('eval.mineTitle')}</h1></div>
            ${
              d.list.length
                ? html`<ul class="ia-list">
                    ${d.list.map(
                      x =>
                        html`<li>
                          ${
                            x.done
                              ? html`<div class="ia-item">
                                  <span class="ia-row"
                                    ><b>${d.names.get(x.classId) ?? this.word('class')}</b
                                    ><span class="ia-pill p4-ok">${this.r('eval.thanks')}</span></span
                                  >
                                </div>`
                              : html`<a class="ia-item" href=${c.href('reports.answer', { evaluationId: x.id })} data-evaluation=${x.id}
                                  ><span class="ia-row"
                                    ><b>${this.r('eval.how', { class: d.names.get(x.classId) ?? this.word('class') })}</b
                                    ><span class="ia-pill">${this.r('eval.until', { when: this.date(x.closesAt) })}</span></span
                                  ></a
                                >`
                          }
                        </li>`,
                    )}
                  </ul>`
                : html`<p class="ia-muted">${this.r('eval.nothingToAnswer')}</p>`
            }`;
        const qs = (ev.questions ?? []) as readonly Q[];
        return html`<div class="ia-head"><h1>${this.r('eval.how', { class: d.names.get(ev.classId) ?? this.word('class') })}</h1></div>
          <p class="p4-note">${icon('lock')}<span>${this.t('inst.reports.evaluation.anonymous')}</span></p>
          ${
            ev.done
              ? html`<p class="ia-pill p4-ok">${this.r('eval.thanks')}</p>`
              : html`<form
                  class="p4-form rp-evform"
                  @submit=${(e: Event) => void this.#send(e, ev.id, qs)}
                  @input=${() => {
                    this.changed();
                  }}
                >
                  ${evaluationForm({ t: (k, p) => this.t(k, p) }, qs, false)} ${this.failure('send')}
                  <div class="ia-actions">
                    <button class="ia-btn rp-primary" type="submit" ?disabled=${!!this.cmd.busy}>
                      ${icon('send')}<span>${this.r('eval.send')}</span>
                    </button>
                  </div>
                </form>`
          }`;
      })}
    </section>`;
  }
}
