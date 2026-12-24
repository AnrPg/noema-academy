/**
 * #/inst/teaching/training/rehearsal/<rehearsalId> — a rehearsal of a lesson (docs/adr/062 §The screens): the teacher
 * walks through their lesson plan (plan.get_lesson_plan, read with their own rights) before teaching it, then practises
 * the short simulations the rehearsal chose for its terms (tdev.get_rehearsal, tdev.start_simulation with the rehearsal).
 *
 * The owner's layout (phase 3 choices, "A · Phase by phase", with the owner's notes): one phase at a time — its minutes,
 * what happens in it, its items and outcomes —, Back and Next phase; a clock counts the time spent in the phase shown
 * while it runs (as in option C, "Timed run"), and at the end each phase shows its minutes planned and spent, over or
 * under. Every phase's number is a button that opens that phase at any time (the clock follows when it runs). The timed
 * run is not sent anywhere (practice is not recorded, docs/adr/062): it is kept on this device for the tab's session
 * (sessionStorage, model.ts keepRun), so leaving for another screen and coming back finds the phase and the times where
 * they were, a running clock still running; the training home offers it under Continue. Run again forgets it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanGetLessonPlanOutput, TdevGetRehearsalOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instError, InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, isSwitchedOff, linkBtn, muted, row, runScreen, TrainScreen } from './inst-base.ts';
import { clockText, forgetRun, keepRun, minutesOff, PhaseClock, readRun, sessionStore } from './model.ts';

type Rehearsal = NonNullable<TdevGetRehearsalOutput['rehearsal']>;
type Plan = PlanGetLessonPlanOutput;
type Phase = Plan['phases'][number];

/** wall-clock milliseconds: a run kept on the device goes on counting across screens */
const now = (): number => Date.now();

