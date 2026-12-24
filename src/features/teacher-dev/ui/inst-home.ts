/**
 * #/inst/teaching/training — the teacher's own training (docs/adr/062, 063), private: nobody else sees it.
 *
 * The owner's layout (phase 3 choices, "A · Tiles and Continue"): Continue where you left off (a rehearsal's timed run
 * kept on this device and not finished, model.ts readRun, then the latest run not yet over, tdev.get_rehearsal
 * `unfinished`); four counts as tiles — rehearsals, simulations done, diagnoses done and the
 * diagnostic accuracy (tdev.get_diagnostic_profile) — each opening its list; the suggestions for you below
 * (tdev.get_training_suggestions, the first two, those put off "Not now" left out).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetRehearsalOutput, TdevGetTrainingSuggestionsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { muted, runScreen, TrainScreen } from './inst-base.ts';
import { clockText, deviceStore, laterCodes, outOfTen, readRun, runOpen, sessionStore } from './model.ts';
import { suggestionText } from './inst-suggestions.ts';

const SHOWN = 2;

export class TrainingHome extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, locale: this.locale };
    const [training, profile, suggestions] = await Promise.all([
      ctx.ops.tdevGetRehearsal(q),
      ctx.ops.tdevGetDiagnosticProfile({ tenantId: ctx.tenant.id }),
      ctx.ops.tdevGetTrainingSuggestions(q),
    ]);
    return { training, profile, suggestions };
  });

  #tile(value: string, words: string, href: string, cls: string): TemplateResult {
    return html`<li>
      <a class="it-tile ${cls}" href=${href}><b>${value}</b><span>${words}</span></a>
    </li>`;
  }

  #continue(c: InstContext, t: TdevGetRehearsalOutput): TemplateResult | typeof nothing {
    // a rehearsal timed on this device and left before its end (the latest rehearsals first)
    const store = sessionStore();
    const timed = (t.rehearsals ?? []).flatMap(r => {
      const n = readRun(store, c.person, c.tenant.id, r.id);
      return runOpen(n) ? [{ r, n }] : [];
    })[0];
    if (timed) {
      const spent =
        timed.n.clock.spent.reduce((a, b) => a + b, 0) + (timed.n.clock.since !== null ? (Date.now() - timed.n.clock.since) / 1000 : 0);
      return html`<a class="ia-item it-cont it-cont-rh" href=${c.href('training.rehearsal', { rehearsalId: timed.r.id })}>
        <span class="ia-muted">${this.t('inst.tdev.home.continue')}</span>
        <b>${timed.r.title}</b>
        <span class="ia-muted"
          >${this.t('inst.tdev.rh.one')} · ${this.t('inst.tdev.home.atPhase', { n: timed.n.step + 1, of: timed.n.phases })} ·
          ${clockText(spent)}</span
        >
      </a>`;
    }
    const u = t.unfinished[0];
    if (!u) return nothing;
    return html`<a class="ia-item it-cont" href=${c.href(runScreen(u.engine), { simulationId: u.simulationId })}>
      <span class="ia-muted">${this.t('inst.tdev.home.continue')}</span>
      <b>${u.title}</b>
      <span class="ia-muted">${this.t('inst.tdev.engine.' + u.engine)} · ${this.t('inst.tdev.home.steps', { n: u.step })}</span>
    </a>`;
  }

  #suggestions(c: InstContext, s: TdevGetTrainingSuggestionsOutput): TemplateResult {
    const later = laterCodes(deviceStore(), c.person, c.tenant.id, Date.now());
    const open = s.suggestions.filter(x => !later.has(x.code));
    return html`<section aria-labelledby="it-home-sug">
      <div class="ia-row it-split">
        <h2 id="it-home-sug">${this.t('inst.tdev.home.suggested', { n: open.length })}</h2>
        ${open.length ? html`<a href=${c.href('training.suggestions')}>${this.t('inst.tdev.home.allSuggestions')}</a>` : nothing}
      </div>
      ${
        open.length
          ? html`<ul class="ia-list">
              ${open.slice(0, SHOWN).map(x => {
                const sc = x.scenarios[0];
                return html`<li>
                  <a class="ia-item" href=${c.href('training.suggestions')}>
                    <b>${suggestionText(this.t.bind(this), x)}</b>
                    ${sc ? html`<span class="ia-muted">${this.t('inst.tdev.sug.try', { title: sc.title })}</span>` : nothing}
                  </a>
                </li>`;
              })}
            </ul>`
          : muted(this.t('inst.tdev.home.noSuggestions'))
      }
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-home">
      ${this.head(this.t('inst.tdev.home.title'))}
      ${this.show(this.#data, ({ training, profile, suggestions }) => {
        const n = (x: number): string => this.i18n.format.number(x);
        const runs = (engine: string): number =>
          training.progress.scenarios
            .filter(p => training.scenarios.find(s => s.id === p.scenarioId)?.engine === engine)
            .reduce((a, p) => a + p.completed, 0);
        const accuracy = profile.criteria.find(x => x.criterion === 'accuracy')?.mean;
        return html`${this.#continue(c, training)}
          <ul class="it-tiles">
            ${this.#tile(n(training.progress.rehearsals), this.t('inst.tdev.home.tile.rehearsals', { n: training.progress.rehearsals }), c.href('training.rehearse'), 'it-t-rh')}
            ${this.#tile(n(runs('dialogue@1')), this.t('inst.tdev.home.tile.simulations', { n: runs('dialogue@1') }), c.href('training.practice', {}, { kind: 'dialogue' }), 'it-t-sim')}
            ${this.#tile(n(profile.diagnoses), this.t('inst.tdev.home.tile.diagnoses', { n: profile.diagnoses }), c.href('training.practice', {}, { kind: 'diagnosis' }), 'it-t-diag')}
            ${this.#tile(
              accuracy === undefined ? '–' : this.i18n.format.number(outOfTen(accuracy), { maximumFractionDigits: 1 }),
              this.t('inst.tdev.home.tile.accuracy'),
              c.href('training.profile'),
              'it-t-acc',
            )}
          </ul>
          ${this.#suggestions(c, suggestions)}`;
      })}
    </section>`;
  }
}
