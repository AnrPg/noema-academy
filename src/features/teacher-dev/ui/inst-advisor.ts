/**
 * #/inst/teaching/training/advisor[?plan=1] — the advisor's weekly suggestion (docs/adr/099), the teacher's own: one
 * technique for the week, the pattern in their own data that led to it and how much evidence shows it, the unit that
 * teaches it (the catalogue's term) and a scenario to practise it (tdev.get_weekly_suggestion). The advisor proposes and
 * never grades: no score anywhere; the teacher plans it or puts it off.
 *
 * The owner's layout (phase 6 choices, "A · One card, history below"): the card — the technique, the reason with its
 * evidence in the ⓘ, Learn (the term's page, and "I studied it": tdev.record_study) and Practise (a run of the scenario);
 * Plan it (the teacher's lesson plans, each opening its pedagogy to add the term; or a new plan) and Not now (put off for
 * the week on this device only, docs/adr/099) — then the past weeks with what came of each. `?plan=1` (from the home's
 * Plan it) opens Plan it at once. The phase-3 suggestions stay one link away.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanListLessonPlansOutput, TdevGetWeeklySuggestionOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { TdevLocale } from '../../../contracts/tdev.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row } from './inst-base.ts';
import { advisorOff, putAdvisorOff, Train6Screen } from './inst-home-kit.ts';
import { nameIn, termNames, type Names } from './inst-terms.ts';
import { deviceStore } from './model.ts';

export type Weekly = TdevGetWeeklySuggestionOutput;
type Plan = PlanListLessonPlansOutput['plans'][number];

/** the week's number of an ISO week ("2027-W06" → 6) */
const weekNo = (w: string): number => Number(w.slice(w.indexOf('W') + 1));

/** what the advisor's card needs besides the answer: the technique's names */
export interface AdvisorData {
  readonly weekly: Weekly;
  readonly names: ReadonlyMap<string, Names | null>;
}

export async function readAdvisor(ctx: InstContext, locale: TdevLocale): Promise<AdvisorData> {
  const weekly = await ctx.ops.tdevGetWeeklySuggestion({ tenantId: ctx.tenant.id, locale });
  const terms = [
    ...new Set([weekly.suggestion?.technique.term, ...weekly.history.map(h => h.technique.term)].filter((x): x is string => !!x)),
  ];
  const names = await Promise.all(terms.map(t => termNames(ctx, t)));
  return { weekly, names: new Map(terms.map((t, i) => [t, names[i] ?? null])) };
}

/**
 * The advisor's card on the training home (compact): the technique and why, Plan it, Not now and "Why this"; nothing when
 * there is no suggestion or it was put off this week on this device.
 */
export function advisorCard(
  t: (k: string, p?: Record<string, string | number>) => string,
  locale: string,
  c: InstContext,
  d: AdvisorData,
  putOff: () => void,
): TemplateResult | typeof nothing {
  const x = d.weekly.suggestion;
  if (!x || advisorOff(deviceStore(), c.person, c.tenant.id, d.weekly.week)) return nothing;
  const name = nameIn(d.names.get(x.technique.term), locale, x.technique.term);
  return html`<section class="it6-card it6-adv" aria-labelledby="it6-adv-h">
    <span class="it6-kicker">${icon('spark')}${t('inst.tdev.t6home.advisor.kicker')}</span>
    <h2 id="it6-adv-h">${name}</h2>
    <p class="ia-muted">
      ${t(x.reason.key)}
      ${instTip(t, html`${t('inst.tdev.advisor.evidence', { size: x.reason.evidence.size })}. ${t('inst.tdev.advisor.observeOnly')}`)}
    </p>
    ${row(
      linkBtn(t('inst.tdev.t6home.advisor.plan'), 'edit', c.href('training.advisor', {}, { plan: '1' }), true),
      btn(t('inst.tdev.t6home.advisor.later'), 'close', putOff, { cls: 'it6-later' }),
      linkBtn(t('inst.tdev.t6home.advisor.why'), 'info', c.href('training.advisor')),
    )}
  </section>`;
}