export class TrainingRehearsal extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const got = await ctx.ops.tdevGetRehearsal({ tenantId, rehearsalId: ctx.params['rehearsalId'] ?? '', locale: this.locale });
    const r = got.rehearsal;
    if (!r) throw Object.assign(new Error('no rehearsal'), { code: 'state.not_found', params: { entity: 'rehearsal' } });
    let plan: Plan | null = null,
      planError: unknown = null;
    if (r.planId)
      try {
        plan = await ctx.ops.planGetLessonPlan({ tenantId, planId: r.planId });
      } catch (e) {
        planError = e;
      }
    const phases = plan?.phases.length ?? 0;
    const kept = plan ? readRun(sessionStore(), ctx.person, tenantId, r.id) : null;
    const same = kept?.phases === phases ? kept : null;
    this.#clock = PhaseClock.from(phases, same?.clock ?? null);
    this.#at = same ? Math.max(0, Math.min(phases, same.step)) : 0;
    this.#rid = r.id;
    if (this.#clock.running) this.#startTicking();
    return { r, plan, planError };
  });
  #clock = new PhaseClock(0);
  /** the step shown: a phase's index, or the number of phases for the run's summary */
  #at = 0;
  /** the rehearsal the run is kept for */
  #rid = '';
  #tick: ReturnType<typeof setInterval> | null = null;

  protected override get goneText(): string {
    return this.t('inst.tdev.err.rehearsalGone');
  }
  protected override reloadData(): void {
    void this.#data.reload();
  }

  /** keeps the run on this device (the step shown and the clock) */
  #keep(): void {
    const c = this.ctx;
    if (!c || !this.#rid) return;
    keepRun(sessionStore(), c.person, c.tenant.id, this.#rid, {
      phases: this.#data.value?.plan?.phases.length ?? 0,
      step: this.#at,
      clock: this.#clock.snapshot(),
    });
  }

  #startTicking(): void {
    this.#tick ??= setInterval(() => {
      this.requestUpdate();
    }, 1000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stopTicking();
  }

  #stopTicking(): void {
    if (this.#tick !== null) clearInterval(this.#tick);
    this.#tick = null;
  }

  #toggle(): void {
    if (this.#clock.running) {
      this.#clock.pause(now());
      this.#stopTicking();
    } else {
      this.#clock.start(now());
      this.#startTicking();
    }
    this.#keep();
    this.requestUpdate();
  }

  /** shows a step (a phase, or the summary at `phases`); the running clock follows to a phase, and stops at the summary */
  #go(step: number, phases: number, focus = true): void {
    const to = Math.max(0, Math.min(phases, step));
    if (to === phases) {
      this.#clock.pause(now());
      this.#stopTicking();
    } else this.#clock.go(to, now());
    this.#at = to;
    this.#keep();
    this.requestUpdate();
    if (focus) void this.updateComplete.then(() => this.querySelector<HTMLElement>('#it-step-h')?.focus());
  }

  #again(): void {
    this.#stopTicking();
    this.#clock.reset();
    const c = this.ctx;
    if (c) forgetRun(sessionStore(), c.person, c.tenant.id, this.#rid);
    this.#go(0, Number.MAX_SAFE_INTEGER);
  }

  #steps(phases: readonly Phase[]): TemplateResult {
    const n = phases.length;
    return html`<ol class="it-steps" aria-label=${this.t('inst.tdev.rh.stepsLabel')}>
      ${phases.map(
        (p, i) =>
          html`<li>
            <button
              type="button"
              class=${this.#clock.spent(i, now()) > 0 ? 'it-seen' : ''}
              aria-current=${i === this.#at ? 'step' : nothing}
              aria-label=${this.t('inst.tdev.rh.stepN', { n: i + 1, title: p.title })}
              @click=${() => {
                this.#go(i, n);
              }}
            >
              ${i + 1}
            </button>
          </li>`,
      )}
      <li>
        <button
          type="button"
          class="it-step-run"
          aria-current=${this.#at === n ? 'step' : nothing}
          aria-label=${this.t('inst.tdev.rh.yourRun')}
          @click=${() => {
            this.#go(n, n);
          }}
        >
          <span class="ia-ico" aria-hidden="true">${icon('check')}</span>
        </button>
      </li>
    </ol>`;
  }

  #clockView(p: Phase): TemplateResult {
    const spent = this.#clock.spent(this.#at, now());
    const over = spent > p.minutes * 60;
    return html`<div class="ia-row it-split it-timer">
      <span class="ia-row">
        <span class=${over ? 'it-clock it-over' : 'it-clock'} role="timer" aria-label=${this.t('inst.tdev.rh.clock')}
          >${clockText(spent)}</span
        >
        <span class="ia-muted">${this.t('inst.tdev.rh.planned', { n: p.minutes })}</span>
        ${over ? html`<span class="ia-pill it-tone-weak">${this.t('inst.tdev.rh.over', { n: Math.max(1, minutesOff(spent, p.minutes)) })}</span>` : nothing}
      </span>
      ${btn(
        this.#clock.running ? this.t('inst.tdev.rh.pause') : this.t('inst.tdev.rh.startClock'),
        this.#clock.running ? 'stop' : 'play',
        () => {
          this.#toggle();
        },
        { cls: 'it-clock-btn', pressed: this.#clock.running },
      )}
    </div>`;
  }

  #phase(plan: Plan, p: Phase): TemplateResult {
    const n = plan.phases.length;
    const outcomes = p.outcomes?.length ?? 0,
      items = p.items?.length ?? 0;
    return html`<section class="ia-card it-phase" aria-labelledby="it-step-h">
      <div class="ia-row it-split">
        <h2 id="it-step-h" tabindex="-1">${this.t('inst.tdev.rh.phaseTitle', { n: this.#at + 1, title: p.title })}</h2>
        <span class="ia-pill">${this.t('inst.tdev.minutes', { n: p.minutes })}</span>
      </div>
      ${this.#clockView(p)} ${p.text ? html`<p class="it-text">${p.text}</p>` : muted(this.t('inst.tdev.rh.noText'))}
      ${
        outcomes || items
          ? muted(
              [
                ...(items ? [this.t('inst.tdev.rh.items', { n: items })] : []),
                ...(outcomes ? [this.t('inst.tdev.rh.outcomes', { n: outcomes })] : []),
              ].join(' · '),
            )
          : nothing
      }
      ${row(
        btn(
          this.t('inst.tdev.back'),
          'prev',
          () => {
            this.#go(this.#at - 1, n);
          },
          { off: this.#at === 0 },
        ),
        btn(
          this.#at === n - 1 ? this.t('inst.tdev.rh.finish') : this.t('inst.tdev.rh.next'),
          'forward',
          () => {
            this.#go(this.#at + 1, n);
          },
          { main: true },
        ),
      )}
    </section>`;
  }

  #summary(plan: Plan): TemplateResult {
    const spent = this.#clock.all(now());
    const offs = plan.phases.map((p, i) => minutesOff(spent[i] ?? 0, p.minutes));
    const worst = offs.reduce((w, x, i) => (x > (offs[w] ?? 0) ? i : w), 0);
    const total = spent.reduce((a, b) => a + b, 0);
    return html`<section aria-labelledby="it-step-h">
      <h2 id="it-step-h" tabindex="-1">${this.t('inst.tdev.rh.yourRun')}</h2>
      ${
        total > 0
          ? html`<table class="it-table">
                <thead>
                  <tr>
                    <th scope="col">${this.t('inst.tdev.rh.col.phase')}</th>
                    <th scope="col">${this.t('inst.tdev.rh.col.planned')}</th>
                    <th scope="col">${this.t('inst.tdev.rh.col.you')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${plan.phases.map(
                    (p, i) =>
                      html`<tr>
                        <th scope="row">${p.title}</th>
                        <td data-label=${this.t('inst.tdev.rh.col.planned')}>${this.t('inst.tdev.minutes', { n: p.minutes })}</td>
                        <td data-label=${this.t('inst.tdev.rh.col.you')} class=${(offs[i] ?? 0) > 0 ? 'it-over' : ''}>
                          ${clockText(spent[i] ?? 0)}
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>
              ${muted(
                (offs[worst] ?? 0) > 0
                  ? this.t('inst.tdev.rh.ranOver', { title: plan.phases[worst]?.title ?? '', n: offs[worst] ?? 0 })
                  : this.t('inst.tdev.rh.inTime'),
              )}`
          : muted(this.t('inst.tdev.rh.notTimed'))
      }
      ${row(
        btn(this.t('inst.tdev.rh.again'), 'regenerate', () => {
          this.#again();
        }),
      )}
    </section>`;
  }

  #practice(c: InstContext, r: Rehearsal): TemplateResult {
    return html`<section aria-labelledby="it-prac-h">
      <h2 id="it-prac-h">${this.t('inst.tdev.rh.practise')}</h2>
      ${muted(this.t('inst.tdev.rh.practiseSub'))}
      <ul class="ia-list">
        ${r.scenarios.map(s => {
          const what = 'start:' + s.scenarioId;
          const open = s.simulationId ? c.href(runScreen(s.engine), { simulationId: s.simulationId }) : null;
          return html`<li class="ia-item" data-scenario=${s.scenarioId}>
            <span class="ia-row it-split"
              ><b>${s.title}</b>${
                s.status === 'completed' && s.total !== undefined
                  ? html`<span class="ia-pill it-tone-best">${this.score(s.total)}</span>`
                  : html`<span class="ia-pill">${this.t('inst.tdev.rh.status.' + s.status)}</span>`
              }</span
            >
            <span class="ia-muted">${this.t('inst.tdev.engine.' + s.engine)} · ${this.t('inst.tdev.minutes', { n: s.minutes })}</span>
            ${row(
              s.status === 'running' && open
                ? linkBtn(this.t('inst.tdev.continue'), 'forward', open, true)
                : s.status === 'completed' && open
                  ? linkBtn(this.t('inst.tdev.rh.see'), 'eye', open)
                  : btn(this.t('inst.tdev.start'), 'play', () => void this.startRun(c, s.scenarioId, { rehearsalId: r.id }), {
                      main: true,
                      off: !!this.busy,
                    }),
            )}
            ${this.failure(what)}
          </li>`;
        })}
      </ul>
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-rehearsal">
      ${this.show(
        this.#data,
        ({ r, plan, planError }) => {
          const n = plan?.phases.length ?? 0;
          const p = plan?.phases[this.#at];
          return html`${this.head(this.t('inst.tdev.rh.one'), r.title)}
          ${
            planError
              ? isSwitchedOff(planError)
                ? muted(this.t('inst.tdev.rh.planOff'))
                : instError(this.i18n, planError, () => void this.#data.reload())
              : nothing
          }
          ${
            plan && n
              ? html`${this.#steps(plan.phases)} ${p && this.#at < n ? this.#phase(plan, p) : this.#summary(plan)}`
              : plan
                ? muted(this.t('inst.tdev.rh.noPhases'))
                : nothing
          }
          ${!plan || this.#at === n ? this.#practice(c, r) : nothing}`;
        },
        this.t('inst.tdev.rh.one'),
      )}
    </section>`;
  }
}
