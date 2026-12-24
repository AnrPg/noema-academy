/**
 * #/inst/teaching/plans/:planId/predict — prediction before the lesson, comparison after (docs/adr/064; phase 3 choice B
 * "One table", with C's one question at a time for a set of three or five). Each question is an exercise of the plan's
 * phases (subject · item): before the lesson the teacher says what share of the class will get it right
 * (plan.record_class_prediction, one set of one to five questions, lessonRef = the plan); after it, the same rows show the
 * class's share and the gap (plan.list_class_predictions with the lesson), and the calibration of all compared
 * predictions. A prediction is the teacher's own: never shown to others, never a grade.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanListClassPredictionsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { MAX_PREDICTION_SET, MAX_PREDICTIONS_LISTED } from '../../../contracts/pedagogy-runtime.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, ExerciseNames, planItems, PlanScreen, type Plan } from './inst-plan-kit.ts';

type Row = PlanListClassPredictionsOutput['items'][number];
type Calibration = NonNullable<PlanListClassPredictionsOutput['calibration']>;
interface Question {
  readonly key: string;
  readonly subject: string;
  readonly item: string;
  /** its name, as the plan gives it */
  readonly title?: string;
}
/** one at a time: the questions of the set, where the teacher is, and the shares given so far */
interface Walk {
  readonly mode: 'before' | 'after';
  readonly keys: readonly string[];
  readonly at: number;
}

const keyOf = (subject: string, item?: string): string => `${subject}\u0000${item ?? ''}`;
const SET_SIZES = [3, 5] as const;

export class TeachPredict extends PlanScreen {
  static override properties = {
    ...PlanScreen.properties,
    plan: { state: true },
    rows: { state: true },
    calibration: { state: true },
    shares: { state: true },
    walk: { state: true },
    size: { state: true },
    failed: { state: true },
  };
  declare plan: Plan | null;
  declare rows: readonly Row[];
  declare calibration: Calibration | null;
  /** the shares typed, in % (by question) */
  declare shares: ReadonlyMap<string, string>;
  declare walk: Walk | null;
  declare size: number;
  declare failed: unknown;
  #for: InstContext | null = null;

  constructor() {
    super();
    this.plan = null;
    this.rows = [];
    this.calibration = null;
    this.shares = new Map();
    this.walk = null;
    this.size = SET_SIZES[0];
    this.failed = null;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    void this.#load(c);
  }

