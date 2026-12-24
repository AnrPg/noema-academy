/**
 * #/inst/teaching/training/diagnose/<simulationId> — diagnose a virtual learner (diagnosis@1, docs/adr/063): the learner
 * holds one misconception of the library, hidden; the teacher looks at some of their answers (each a probe, tdev.act),
 * then diagnoses (tdev.submit_diagnosis): the idea behind the errors, how the error arises (what the learner would answer
 * on the questions kept back, and optionally the kind of failure behind it) and which questions tell two ideas apart.
 * Graded by the four criteria of diagnostic competence; two different good probes both earn full credit.
 *
 * The owner's layout (phase 3 choices, "C · The learner’s sheet"): the learner's sheet of questions — the answers looked
 * at so far, the others with "See the answer" while probes are left —, then the diagnosis in three short parts and Submit;
 * after it, the result with the four criteria as bars and what each answer told apart. The learner may have the right
 * idea (the hidden model NO_MISCONCEPTION): it is one of the options and the result names it in words.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetSimulationViewOutput } from '../../../contracts/generated/ops-sdk.ts';
import { NO_MISCONCEPTION, DIAGNOSTIC_CRITERIA } from '../../../contracts/tdev.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, TrainScreen } from './inst-base.ts';

type Sim = TdevGetSimulationViewOutput;
interface Item {
  readonly id: string;
  readonly q: string;
  readonly options: readonly string[];
}
interface DiagnosisView {
  readonly title?: string;
  readonly concept?: string;
  readonly hypotheses?: readonly { readonly id: string; readonly text: string | null }[];
  readonly bank?: readonly Item[];
  readonly asked?: readonly (Item & { readonly answer: number })[];
  readonly probesLeft?: number;
  readonly reconstruction?: readonly Item[];
  readonly judgements?: readonly (Item & { readonly a: string; readonly b: string })[];
  readonly failures?: readonly string[];
}
interface DiagnosisDebrief {
  readonly hidden?: { readonly id: string; readonly wrong: string; readonly right: string };
  readonly hypothesis?: string | null;
  readonly probes?: readonly { readonly id: string; readonly tellsApart: readonly string[] }[];
  readonly reconstruction?: readonly { readonly id: string; readonly learner: number; readonly predicted: number | null }[];
  readonly judgements?: readonly { readonly tells: boolean; readonly judged: boolean | null }[];
}

export class TrainingDiagnose extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const sim = await ctx.ops.tdevGetSimulationView({
      tenantId: ctx.tenant.id,
      simulationId: ctx.params['simulationId'] ?? '',
      locale: this.locale,
    });
    this.#sim = null;
    return sim;
  });
  #sim: Sim | null = null;

  protected override get goneText(): string {
    return this.t('inst.tdev.err.runGone');
  }
  protected override reloadData(): void {
    void this.#data.reload();
  }

  #hypothesis(v: DiagnosisView, id: string): string {
    const h = v.hypotheses?.find(x => x.id === id);
    return id === NO_MISCONCEPTION || !h?.text ? this.t('inst.tdev.diag.none') : h.text;
  }

  /** a question's options in one line (the questions of a library differ by their options: 0.25 · 0.3 · equal) */
  #choices(it: Item): TemplateResult {
    return html`<span class="ia-muted it-opts">${this.i18n.format.list([...it.options], { type: 'disjunction' })}</span>`;
  }

  async #probe(c: InstContext, sim: Sim, item: string): Promise<void> {
    const next = await this.run(
      'probe',
      { id: sim.id, item },
      idempotencyKey =>
        c.ops.tdevAct(
          { tenantId: c.tenant.id, simulationId: sim.id, choice: item, expectedRevision: sim.revision, locale: this.locale },
          { idempotencyKey },
        ),
      () => void this.#probe(c, sim, item),
    );
    if (!next) return;
    this.#sim = next;
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLElement>(`[data-item="${item}"] .it-answer`)?.focus());
  }

  async #submit(e: Event, c: InstContext, sim: Sim, v: DiagnosisView): Promise<void> {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    const get = (k: string): string => {
      const x = f.get(k);
      return typeof x === 'string' ? x : '';
    };
    const failure = get('failure');
    const input = {
      tenantId: c.tenant.id,
      simulationId: sim.id,
      hypothesis: get('hypothesis'),
      predictions: (v.reconstruction ?? []).map((_, i) => Number(get('predict-' + String(i)))),
      judgements: (v.judgements ?? []).map((_, i) => get('judge-' + String(i)) === 'yes'),
      ...(failure ? { failure } : {}),
      locale: this.locale,
    };
    const form = e.target as HTMLFormElement;
    const done = await this.run(
      'submit',
      input,
      idempotencyKey => c.ops.tdevSubmitDiagnosis(input, { idempotencyKey }),
      () => {
        form.requestSubmit();
      },
    );
    if (!done) return;
    this.#sim = done;
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('#it-res-h')?.focus());
  }

  #sheet(c: InstContext, sim: Sim, v: DiagnosisView): TemplateResult {
    const left = v.probesLeft ?? 0;
    const off = !!this.busy;
    const asked = v.asked ?? [];
    // one order the whole time (by the question's id), so a row never moves when its answer is seen
    const rows: readonly (Item & { readonly answer?: number })[] = [...asked, ...(v.bank ?? [])].sort((a, b) =>
      a.id.localeCompare(b.id, 'en', { numeric: true }),
    );
    return html`<section aria-labelledby="it-sheet-h">
      <div class="ia-row it-split">
        <h2 id="it-sheet-h">${this.t('inst.tdev.diag.sheet')}</h2>
        <span class="ia-row"
          ><span class="ia-pill">${this.t('inst.tdev.diag.left', { n: left })}</span
          >${instTip(this.t.bind(this), this.t('inst.tdev.diag.probeTip'))}</span
        >
      </div>
      <ol class="ia-list">
        ${rows.map(
          it =>
            html`<li class="ia-item" data-item=${it.id}>
              <b>${it.q}</b> ${this.#choices(it)}
              ${
                it.answer !== undefined
                  ? html`<span class="it-answer" tabindex="-1"
                      >${this.t('inst.tdev.diag.answered', { answer: it.options[it.answer] ?? '' })}</span
                    >`
                  : left > 0
                    ? row(btn(this.t('inst.tdev.diag.see'), 'eye', () => void this.#probe(c, sim, it.id), { off, cls: 'it-sm it-see' }))
                    : muted(this.t('inst.tdev.diag.notSeen'))
              }
            </li>`,
        )}
      </ol>
      ${this.failure('probe')}
    </section>`;
  }

  #form(c: InstContext, sim: Sim, v: DiagnosisView): TemplateResult {
    const ready = (v.asked ?? []).length > 0;
    return html`<form class="it-diag" @submit=${(e: Event) => void this.#submit(e, c, sim, v)}>
      <h2>${this.t('inst.tdev.diag.yours')}</h2>
      <fieldset>
        <legend>${this.t('inst.tdev.diag.idea')}</legend>
        ${(v.hypotheses ?? []).map(
          h =>
            html`<label class="it-check"
              ><input type="radio" name="hypothesis" value=${h.id} required />${this.#hypothesis(v, h.id)}</label
            >`,
        )}
      </fieldset>
      <fieldset>
        <legend>${this.t('inst.tdev.diag.arises')} ${instTip(this.t.bind(this), this.t('inst.tdev.diag.arisesTip'))}</legend>
        ${(v.reconstruction ?? []).map(
          (it, i) =>
            html`<div role="radiogroup" aria-labelledby=${'it-pr-' + String(i)} class="it-pred">
              <b id=${'it-pr-' + String(i)}>${this.t('inst.tdev.diag.wouldAnswer', { q: it.q })}</b>
              ${it.options.map(
                (o, k) =>
                  html`<label class="it-check"
                    ><input type="radio" name=${'predict-' + String(i)} value=${String(k)} required />${o}</label
                  >`,
              )}
            </div>`,
        )}
        ${
          (v.failures ?? []).length
            ? html`<label class="it-field"
                >${this.t('inst.tdev.diag.failure')}
                <select name="failure">
                  <option value="">${this.t('inst.tdev.diag.failureNone')}</option>
                  ${(v.failures ?? []).map(x => html`<option value=${x}>${this.t('inst.tdev.failure.' + x)}</option>`)}
                </select></label
              >`
            : nothing
        }
      </fieldset>
      <fieldset>
        <legend>${this.t('inst.tdev.diag.judge')} ${instTip(this.t.bind(this), this.t('inst.tdev.diag.judgeTip'))}</legend>
        ${(v.judgements ?? []).map(
          (j, i) =>
            html`<div role="radiogroup" aria-labelledby=${'it-jd-' + String(i)} class="it-judge">
              <span id=${'it-jd-' + String(i)}
                ><b>${j.q}</b> ${this.#choices(j)}<span class="ia-muted"
                  >${this.t('inst.tdev.diag.tellsApart', { a: this.#hypothesis(v, j.a), b: this.#hypothesis(v, j.b) })}</span
                ></span
              >
              <span class="ia-row">
                <label class="it-check"
                  ><input type="radio" name=${'judge-' + String(i)} value="yes" required />${this.t('inst.tdev.yes')}</label
                >
                <label class="it-check"
                  ><input type="radio" name=${'judge-' + String(i)} value="no" required />${this.t('inst.tdev.no')}</label
                >
              </span>
            </div>`,
        )}
      </fieldset>
      ${ready ? nothing : muted(this.t('inst.tdev.diag.probeFirst'))} ${this.failure('submit')}
      ${row(btn(this.t('inst.tdev.diag.submit'), 'send', undefined, { main: true, off: !ready || !!this.busy }))}
    </form>`;
  }

  #result(c: InstContext, sim: Sim, v: DiagnosisView): TemplateResult {
    const d = (sim.debrief ?? {}) as DiagnosisDebrief;
    const right = d.hidden && d.hypothesis === d.hidden.id;
    const q = (id: string): string => [...(v.asked ?? []), ...(v.reconstruction ?? [])].find(x => x.id === id)?.q ?? '';
    const predicted = (d.reconstruction ?? []).filter(x => x.predicted === x.learner).length;
    const judged = (d.judgements ?? []).filter(x => x.judged === x.tells).length;
    return html`<section aria-labelledby="it-res-h">
        <h2 id="it-res-h" tabindex="-1">${this.t('inst.tdev.diag.result')}</h2>
        <p class="ia-row">
          <span class=${right ? 'ia-pill it-tone-best' : 'ia-pill it-tone-weak'}
            >${this.t(right ? 'inst.tdev.diag.right' : 'inst.tdev.diag.missed')}</span
          >
          ${
            d.hidden
              ? html`<span
                  >${this.t('inst.tdev.diag.hidden')}
                  <b class="it-hidden"
                    >${d.hidden.id === NO_MISCONCEPTION || !d.hidden.wrong ? this.t('inst.tdev.diag.none') : d.hidden.wrong}</b
                  ></span
                >`
              : nothing
          }
        </p>
        ${d.hidden ? muted(this.t('inst.tdev.diag.rightIdea', { idea: d.hidden.right })) : nothing}
        ${DIAGNOSTIC_CRITERIA.map(k =>
          sim.result?.criteria[k] !== undefined ? this.bar(Number(sim.result.criteria[k]), this.t('inst.tdev.criterion.' + k)) : nothing,
        )}
      </section>
      <section aria-labelledby="it-probes-h">
        <h3 id="it-probes-h">${this.t('inst.tdev.diag.probes')}</h3>
        <ul class="ia-list">
          ${(d.probes ?? []).map(
            p =>
              html`<li class="ia-item">
                <b>${q(p.id)}</b> ${this.#choices([...(v.asked ?? [])].find(x => x.id === p.id) ?? { id: p.id, q: '', options: [] })}
                <span class="ia-muted"
                  >${
                    p.tellsApart.length
                      ? this.t('inst.tdev.diag.told', { ideas: this.i18n.format.list(p.tellsApart.map(h => this.#hypothesis(v, h))) })
                      : this.t('inst.tdev.diag.toldNothing')
                  }</span
                >
              </li>`,
          )}
        </ul>
        ${muted(
          this.t('inst.tdev.diag.summary', {
            predicted,
            held: (d.reconstruction ?? []).length,
            judged,
            judgements: (d.judgements ?? []).length,
          }),
        )}
      </section>
      ${row(
        btn(this.t('inst.tdev.diag.next'), 'forward', () => void this.startRun(c, sim.scenarioId), { main: true, off: !!this.busy }),
        linkBtn(this.t('inst.tdev.profile.open'), 'target', c.href('training.profile')),
      )}
      ${this.failure('start:' + sim.scenarioId)}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-diagnose">
      ${this.show(
        this.#data,
        read => {
          const sim = this.#sim ?? read;
          const v = sim.view as unknown as DiagnosisView;
          return html`${this.head(this.t('inst.tdev.diag.title'), v.title)}
          ${v.concept ? muted(this.t('inst.tdev.diag.concept', { concept: v.concept })) : nothing}
          ${sim.status === 'completed' ? this.#result(c, sim, v) : html`${this.#sheet(c, sim, v)}${this.#form(c, sim, v)}`}`;
        },
        this.t('inst.tdev.diag.title'),
      )}
    </section>`;
  }
}