export class TrainingAdvisor extends Train6Screen {
  #data = new InstLoad(this, ctx => readAdvisor(ctx, this.locale));
  #panel: 'plan' | 'later' | null = null;
  #asked = false;
  #plans: readonly Plan[] | null = null;
  #learned = false;

  protected override reloadData(): void {
    void this.#data.reload();
  }

  #show(p: 'plan' | 'later'): void {
    this.#panel = this.#panel === p ? null : p;
    if (this.#panel === 'plan') this.#readPlans();
    this.requestUpdate();
  }

  #readPlans(): void {
    const c = this.ctx;
    if (!c || this.#plans) return;
    c.ops.planListLessonPlans({ tenantId: c.tenant.id, mine: true, limit: 20 }).then(
      r => {
        this.#plans = r.plans.filter(p => p.status !== 'discarded');
        this.requestUpdate();
      },
      () => {
        this.#plans = [];
        this.requestUpdate();
      },
    );
  }

  async #studied(c: InstContext, unit: string): Promise<void> {
    const input = { tenantId: c.tenant.id, unit, kind: 'learned' as const, locale: this.locale };
    const r = await this.run(
      'learned',
      input,
      idempotencyKey => c.ops.tdevRecordStudy(input, { idempotencyKey }),
      () => void this.#studied(c, unit),
    );
    if (!r) return;
    this.#learned = true;
    c.toast(this.t('inst.tdev.t6home.advisor.learnedSaved'));
  }

  #card(c: InstContext, d: AdvisorData): TemplateResult {
    const w = d.weekly;
    const x = w.suggestion;
    if (!x) return muted(this.t('inst.tdev.advisor.none.' + (w.none ?? 'no_pattern')));
    const name = nameIn(d.names.get(x.technique.term), this.i18n.locale(), x.technique.term);
    const off = advisorOff(deviceStore(), c.person, c.tenant.id, w.week);
    const plans = this.#plans;
    return html`<section class="it6-card it6-adv" aria-labelledby="it6-adv-h">
      <span class="it6-kicker">${icon('spark')}${this.t('inst.tdev.t6home.advisor.week', { n: weekNo(w.week) })}</span>
      <h2 id="it6-adv-h">${name}</h2>
      <p>
        ${this.t(x.reason.key)}
        ${instTip(this.t.bind(this), html`${this.t('inst.tdev.advisor.evidence', { size: x.reason.evidence.size })}. ${this.t('inst.tdev.t6home.advisor.notVerdict')}`)}
      </p>
      <p class="ia-muted">${this.t('inst.tdev.advisor.observeOnly')}</p>
      <ul class="it6-links">
        <li>
          <a class="it6-link it6-learn" href=${c.href('catalog.term', { term: x.technique.term })}
            ><span class="ia-ico" aria-hidden="true">${icon('book')}</span
            ><span
              ><b>${this.t('inst.tdev.t6home.advisor.learn', { term: name })}</b
              ><small>${this.t('inst.tdev.t6home.advisor.unit')}</small></span
            >${icon('forward')}</a
          >
        </li>
        <li>
          <button
            type="button"
            class="it6-link ia-btn it6-practise"
            ?disabled=${!!this.busy}
            @click=${() => void this.startRun(c, x.scenario.id)}
          >
            <span class="ia-ico" aria-hidden="true">${icon('play')}</span
            ><span
              ><b>${this.t('inst.tdev.t6home.advisor.practise', { title: x.scenario.title })}</b
              ><small>${this.t('inst.tdev.minutes', { n: x.scenario.minutes })}</small></span
            >${icon('forward')}
          </button>
        </li>
      </ul>
      ${this.failure('start:' + x.scenario.id)}
      ${row(
        btn(
          this.t('inst.tdev.t6home.advisor.plan'),
          'edit',
          () => {
            this.#show('plan');
          },
          { main: true, pressed: this.#panel === 'plan', cls: 'it6-plan' },
        ),
        off
          ? btn(this.t('inst.tdev.t6home.advisor.back'), 'undo', () => {
              putAdvisorOff(deviceStore(), c.person, c.tenant.id, null);
              this.requestUpdate();
            })
          : btn(
              this.t('inst.tdev.t6home.advisor.later'),
              'close',
              () => {
                this.#show('later');
              },
              { pressed: this.#panel === 'later', cls: 'it6-later' },
            ),
        this.#learned
          ? nothing
          : btn(this.t('inst.tdev.study.kind.learned'), 'check', () => void this.#studied(c, x.technique.term), {
              off: !!this.busy,
              cls: 'it6-learned',
            }),
      )}
      ${this.failure('learned')}
      ${
        this.#panel === 'plan'
          ? html`<div class="it6-card it6-soft it6-plan-panel">
              <b>${this.t('inst.tdev.t6home.advisor.planIn')}</b>
              <span class="ia-muted">${this.t('inst.tdev.t6home.advisor.planHow', { term: name })}</span>
              ${
                plans === null
                  ? muted(this.t('inst.state.loading'))
                  : html`<ul class="it6-links">
                      ${plans.map(
                        p =>
                          html`<li>
                            <a class="it6-link" href=${c.href('teach.pedagogy', { planId: p.id })}
                              ><span class="ia-ico" aria-hidden="true">${icon('doc')}</span
                              ><span><b>${p.title}</b><small>${this.t('inst.tdev.t6home.advisor.status.' + p.status)}</small></span
                              >${icon('forward')}</a
                            >
                          </li>`,
                      )}
                    </ul>`
              }
              ${row(linkBtn(this.t('inst.tdev.t6home.advisor.newPlan'), 'plus', c.href('teach.plans')))}
            </div>`
          : nothing
      }
      ${
        this.#panel === 'later' && !off
          ? html`<div class="it6-card it6-soft">
              <span class="ia-muted">${this.t('inst.tdev.t6home.advisor.laterHow')}</span>
              ${row(
                btn(
                  this.t('inst.tdev.t6home.advisor.putOff'),
                  'check',
                  () => {
                    putAdvisorOff(deviceStore(), c.person, c.tenant.id, w.week);
                    this.#panel = null;
                    c.toast(this.t('inst.tdev.t6home.advisor.putOffDone'));
                    this.requestUpdate();
                  },
                  { cls: 'it-sm it6-putoff' },
                ),
              )}
            </div>`
          : nothing
      }
    </section>`;
  }

  #history(d: AdvisorData): TemplateResult {
    const h = d.weekly.history;
    return html`<section aria-labelledby="it6-past-h">
      <h2 id="it6-past-h">${this.t('inst.tdev.t6home.advisor.past')}</h2>
      ${
        h.length
          ? html`<ul class="ia-list">
              ${h.map(
                x =>
                  html`<li class="ia-item it6-week" data-week=${x.week}>
                    <span class="ia-row it-split"
                      ><b>${nameIn(d.names.get(x.technique.term), this.i18n.locale(), x.technique.term)}</b
                      ><span class="ia-pill">${this.t('inst.tdev.t6home.advisor.weekShort', { n: weekNo(x.week) })}</span></span
                    >
                    <span class="ia-muted"
                      >${x.outcome === 'open' ? this.t('inst.tdev.t6home.advisor.outcome.open', { date: this.day(x.due + 'T12:00:00Z') }) : this.t('inst.tdev.t6home.advisor.outcome.' + x.outcome)}</span
                    >
                  </li>`,
              )}
            </ul>`
          : muted(this.t('inst.tdev.t6home.advisor.noPast'))
      }
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    if (!this.#asked && c.query['plan'] === '1') {
      this.#asked = true;
      this.#panel = 'plan';
      this.#readPlans();
    }
    return html`<section class="ia-page ia-training it6 it6-advisor">
      ${this.head(this.t('inst.tdev.advisor.title'))}
      ${this.show(
        this.#data,
        d =>
          html`${this.#card(c, d)} ${this.#history(d)}
            <p><a href=${c.href('training.suggestions')}>${this.t('inst.tdev.t6home.advisor.others')}</a></p>`,
      )}
    </section>`;
  }
}
