/**
 * #/inst/teaching/training/suggestions — private training suggestions (docs/adr/063): patterns in the teacher's own
 * classes (the class picture as they may read it, groups under five learners held back) and in their own training,
 * worked out when asked (tdev.get_training_suggestions) and never stored, never shown to anyone else.
 *
 * The owner's layout (phase 3 choices, "A · Cards: seen, then try"): each card says the pattern in one line, led in by
 * "What we noticed" (a lead-in, not a pill: "seen" in the choice is what the app noticed, never a read status, S3-12), and
 * one training to try, with Start (a run of its first scenario) and Not now (hidden on this device for two weeks,
 * model.ts putOff); the ⓘ says where it comes from and that nobody else sees it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetTrainingSuggestionsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { btn, muted, row, TrainScreen } from './inst-base.ts';
import { deviceStore, laterCodes, LATER_DAYS, putOff } from './model.ts';

type Suggestion = TdevGetTrainingSuggestionsOutput['suggestions'][number];

/** a suggestion's pattern in words (inst.tdev.suggestion.<code>, counted by its classes) */
export const suggestionText = (t: (k: string, p?: Record<string, string | number>) => string, s: Suggestion): string =>
  t('inst.tdev.suggestion.' + s.code, { classes: s.classes, cells: s.cells });

export class TrainingSuggestions extends TrainScreen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevGetTrainingSuggestions({ tenantId: ctx.tenant.id, locale: this.locale }));

  #later(code: string): void {
    const c = this.ctx;
    if (!c) return;
    putOff(deviceStore(), c.person, c.tenant.id, code, Date.now());
    c.toast(this.t('inst.tdev.sug.hidden', { days: LATER_DAYS }));
    this.requestUpdate();
  }

  #card(s: Suggestion): TemplateResult {
    const c = this.ctx;
    const sc = s.scenarios[0];
    return html`<li class="ia-card it-sug" data-code=${s.code}>
      <span class="it-lead">${this.t('inst.tdev.sug.noticed')}</span>
      <b>${suggestionText(this.t.bind(this), s)}</b>
      ${sc ? muted(this.t('inst.tdev.sug.try', { title: sc.title })) : nothing}
      ${row(
        sc && c ? btn(this.t('inst.tdev.start'), 'play', () => void this.startRun(c, sc.id), { main: true, off: !!this.busy }) : nothing,
        btn(this.t('inst.tdev.sug.later'), 'close', () => {
          this.#later(s.code);
        }),
        instTip(this.t.bind(this), this.t('inst.tdev.sug.why')),
      )}
      ${sc ? this.failure('start:' + sc.id) : nothing}
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-suggestions">
      ${this.head(this.t('inst.tdev.sug.title'))}
      ${this.show(this.#data, d => {
        const later = laterCodes(deviceStore(), c.person, c.tenant.id, Date.now());
        const open = d.suggestions.filter(s => !later.has(s.code));
        return html`${
          open.length
            ? html`<ul class="ia-list">
                ${open.map(s => this.#card(s))}
              </ul>`
            : muted(this.t('inst.tdev.sug.none'))
        }
        ${muted(this.t('inst.tdev.sug.classes', { n: d.classes }))}`;
      })}
    </section>`;
  }
}
