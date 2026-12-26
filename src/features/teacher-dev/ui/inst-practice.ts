/**
 * #/inst/teaching/training/practice[?kind=dialogue|diagnosis] — the short scenarios there are (docs/adr/062): classroom
 * moments (dialogue@1) and virtual learners to diagnose (diagnosis@1), each with its minutes, the teacher's best and last
 * score and Start, or Continue for a run not yet over (tdev.get_rehearsal: `scenarios`, `progress`, `unfinished`).
 * The training home's tiles open it on one kind; the kind is a row of links (aria-current), never a moved control.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetRehearsalOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, runScreen, TrainScreen } from './inst-base.ts';

const KINDS = { dialogue: 'dialogue@1', diagnosis: 'diagnosis@1' } as const;
type Kind = keyof typeof KINDS;
const kindOf = (q: string | undefined): Kind | null => (q === 'dialogue' || q === 'diagnosis' ? q : null);

export class TrainingPractice extends TrainScreen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevGetRehearsal({ tenantId: ctx.tenant.id, locale: this.locale }));

  #kinds(c: InstContext, kind: Kind | null): TemplateResult {
    const link = (k: Kind | null, label: string) =>
      html`<a
        class="ia-pill it-kind"
        href=${c.href('training.practice', {}, k ? { kind: k } : {})}
        aria-current=${k === kind ? 'page' : nothing}
        >${label}</a
      >`;
    return html`<nav class="ia-row" aria-label=${this.t('inst.tdev.practice.kinds')}>
      ${link(null, this.t('inst.tdev.practice.all'))} ${link('dialogue', this.t('inst.tdev.engine.dialogue@1'))}
      ${link('diagnosis', this.t('inst.tdev.engine.diagnosis@1'))}
    </nav>`;
  }

  #item(c: InstContext, d: TdevGetRehearsalOutput, s: TdevGetRehearsalOutput['scenarios'][number]): TemplateResult {
    const p = d.progress.scenarios.find(x => x.scenarioId === s.id);
    const open = d.unfinished.find(u => u.scenarioId === s.id && !u.rehearsalId);
    const facts = [
      this.t('inst.tdev.minutes', { n: s.minutes }),
      ...(p?.best !== undefined ? [this.t('inst.tdev.practice.best', { score: this.score(p.best) })] : []),
      ...(p?.last !== undefined ? [this.t('inst.tdev.practice.last', { score: this.score(p.last) })] : []),
    ];
    return html`<li class="ia-item it-scenario" data-scenario=${s.id}>
      <span class="ia-row it-split"><b>${s.title}</b><span class="ia-pill">${this.t('inst.tdev.engine.' + s.engine)}</span></span>
      <span class="ia-muted">${s.summary}</span>
      <span class="ia-muted">${facts.join(' · ')}</span>
      ${row(
        open
          ? linkBtn(this.t('inst.tdev.continue'), 'forward', c.href(runScreen(open.engine), { simulationId: open.simulationId }), true)
          : nothing,
        btn(open ? this.t('inst.tdev.startAgain') : this.t('inst.tdev.start'), 'play', () => void this.startRun(c, s.id), {
          main: !open,
          off: !!this.busy,
        }),
      )}
      ${this.failure('start:' + s.id)}
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const kind = kindOf(c.query['kind']);
    return html`<section class="ia-page ia-training it-practice">
      ${this.head(this.t('inst.tdev.practice.title'))} ${this.#kinds(c, kind)}
      ${this.show(this.#data, d => {
        // only the kinds that have their screens: a virtual class and a practicum (docs/adr/098) wait for UI-6
        const shown: readonly string[] = Object.values(KINDS);
        const list = d.scenarios.filter(s => shown.includes(s.engine) && (!kind || s.engine === KINDS[kind]));
        return list.length
          ? html`<ul class="ia-list">
              ${list.map(s => this.#item(c, d, s))}
            </ul>`
          : muted(this.t('inst.tdev.practice.none'));
      })}
    </section>`;
  }
}
