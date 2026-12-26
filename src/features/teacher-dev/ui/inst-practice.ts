/**
 * #/inst/teaching/training/practice[?kind=dialogue|diagnosis|class|practicum|talk] — every scenario there is (docs/adr/062,
 * 098): classroom moments (dialogue@1), virtual learners to diagnose (diagnosis@1), a lesson with a virtual class
 * (classroom@1), a virtual practicum (practicum@1) and difficult conversations (the dialogues with a `partner`), each with
 * its minutes, how often it was done and Start, or Continue for a run not yet over (tdev.get_rehearsal: `scenarios`,
 * `progress`, `unfinished`); each opens on its own screen (inst-base.ts runScreen). No score of the teacher is shown
 * (UI-6: training measures the teacher privately, in words). The training home's tiles open it on one kind; the kind is a
 * row of links (aria-current), never a moved control.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetRehearsalOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, runScreen, TrainScreen } from './inst-base.ts';

type Card = TdevGetRehearsalOutput['scenarios'][number];
/** the kinds of the list, each a test of a scenario card (a conversation is a dialogue with a partner) */
const KINDS = {
  dialogue: (s: Card) => s.engine === 'dialogue@1' && !s.partner,
  diagnosis: (s: Card) => s.engine === 'diagnosis@1',
  class: (s: Card) => s.engine === 'classroom@1',
  practicum: (s: Card) => s.engine === 'practicum@1',
  talk: (s: Card) => !!s.partner,
} as const;
export type Kind = keyof typeof KINDS;
const kindOf = (q: string | undefined): Kind | null => (q && Object.hasOwn(KINDS, q) ? (q as Kind) : null);
/** the words of a card's kind */
export const kindLabel = (t: (k: string) => string, s: Pick<Card, 'engine' | 'partner'>): string =>
  s.partner ? t('inst.tdev.t6sim.talk.kind') : t('inst.tdev.engine.' + s.engine);

export class TrainingPractice extends TrainScreen {
  /** a list of one kind only (the class and practicum screens, UI-6): no row of kinds, its own heading */
  protected get only(): { readonly kind: Kind; readonly title: string; readonly sub?: string } | null {
    return null;
  }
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
      ${link('diagnosis', this.t('inst.tdev.engine.diagnosis@1'))} ${link('class', this.t('inst.tdev.engine.classroom@1'))}
      ${link('practicum', this.t('inst.tdev.engine.practicum@1'))} ${link('talk', this.t('inst.tdev.t6sim.talk.kind'))}
    </nav>`;
  }

  #item(c: InstContext, d: TdevGetRehearsalOutput, s: Card): TemplateResult {
    const p = d.progress.scenarios.find(x => x.scenarioId === s.id);
    const open = d.unfinished.find(u => u.scenarioId === s.id && !u.rehearsalId);
    const screen = runScreen(s.engine, s.partner);
    const facts = [
      this.t('inst.tdev.minutes', { n: s.minutes }),
      ...(p?.completed ? [this.t('inst.tdev.t6sim.done', { n: p.completed })] : []),
    ];
    return html`<li class="ia-item it-scenario" data-scenario=${s.id}>
      <span class="ia-row it-split"><b>${s.title}</b><span class="ia-pill">${kindLabel(this.t.bind(this), s)}</span></span>
      <span class="ia-muted">${s.summary}</span>
      <span class="ia-muted">${facts.join(' · ')}</span>
      ${row(
        open ? linkBtn(this.t('inst.tdev.continue'), 'forward', c.href(screen, { simulationId: open.simulationId }), true) : nothing,
        btn(open ? this.t('inst.tdev.startAgain') : this.t('inst.tdev.start'), 'play', () => void this.startRun(c, s.id, {}, screen), {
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
    const only = this.only;
    const kind = only ? only.kind : kindOf(c.query['kind']);
    return html`<section class="ia-page ia-training it-practice">
      ${only ? this.head(only.title, only.sub) : html`${this.head(this.t('inst.tdev.practice.title'))} ${this.#kinds(c, kind)}`}
      ${this.show(this.#data, d => {
        const list = d.scenarios.filter(s => !kind || KINDS[kind](s));
        return list.length
          ? html`<ul class="ia-list">
              ${list.map(s => this.#item(c, d, s))}
            </ul>`
          : muted(this.t('inst.tdev.practice.none'));
      })}
    </section>`;
  }
}
