/**
 * The diagnosis after the score is final (docs/adr/090; the owner's choice A "Report with two columns", with B and C built):
 * report — per outcome how the learner did on their own in the exam and with support in practice, then the next steps;
 * talk — closed until the score is final, then one point at a time with what it shows; progress — a line per outcome, as
 * Progress shows it ("exam, on your own"). The three views are drawn here for the staff's page
 * (#/inst/exams/:examId/diagnosis: work it out with assess.diagnose, approve it with assess.approve_diagnosis — only then do
 * the learner and their family see it, a draft says so) and for the learner's and family's result (inst-learner.ts).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { AssessGetDiagnosisOutput } from '../../../contracts/generated/ops-sdk.ts';
import { ExamScreen, field, pill, table, type Tone } from './inst-common.ts';
import { diagnosisRows, performance, pickView, VIEWS, type Report } from './inst-view.ts';

export interface DiagWords {
  x(key: string, params?: Record<string, string | number>): string;
  t(key: string, params?: Record<string, unknown>): string;
}
type Outcomes = NonNullable<AssessGetDiagnosisOutput['outcomes']>;
const tone = (s: string): Tone => (s === 'mastered' ? 'ok' : s === 'developing' ? '' : s === 'not_yet' ? 'warn' : 'mute');

const perf = (w: DiagWords, p: { points: number; max: number } | undefined, how: 'alone' | 'help'): string => {
  const x = performance(p);
  return x ? w.x('diag.' + how, { n: x.n, of: x.of }) : '—';
};

/** A · the report in two columns, then the next steps */
export function diagReport(w: DiagWords, r: Report, outcomes: Outcomes): TemplateResult {
  const rows = diagnosisRows(r, outcomes);
  const next = rows.filter(o => o.nextStep);
  return html`${table(
    [w.x('diag.col.outcome'), w.t('inst.diagnosis.performance.independent'), w.t('inst.diagnosis.performance.supported')],
    rows.map(o => ({
      key: o.outcomeId,
      cells: [
        html`<span class="ex-split"><span>${o.text || o.code}</span>${pill(w.t('inst.diagnosis.state.' + o.state), tone(o.state))}</span>`,
        perf(w, o.independent, 'alone'),
        perf(w, o.supported, 'help'),
      ],
    })),
    'ex-diag',
  )}
  ${
    next.length
      ? html`<div class="ia-card ex-soft ex-next">
          <b>${w.t('inst.diagnosis.column.next_steps')}</b>
          ${next.map(o => html`<span>${o.text || o.code}: ${w.t('inst.diagnosis.step.' + (o.nextStep ?? 'practise'))}</span>`)}
        </div>`
      : html`<p class="ex-note">${icon('check')}<span>${w.x('diag.allGood')}</span></p>`
  }
  ${r.note ? html`<p class="ex-quote">${r.note}</p>` : nothing}`;
}

/** B · one point at a time: what happened and what to do next */
export function diagTalk(w: DiagWords, r: Report, outcomes: Outcomes, at: number, go: (n: number) => void): TemplateResult {
  const rows = diagnosisRows(r, outcomes);
  const n = rows.length;
  const i = Math.min(at, Math.max(0, n - 1));
  const o = rows[i];
  if (!o) return html``;
  return html`<p class="ia-muted">${w.x('diag.pointOf', { n: i + 1, of: n })}</p>
    <h2>${o.text || o.code}</h2>
    <p>${w.x('diag.talk.' + o.state)}</p>
    ${o.misconceptions.map(m => html`<p class="ia-muted">${w.x('diag.misconception', { n: m.families })} ${pill(w.t('inst.diagnosis.support.' + m.support), 'mute')}</p>`)}
    <p class="ia-muted">${perf(w, o.independent, 'alone')} · ${perf(w, o.supported, 'help')}</p>
    ${o.nextStep ? html`<p class="ex-note">${icon('target')}<span>${w.t('inst.diagnosis.step.' + o.nextStep)}</span></p>` : nothing}
    <div class="ia-actions">
      <button
        type="button"
        class="ia-btn"
        ?disabled=${i === 0}
        @click=${() => {
          go(i - 1);
        }}
      >
        ${icon('prev')}<span>${w.x('prev')}</span>
      </button>
      <button
        type="button"
        class="ia-btn ex-main ex-talk-next"
        ?disabled=${i >= n - 1}
        @click=${() => {
          go(i + 1);
        }}
      >
        ${icon('forward')}<span>${w.x('next')}</span>
      </button>
    </div>`;
}

