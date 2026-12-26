/**
 * The pieces the phase-6 simulation screens share (UI-6, docs/adr/098 §The screens): a virtual class, a practicum and a
 * difficult conversation.
 *  · tabsOf — tabs with the keyboard of a tablist (arrows, Home, End), the panel below;
 *  · levelOf / levelText — a criterion of a run in words, never a number: where the run lies between the engine's
 *    reference plays of the same seed (UI-6's rule: training measures the teacher privately, in words);
 *  · seatNo — a virtual learner's number from their seat (s07 → 7).
 */
import type { MessageParams } from '../../../ports/i18n.ts';
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, instTip, type InstScreen } from '../../../ui/screens/inst/kit.ts';
import { TrainScreen } from './inst-base.ts';
import { T6SIM_CSS } from './inst-t6sim-css.ts';

type T = (k: string, p?: MessageParams) => string;

/** tabs: `names` and the panel of the one selected; `select` changes it (and moves the focus to the new tab) */
export function tabsOf(
  host: HTMLElement,
  id: string,
  label: string,
  names: readonly string[],
  selected: number,
  select: (i: number) => void,
  panel: TemplateResult,
): TemplateResult {
  const go = (i: number) => {
    const n = names.length;
    const k = ((i % n) + n) % n;
    select(k);
    void (host as unknown as InstScreen).updateComplete.then(() => host.querySelector<HTMLElement>(`#${id}-t${String(k)}`)?.focus());
  };
  const key = (e: KeyboardEvent) => {
    const map: Record<string, number> = {
      ArrowRight: selected + 1,
      ArrowLeft: selected - 1,
      Home: 0,
      End: names.length - 1,
    };
    const to = map[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };
  return html`<div class="t6-tabset">
    <div class="t6-tabs" role="tablist" aria-label=${label} @keydown=${key}>
      ${names.map(
        (n, i) =>
          html`<button
            type="button"
            role="tab"
            id=${`${id}-t${String(i)}`}
            aria-controls=${`${id}-p`}
            aria-selected=${String(i === selected)}
            tabindex=${i === selected ? '0' : '-1'}
            @click=${() => {
              select(i);
            }}
          >
            ${n}
          </button>`,
      )}
    </div>
    <div class="t6-panel" role="tabpanel" id=${`${id}-p`} aria-labelledby=${`${id}-t${String(selected)}`} tabindex="0">${panel}</div>
  </div>`;
}

/** a criterion's line of a run's debrief (src/engines/teaching/reference.ts `lines`) */
export interface CriterionLine {
  readonly id: string;
  readonly score: number;
}
/** where a run lies between the reference plays: near the weakest, between them, near the best */
export type Level = 'low' | 'mid' | 'high';
export const levelOf = (score: number): Level => (score < 3_334 ? 'low' : score < 6_667 ? 'mid' : 'high');

/** the run's criteria in words, each with its ⓘ; `tip` is the area's tooltip helper */
export function levelList(
  t: T,
  lines: readonly CriterionLine[],
  tip: (text: string) => TemplateResult,
  other?: readonly CriterionLine[],
): TemplateResult {
  return html`<ul class="t6-levels">
    ${lines.map(l => {
      const o = other?.find(x => x.id === l.id);
      return html`<li data-criterion=${l.id}>
        <span class="t6-crit">${t('inst.tdev.criterion.' + l.id)} ${tip(t('inst.tdev.t6sim.critTip.' + l.id))}</span>
        <span class="t6-level">
          ${dots(levelOf(l.score))}<span>${t('inst.tdev.t6sim.level.' + levelOf(l.score))}</span>
          ${
            o
              ? html`<span class="t6-arrow" aria-hidden="true">${icon('forward')}</span>${dots(levelOf(o.score))}<span
                    >${t('inst.tdev.t6sim.level.' + levelOf(o.score))}</span
                  >`
              : nothing
          }
        </span>
      </li>`;
    })}
  </ul>`;
}
const dots = (l: Level): TemplateResult => html`<span class=${'t6-dots t6-' + l} aria-hidden="true"><i></i><i></i><i></i></span>`;

/** a virtual learner's number from their seat: s07 → 7 */
export const seatNo = (seat: string): number => Number(seat.replace(/\D/g, '')) || 0;
/** a table's number from its id: t3 → 3 */
export const tableNo = seatNo;

/** a phase-6 simulation screen: the training screen with this sheet too, and the view it shows */
export class T6Screen extends TrainScreen {
  /** the screen's words, for the helpers that draw a part of it */
  readonly tr = (k: string, p?: MessageParams): string => this.t(k, p);
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-t6sim', T6SIM_CSS);
  }
  /** the run's ⓘ, in the area's tooltip */
  protected tip(text: string): TemplateResult {
    return instTip(this.t.bind(this), text);
  }
}