  async #load(c: InstContext): Promise<void> {
    this.failed = null;
    try {
      const plan = await c.ops.planGetLessonPlan({ tenantId: c.tenant.id, planId: c.params['planId'] ?? '' });
      this.plan = plan;
      if (plan.classId) await this.#read(c, plan.classId, plan.id);
    } catch (e) {
      this.failed = e;
    }
  }

  async #read(c: InstContext, classId: string, planId: string): Promise<void> {
    const out = await c.ops.planListClassPredictions({ tenantId: c.tenant.id, classId, lessonRef: planId, limit: MAX_PREDICTIONS_LISTED });
    this.rows = out.items;
    this.calibration = out.calibration ?? null;
  }

  /** the plan's exercises, once each, in the order of the phases */
  get #questions(): readonly Question[] {
    const seen = new Set<string>();
    const out: Question[] = [];
    for (const { item } of planItems(this.plan ?? { phases: [] })) {
      const key = keyOf(item.subject, item.item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, subject: item.subject, item: item.item, ...(item.title ? { title: item.title } : {}) });
    }
    return out;
  }

  /** the exercises' names, as the plan gives them (S3-03) */
  get #names(): ExerciseNames {
    return new ExerciseNames().add(this.plan ? [this.plan] : []);
  }

  get #byKey(): ReadonlyMap<string, Row> {
    return new Map(this.rows.map(r => [keyOf(r.prediction.subject, r.prediction.item), r]));
  }

  #pct(bp: number): string {
    return this.i18n.format.number(bp / 10_000, { style: 'percent', maximumFractionDigits: 0 });
  }

  /** a typed share as basis points, or null when it is not a whole number from 0 to 100 */
  static bp(text: string | undefined): number | null {
    const v = (text ?? '').trim();
    if (!/^\d{1,3}$/.test(v)) return null;
    const n = Number(v);
    return n <= 100 ? n * 100 : null;
  }

  async #save(keys: readonly string[]): Promise<void> {
    const c = this.ctx;
    const p = this.plan;
    if (!c || !p?.classId) return;
    const qs = this.#questions.filter(q => keys.includes(q.key));
    const input = {
      tenantId: c.tenant.id,
      classId: p.classId,
      lessonRef: p.id,
      predictions: qs.map(q => ({ subject: q.subject, item: q.item, predictedBp: TeachPredict.bp(this.shares.get(q.key)) ?? 0 })),
    };
    const out = await this.command(
      'save',
      input,
      key => c.ops.planRecordClassPrediction(input, { idempotencyKey: key }),
      this.t('inst.plan.predict.saved'),
    );
    if (!out) return;
    this.shares = new Map([...this.shares].filter(([k]) => !keys.includes(k)));
    this.walk = null;
    await this.#read(c, p.classId, p.id).catch(() => undefined);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const p = this.plan;
    return html`<section class="ia-page ia-plan">
      ${
        this.failed
          ? this.readFailure(this.failed, 'inst.plan.notFound', () => void this.#load(c))
          : !p
            ? html`<div class="ia-state" role="status">${this.t('inst.state.loading')}</div>`
            : this.#page(c, p)
      }
    </section>`;
  }

  #page(c: InstContext, p: Plan): TemplateResult {
    const qs = this.#questions;
    const head = html`<div class="ia-head">
        <h1>${this.t('inst.plan.predict.title')}</h1>
        ${this.privatePill()}
      </div>
      <p class="ia-muted">${p.title}</p>`;
    if (!p.classId)
      return html`${head}
        <p class="ia-card">${this.t('inst.plan.predict.noClass')}</p>`;
    if (!qs.length)
      return html`${head}
        <div class="ia-card">
          <p>${this.t('inst.plan.predict.noItems')}</p>
          <a class="ia-btn" href=${c.href('teach.plan', { planId: p.id }, { tab: 'phases' })}
            >${icon('edit')}<span>${this.t('inst.plan.predict.toPhases')}</span></a
          >
        </div>`;
    const by = this.#byKey;
    const open = qs.filter(q => !by.has(q.key));
    const compared = qs.filter(q => by.get(q.key)?.outcome.status === 'compared');
    return html`${head} ${this.walk ? this.#walk(this.walk, qs, by) : this.#start(open, compared)} ${this.errOf('save')}
    ${this.walk ? nothing : this.#table(qs, by, open)} ${this.#calibration()}`;
  }

  /** the two ways in: one question at a time (a set of three or five), or the table below */
  #start(open: readonly Question[], compared: readonly Question[]): TemplateResult {
    const sizes = SET_SIZES.filter(n => n <= Math.max(open.length, SET_SIZES[0]));
    const n = Math.min(this.size, open.length);
    return html`<div class="ia-card lp-walkstart">
      ${
        open.length
          ? html`<div class="ia-row">
              <label class="ia-field lp-inline"
                ><span>${this.t('inst.plan.predict.setOf')}</span
                ><select
                  class="lp-size"
                  @change=${(e: Event) => {
                    this.size = Number((e.target as HTMLSelectElement).value);
                  }}
                >
                  ${sizes.map(s => html`<option value=${s} ?selected=${s === this.size}>${s}</option>`)}
                </select></label
              >
              ${btn(
                this.t('inst.plan.predict.oneByOne', { n }),
                'play',
                () => {
                  this.walk = { mode: 'before', keys: open.slice(0, n).map(q => q.key), at: 0 };
                },
                { main: true, cls: 'lp-walkgo' },
              )}
            </div>`
          : nothing
      }
      ${
        compared.length
          ? btn(
              this.t('inst.plan.predict.compareOne', { n: compared.length }),
              'target',
              () => {
                this.walk = { mode: 'after', keys: compared.map(q => q.key), at: 0 };
              },
              { cls: 'lp-walkcmp' },
            )
          : nothing
      }
      ${!open.length && !compared.length ? html`<p class="ia-muted" role="status">${this.t('inst.pedagogy.prediction.waiting')}</p>` : nothing}
    </div>`;
  }

  #walk(w: Walk, qs: readonly Question[], by: ReadonlyMap<string, Row>): TemplateResult {
    const key = w.keys[w.at] ?? '';
    const q = qs.find(x => x.key === key);
    if (!q) return html``;
    const last = w.at === w.keys.length - 1;
    const step = (at: number): void => {
      this.walk = { ...w, at };
    };
    const typed = this.shares.get(key) ?? '';
    const ok = TeachPredict.bp(typed) !== null;
    const r = by.get(key);
    return html`<div class="ia-card lp-walk" data-mode=${w.mode}>
      <p class="ia-muted" aria-live="polite">${this.t('inst.plan.predict.nOfM', { n: w.at + 1, m: w.keys.length })}</p>
      <h2 class="lp-q">${this.#names.label(q)}</h2>
      ${
        w.mode === 'before'
          ? html`<label class="ia-field"
              ><span>${this.t('inst.plan.predict.ask')}</span
              ><span class="lp-pctin"
                ><input
                  type="number"
                  inputmode="numeric"
                  min="0"
                  max="100"
                  step="1"
                  .value=${typed}
                  @input=${(e: Event) => {
                    this.shares = new Map(this.shares).set(key, (e.target as HTMLInputElement).value);
                  }}
                />%</span
              ></label
            >`
          : r
            ? this.#answer(r)
            : nothing
      }
      <div class="ia-actions">
        ${
          w.at > 0
            ? btn(
                this.t('inst.plan.predict.back'),
                'prev',
                () => {
                  step(w.at - 1);
                },
                { cls: 'lp-prev' },
              )
            : nothing
        }
        ${
          last
            ? w.mode === 'before'
              ? btn(this.t('inst.plan.predict.saveSet', { n: w.keys.length }), 'check', () => void this.#save(w.keys), {
                  main: true,
                  cls: 'lp-saveset',
                  disabled: !w.keys.every(k => TeachPredict.bp(this.shares.get(k)) !== null) || !!this.busy,
                })
              : btn(
                  this.t('inst.plan.predict.done'),
                  'check',
                  () => {
                    this.walk = null;
                  },
                  { main: true, cls: 'lp-walkdone' },
                )
            : btn(
                this.t('inst.plan.predict.next'),
                'forward',
                () => {
                  step(w.at + 1);
                },
                {
                  main: true,
                  cls: 'lp-next',
                  disabled: w.mode === 'before' && !ok,
                },
              )
        }
        ${btn(
          this.t('inst.plan.predict.stop'),
          'close',
          () => {
            this.walk = null;
          },
          { cls: 'lp-ghost lp-stop' },
        )}
      </div>
    </div>`;
  }

  /** after the lesson: yours, the class's, the gap */
  #answer(r: Row): TemplateResult {
    const o = r.outcome;
    if (o.status !== 'compared' || o.actualBp === undefined)
      return html`<p class="ia-muted">${this.t('inst.pedagogy.prediction.waiting')}</p>`;
    return html`<dl class="lp-answer">
      <div>
        <dt>${this.t('inst.plan.predict.you')}</dt>
        <dd>${this.#pct(r.prediction.predictedBp)}</dd>
      </div>
      <div>
        <dt>${this.t('inst.plan.predict.class')}</dt>
        <dd>${this.#pct(o.actualBp)}</dd>
      </div>
      <div>
        <dt>${this.t('inst.plan.predict.gap')}</dt>
        <dd>${this.#gap(r)}</dd>
      </div>
    </dl>`;
  }

  #gap(r: Row): TemplateResult {
    const o = r.outcome;
    if (o.status !== 'compared' || o.gapBp === undefined)
      return html`<span class="ia-pill lp-draft" title=${this.t('inst.pedagogy.prediction.waiting')}
        >${this.t('inst.plan.predict.waits', { n: o.learners })}</span
      >`;
    const pts = Math.round(Math.abs(o.gapBp) / 100);
    const word = o.gapBp === 0 ? 'inst.plan.predict.exact' : o.gapBp > 0 ? 'inst.plan.predict.over' : 'inst.plan.predict.under';
    return html`<span class="ia-pill ${o.close ? 'lp-ok' : 'lp-warn'}">${this.t(word, { n: pts })}</span>`;
  }

  /** the one table (B): every question with your share (typed or recorded), the class's and the gap */
  #table(qs: readonly Question[], by: ReadonlyMap<string, Row>, open: readonly Question[]): TemplateResult {
    const filled = open.filter(q => (this.shares.get(q.key) ?? '').trim() !== '');
    const bad = filled.some(q => TeachPredict.bp(this.shares.get(q.key)) === null);
    const tooMany = filled.length > MAX_PREDICTION_SET;
    return html`<div class="lp-table">
        <table class="lp-predict">
          <caption class="ia-muted">
            ${this.t('inst.plan.predict.caption')}
            ${instTip(k => this.t(k), this.t('inst.plan.predict.captionTip', { n: MAX_PREDICTION_SET }))}
          </caption>
          <thead>
            <tr>
              <th scope="col">${this.t('inst.plan.predict.question')}</th>
              <th scope="col">${this.t('inst.plan.predict.you')}</th>
              <th scope="col">${this.t('inst.plan.predict.class')}</th>
              <th scope="col">${this.t('inst.plan.predict.gap')}</th>
            </tr>
          </thead>
          <tbody>
            ${qs.map(q => {
              const r = by.get(q.key);
              const name = this.#names.text(q);
              return html`<tr data-q=${q.key.replace('\u0000', '/')}>
                <th scope="row">${this.#names.label(q)}</th>
                <td data-l=${this.t('inst.plan.predict.you')}>
                  ${
                    r
                      ? this.#pct(r.prediction.predictedBp)
                      : html`<span class="lp-pctin"
                          ><input
                            type="number"
                            inputmode="numeric"
                            min="0"
                            max="100"
                            step="1"
                            aria-label=${this.t('inst.plan.predict.youOf', { q: name })}
                            .value=${this.shares.get(q.key) ?? ''}
                            @input=${(e: Event) => {
                              this.shares = new Map(this.shares).set(q.key, (e.target as HTMLInputElement).value);
                            }}
                          />%</span
                        >`
                  }
                </td>
                <td data-l=${this.t('inst.plan.predict.class')}>
                  ${r?.outcome.status === 'compared' && r.outcome.actualBp !== undefined ? this.#pct(r.outcome.actualBp) : '—'}
                </td>
                <td data-l=${this.t('inst.plan.predict.gap')}>${r ? this.#gap(r) : '—'}</td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      ${
        open.length
          ? html`<div class="ia-actions">
                ${btn(this.t('inst.plan.predict.saveSet', { n: filled.length }), 'check', () => void this.#save(filled.map(q => q.key)), {
                  main: true,
                  cls: 'lp-savetable',
                  disabled: !filled.length || bad || tooMany || !!this.busy,
                })}
              </div>
              ${tooMany ? html`<p class="ia-err" role="alert">${this.t('inst.plan.predict.tooMany', { n: MAX_PREDICTION_SET })}</p>` : nothing}
              ${bad ? html`<p class="ia-err" role="alert">${this.t('inst.plan.predict.bad')}</p>` : nothing}`
          : nothing
      }`;
  }

  #calibration(): TemplateResult | typeof nothing {
    const k = this.calibration;
    if (!k || !k.compared) return nothing;
    const bias = Math.round(k.biasBp / 100);
    return html`<div class="ia-card lp-calib">
      <h2>${this.t('inst.plan.predict.calib')} ${instTip(k => this.t(k), this.t('inst.plan.predict.calibTip'))}</h2>
      <p>${this.t('inst.plan.predict.calibLine', { close: k.close, n: k.compared, gap: Math.round(k.meanGapBp / 100) })}</p>
      <p class="ia-muted">
        ${this.t(bias === 0 ? 'inst.plan.predict.biasNone' : bias > 0 ? 'inst.plan.predict.biasHigh' : 'inst.plan.predict.biasLow', { n: Math.abs(bias) })}
      </p>
    </div>`;
  }
}