/** B before the score is final (or before a person approved it): closed, and why */
export const diagLocked = (w: DiagWords, approval = false): TemplateResult =>
  html`<div class="ia-card ex-soft ex-locked">
    <b>${icon('lock')} ${w.x(approval ? 'diag.waiting' : 'diag.locked')}</b><span class="ia-muted">${w.x('diag.lockedWhy')}</span>
  </div>`;

/** C · a line per outcome, as Progress shows it */
export function diagProgress(w: DiagWords, r: Report, outcomes: Outcomes): TemplateResult {
  return html`<ul class="ia-list ex-progress-lines">
    ${diagnosisRows(r, outcomes).map(
      o =>
        html`<li class="ia-item" data-outcome=${o.outcomeId}>
          <span class="ex-split"><b>${o.text || o.code}</b>${pill(w.t('inst.diagnosis.state.' + o.state), tone(o.state))}</span>
          <span class="ia-muted">${w.x('diag.line', { alone: perf(w, o.independent, 'alone'), help: perf(w, o.supported, 'help') })}</span>
        </li>`,
    )}
  </ul>`;
}

/** the view chosen, drawn */
export function diagView(w: DiagWords, view: string, r: Report, outcomes: Outcomes, at: number, go: (n: number) => void): TemplateResult {
  return view === 'talk'
    ? diagTalk(w, r, outcomes, at, go)
    : view === 'progress'
      ? diagProgress(w, r, outcomes)
      : diagReport(w, r, outcomes);
}

const rule = (e: unknown): string => {
  const r = (e as { params?: { rule?: unknown } }).params?.rule;
  return typeof r === 'string' ? r : '';
};

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const got = await ctx.ops.assessGet({ tenantId, examId });
  const cls = await ctx.ops.assessGetDiagnosis({ tenantId, examId, view: 'class' }).catch((e: unknown) => {
    if (rule(e) === 'not_final' || (e as { code?: string }).code === 'state.not_found') return null;
    throw e;
  });
  const final =
    !!cls ||
    (await ctx.ops.assessGetResults({ tenantId, examId }).then(
      r => r.results.some(x => x.status !== 'marking'),
      () => false,
    ));
  const learners = ((cls?.learners ?? []) as Readonly<Record<string, unknown>>[]).map(l => ({
    id: String(l['learnerId']),
    status: String(l['status']),
  }));
  await ctx.people.load(learners.map(l => l.id));
  return { exam: got.exam, final, learners };
}

export class ExamDiagnosis extends ExamScreen {
  static override properties = { ...ExamScreen.properties, learner: { state: true }, one: { state: true }, at: { state: true } };
  declare learner: string;
  declare one: AssessGetDiagnosisOutput | null;
  declare at: number;
  #data = new InstLoad(this, load);
  #asked = '';

  constructor() {
    super();
    this.learner = '';
    this.one = null;
    this.at = 0;
  }

