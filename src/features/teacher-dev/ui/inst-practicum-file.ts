/**
 * #/inst/teaching/training/practicum/<simulationId>/<learnerId> — a virtual learner's file in a practicum (practicum@1,
 * docs/adr/098; UI-6), the owner's choice "A · Tabs": History (each week's plan, its minutes and the homework), Found out
 * (what the check-in questions revealed, and the questions not asked yet), Memory (each retention check of a unit two
 * weeks old; after the twelve weeks, every unit's recall at the end) and Results (the homework and the checks week by
 * week); the end of the practicum as a button once it is over. The view never shows a hidden fact before it is found, nor
 * a recall before the end (src/engines/teaching/practicum.ts).
 */
import { html, nothing, svg, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, type SimRun } from './inst-base.ts';
import { arrivals, planWords, type PracDebrief, type PracLearner, type PracView } from './inst-practicum.ts';
import { T6Screen, tabsOf } from './inst-t6sim-kit.ts';

export class TrainingPracticumLearner extends T6Screen {
  #data = new InstLoad(this, ctx =>
    ctx.ops.tdevGetSimulationView({ tenantId: ctx.tenant.id, simulationId: ctx.params['simulationId'] ?? '', locale: this.locale }),
  );
  #tab = 0;

  protected override get goneText(): string {
    return this.t('inst.tdev.err.runGone');
  }

  #history(v: PracView, l: PracLearner): TemplateResult {
    if (!l.log.length) return muted(this.t('inst.tdev.t6sim.file.noWeeks'));
    return html`<table class="it-table">
      <thead>
        <tr>
          <th scope="col">${this.t('inst.tdev.t6sim.file.col.week')}</th>
          <th scope="col">${this.t('inst.tdev.t6sim.file.col.plan')}</th>
          <th scope="col">${this.t('inst.tdev.t6sim.file.col.minutes')}</th>
          <th scope="col">${this.t('inst.tdev.t6sim.file.col.homework')}</th>
        </tr>
      </thead>
      <tbody>
        ${l.log.map(
          w =>
            html`<tr>
              <th scope="row">${this.t('inst.tdev.t6sim.prac.weekN', { n: w.week })}</th>
              <td data-label=${this.t('inst.tdev.t6sim.file.col.plan')}>${planWords(this.tr, w.plan, v.questions)}</td>
              <td data-label=${this.t('inst.tdev.t6sim.file.col.minutes')}>${this.t('inst.tdev.minutes', { n: w.load })}</td>
              <td data-label=${this.t('inst.tdev.t6sim.file.col.homework')}>${this.t('inst.tdev.practicum.homework.' + w.homework)}</td>
            </tr>`,
        )}
      </tbody>
    </table>`;
  }

  #found(v: PracView, l: PracLearner): TemplateResult {
    const asked = new Set(l.log.flatMap(w => (w.answer ? [w.answer.question] : [])));
    const notAsked = (v.questions ?? []).filter(q => !asked.has(q.number));
    const answers = l.log.flatMap(w => (w.answer ? [{ week: w.week, ...w.answer }] : []));
    return html`${
      l.found.length
        ? html`<ul class="ia-list">
            ${l.found.map(
              f =>
                html`<li class="ia-item">
                  <span class="ia-muted"
                    >${this.t('inst.tdev.practicum.hidden.' + f.kind)} · ${this.t('inst.tdev.t6sim.prac.foundAt', { n: f.week })}</span
                  >
                  <b>${f.text}</b>
                </li>`,
            )}
          </ul>`
        : muted(this.t('inst.tdev.t6sim.file.nothingFound'))
    }
    ${
      answers.length
        ? html`<h3>${this.t('inst.tdev.t6sim.file.answers')}</h3>
            <ul class="ia-list">
              ${answers.map(
                a =>
                  html`<li class="ia-item">
                    <span class="ia-muted"
                      >${this.t('inst.tdev.t6sim.prac.weekN', { n: a.week })} ·
                      ${v.questions?.find(q => q.number === a.question)?.text ?? ''}</span
                    >
                    <span>“${a.text}”</span>
                  </li>`,
              )}
            </ul>`
        : nothing
    }
    ${
      notAsked.length
        ? html`<p class="ia-muted">${this.t('inst.tdev.t6sim.file.notAsked')}</p>
            <ul class="t6-plain">
              ${notAsked.map(q => html`<li>${q.text}</li>`)}
            </ul>`
        : nothing
    }`;
  }

  /** the retention checks (a dot per week: up remembered, down forgot) and, at the end, every unit's recall */
  #memory(l: PracLearner, d: PracDebrief | undefined): TemplateResult {
    const checks = l.log.flatMap(w => (w.check ? [{ week: w.week, ...w.check }] : []));
    const end = d?.learners.find(x => x.id === l.id);
    const W = 300,
      H = 90,
      x = (w: number) => 20 + ((w - 1) / 11) * (W - 30);
    return html`${
      checks.length
        ? html`<svg
              class="t6-chart"
              viewBox=${`0 0 ${String(W)} ${String(H)}`}
              role="img"
              aria-label=${this.t('inst.tdev.t6sim.file.checksChart', {
                recalled: checks.filter(c => c.result === 'recalled').length,
                n: checks.length,
              })}
            >
              ${svg`<line x1="16" x2=${W - 6} y1="25" y2="25"></line><line x1="16" x2=${W - 6} y1="65" y2="65"></line>
            <text x="0" y="28">✓</text><text x="0" y="68">✗</text>
            ${[1, 4, 8, 12].map(w => svg`<text x=${x(w) - 4} y=${H - 4}>${this.t('inst.tdev.t6sim.prac.wShort', { n: w })}</text>`)}
            ${checks.map(c => svg`<circle class=${c.result === 'recalled' ? 't6-ok' : 't6-no'} cx=${x(c.week)} cy=${c.result === 'recalled' ? 25 : 65} r="4"></circle>`)}`}
            </svg>
            <ul class="t6-plain">
              ${checks.map(
                c =>
                  html`<li>
                    ${this.t('inst.tdev.t6sim.prac.weekN', { n: c.week })}:
                    ${this.t('inst.tdev.t6sim.prac.check', { week: c.unitWeek, result: this.t('inst.tdev.practicum.note.' + c.result) })}
                  </li>`,
              )}
            </ul>`
        : muted(this.t('inst.tdev.t6sim.file.noChecks'))
    }
    ${
      end
        ? html`<h3>${this.t('inst.tdev.t6sim.file.recallEnd')} ${this.tip(this.t('inst.tdev.t6sim.file.recallTip'))}</h3>
            <ul class="t6-plain">
              ${end.units.map(
                u =>
                  html`<li>
                    ${this.t('inst.tdev.t6sim.file.unit', { n: u.unit, week: u.week })}:
                    ${
                      u.misconception
                        ? this.t('inst.tdev.t6sim.file.unitWrong')
                        : this.t('inst.tdev.t6sim.file.recall', { pct: this.i18n.format.number(u.recall / 10_000, { style: 'percent' }) })
                    }
                  </li>`,
              )}
            </ul>`
        : nothing
    }`;
  }

  #results(v: PracView, l: PracLearner): TemplateResult {
    if (!l.log.length) return muted(this.t('inst.tdev.t6sim.file.noWeeks'));
    return html`<ul class="ia-list">
      ${l.log.map(
        w =>
          html`<li class="ia-item">
            <b>${this.t('inst.tdev.t6sim.prac.weekN', { n: w.week })}</b
            ><span class="ia-muted">${arrivals(this.tr, l, w).join(' · ')}</span>
          </li>`,
      )}
    </ul>`;
  }

  #file(c: InstContext, sim: SimRun, v: PracView, l: PracLearner): TemplateResult {
    const d = sim.debrief as unknown as PracDebrief | undefined;
    const names = [
      this.t('inst.tdev.t6sim.file.tab.history'),
      this.t('inst.tdev.t6sim.file.tab.found'),
      this.t('inst.tdev.t6sim.file.tab.memory'),
      this.t('inst.tdev.t6sim.file.tab.results'),
    ];
    const panels = [() => this.#history(v, l), () => this.#found(v, l), () => this.#memory(l, d), () => this.#results(v, l)];
    const k = Math.min(this.#tab, panels.length - 1);
    const done = sim.status === 'completed';
    return html`${this.head(l.name)}
      <p class="ia-muted">${l.history}</p>
      <p class="ia-muted">${this.t('inst.tdev.t6sim.file.lead', { week: v.week ?? v.step, of: v.weeks ?? 12, n: l.capacity })}</p>
      ${tabsOf(
        this,
        't6-file',
        l.name,
        names,
        k,
        i => {
          this.#tab = i;
          this.requestUpdate();
        },
        (panels[k] ?? panels[0])?.() ?? html``,
      )}
      ${row(
        done
          ? linkBtn(this.t('inst.tdev.t6sim.prac.end'), 'forward', c.href('training.practicum-run', { simulationId: sim.id }), true)
          : btn(this.t('inst.tdev.t6sim.prac.end'), 'forward', undefined, { off: true, cls: 't6-end-off' }),
        done ? nothing : linkBtn(this.t('inst.tdev.t6sim.file.back'), 'back', c.href('training.practicum-run', { simulationId: sim.id })),
      )}
      ${done ? nothing : muted(this.t('inst.tdev.t6sim.file.endLater'))}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-pfile">
      ${this.show(
        this.#data,
        sim => {
          const v = sim.view as unknown as PracView;
          const l = v.learners?.find(x => x.id === c.params['learnerId']);
          return l
            ? this.#file(c, sim, v, l)
            : html`${this.head(this.t('inst.tdev.t6sim.file.title'))}${this.errorState({ code: 'state.not_found' }, () => undefined)}`;
        },
        this.t('inst.tdev.t6sim.file.title'),
      )}
    </section>`;
  }
}