  async #open(learnerId: string): Promise<void> {
    const c = this.ctx;
    if (!c || !learnerId) return;
    this.#asked = learnerId;
    this.learner = learnerId;
    this.at = 0;
    this.one = await c.ops.assessGetDiagnosis({ tenantId: c.tenant.id, examId: this.examId, view: 'learner', learnerId }).catch(() => null);
  }

  #run(): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId };
    void this.act('run', input, key => c.ops.assessDiagnose(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      this.#asked = '';
      void this.#data.reload();
    });
  }

  #approve(ev: SubmitEvent, learnerId: string): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const note = field(new FormData(ev.currentTarget as HTMLFormElement), 'note').trim();
    const input = { tenantId: c.tenant.id, examId: this.examId, learners: [{ learnerId, ...(note ? { note } : {}) }] };
    void this.act('approve', input, key => c.ops.assessApproveDiagnosis(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x('diag.approved'));
      this.#asked = '';
      void this.#data.reload();
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.diagnosis);
    return html`<section class="ia-page ia-exam ex-diagnosis">
      ${this.#data.render(this.i18n, d => {
        const head = this.examHead(d.exam, this.x('diagnosis.title'));
        if (!d.final) return html`${head}${diagLocked(this.dw)}`;
        if (!d.learners.length)
          return html`${head}
            <p class="ia-muted">${this.x('diag.notRun')}</p>
            ${this.failure()}
            <div class="ia-actions">
              <button
                type="button"
                class="ia-btn ex-main ex-run"
                ?disabled=${!!this.busy}
                @click=${() => {
                  this.#run();
                }}
              >
                ${icon('play')}<span>${this.x('diag.run')}</span>
              </button>
            </div>`;
        const who = this.learner || d.learners[0]?.id || '';
        if (this.#asked !== who) void this.#open(who);
        const r = this.one?.report;
        const draft = r?.status !== 'approved';
        return html`${head}
          <div class="ex-field">
            <label for="ex-dl">${this.x('variants.learner')}</label>
            <select id="ex-dl" @change=${(e: Event) => void this.#open((e.target as HTMLSelectElement).value)}>
              ${d.learners.map(l => html`<option value=${l.id} ?selected=${l.id === who}>${this.who(l.id)} · ${this.t('inst.diagnosis.status.' + (l.status === 'approved' ? 'approved' : 'draft'))}</option>`)}
            </select>
          </div>
          ${this.views('exam.diagnosis', view, VIEWS.diagnosis)} ${this.failure()}
          ${
            r
              ? html`<div class="ex-split">
                    ${pill(this.t('inst.diagnosis.status.' + (draft ? 'draft' : 'approved')), draft ? 'warn' : 'ok')}
                    <span class="ia-muted">${r.stale ? this.t('inst.diagnosis.stale') : ''}</span>
                  </div>
                  ${diagView(this.dw, view, r, this.one?.outcomes ?? [], this.at, n => (this.at = n))}
                  ${
                    this.one?.suggestions?.length
                      ? html`<details class="ia-card">
                          <summary>${this.x('diag.suggestions', { n: this.one.suggestions.length })}</summary>
                          <ul>
                            ${this.one.suggestions.map(s => html`<li>${s.title ?? s.item ?? ''} · ${this.t('inst.diagnosis.suggestion.' + s.kind)}</li>`)}
                          </ul>
                        </details>`
                      : nothing
                  }
                  ${
                    draft
                      ? html`<form
                          class="ia-card ex-form ex-approve"
                          @submit=${(e: SubmitEvent) => {
                            this.#approve(e, who);
                          }}
                        >
                          <p class="ia-muted">${this.t('inst.diagnosis.approval_needed')}</p>
                          <div class="ex-field">
                            <label for="ex-note">${this.x('diag.note')}</label
                            ><textarea id="ex-note" name="note" rows="2" maxlength="1000"></textarea>
                          </div>
                          <div class="ia-actions">
                            <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy}>
                              ${icon('check')}<span>${this.x('diag.approve')}</span>
                            </button>
                            <button
                              type="button"
                              class="ia-btn ex-run"
                              ?disabled=${!!this.busy}
                              @click=${() => {
                                this.#run();
                              }}
                            >
                              ${icon('regenerate')}<span>${this.x('diag.again')}</span>
                            </button>
                          </div>
                        </form>`
                      : nothing
                  }`
              : html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
          }`;
      })}
    </section>`;
  }
}
