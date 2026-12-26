/**
 * The pieces the phase-6 simulation screens share (UI-6, docs/adr/098 §The screens): a virtual class, a practicum and a
 * difficult conversation.
 *  · viewSwitch — the small segmented "View" control of a screen with switchable views (the owner's choice first); the
 *    first view is the address's `view` (so a link may open one), else the screen's default; switching changes no
 *    address and nothing is kept on the device (no training screen remembers a view);
 *  · tabsOf — tabs with the keyboard of a tablist (arrows, Home, End), the panel below;
 *  · levelOf / levelText — a criterion of a run in words, never a number: where the run lies between the engine's
 *    reference plays of the same seed (UI-6's rule: training measures the teacher privately, in words);
 *  · TermNames — the catalogue's names of the terms a debrief cites (pedagogy.get_term, read once each), as links to
 *    the catalogue's term; until a name is read (or when the catalogue has none) the id's words stand in;
 *  · seatNo — a virtual learner's number from their seat (s07 → 7).
 */
import type { MessageParams } from '../../../ports/i18n.ts';
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { adoptInstCss, instTip, type InstScreen } from '../../../ui/screens/inst/kit.ts';
import { TrainScreen } from './inst-base.ts';
import { T6SIM_CSS } from './inst-t6sim-css.ts';

type T = (k: string, p?: MessageParams) => string;

/** the view asked for in the address, when it is one of `views`; else `fallback` */
export const viewOf = <V extends string>(c: InstContext, views: readonly V[], fallback: V): V => {
  const q = c.query['view'];
  return q !== undefined && (views as readonly string[]).includes(q) ? (q as V) : fallback;
};

/** the "View" control: one button per view, the current pressed; `pick` shows another */
export const viewSwitch = <V extends string>(
  t: T,
  views: readonly { readonly id: V; readonly label: string }[],
  current: V,
  pick: (v: V) => void,
): TemplateResult =>
  html`<div class="t6-views" role="group" aria-label=${t('inst.tdev.t6sim.view')}>
    <span class="ia-muted" aria-hidden="true">${t('inst.tdev.t6sim.view')}</span>
    ${views.map(
      v =>
        html`<button
          type="button"
          class="t6-view"
          aria-pressed=${String(v.id === current)}
          data-view=${v.id}
          @click=${() => {
            pick(v.id);
          }}
        >
          ${v.label}
        </button>`,
    )}
  </div>`;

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

/** the words of a catalogue term's id, while its name is not read (error-analysis → error analysis) */
const idWords = (id: string): string => id.replace(/-/g, ' ');

/** the names of the catalogue's terms a screen cites, read once each (pedagogy.get_term) */
export class TermNames {
  #names = new Map<string, string>();
  #asked = new Set<string>();
  #host: InstScreen;
  constructor(host: InstScreen) {
    this.#host = host;
  }
  /** reads the names not read yet, in the interface's language */
  load(c: InstContext, ids: readonly string[], locale: string): void {
    const todo = [...new Set(ids)].filter(id => !this.#asked.has(id));
    if (!todo.length) return;
    for (const id of todo) this.#asked.add(id);
    void Promise.all(
      todo.map(id =>
        c.ops.pedagogyGetTerm({ term: id }).then(
          r => {
            const n = r.term.name as Readonly<Record<string, string | undefined>>;
            this.#names.set(id, n[locale] ?? n['en'] ?? idWords(id));
          },
          () => undefined,
        ),
      ),
    ).then(() => {
      this.#host.requestUpdate();
    });
  }
  name(id: string): string {
    return this.#names.get(id) ?? idWords(id);
  }
  /** the terms as links to the catalogue */
  links(c: InstContext, ids: readonly string[]): TemplateResult | typeof nothing {
    if (!ids.length) return nothing;
    return html`<span class="t6-terms"
      >${[...new Set(ids)].map(id => html`<a href=${c.href('catalog.term', { term: id })} class="t6-term">${this.name(id)}</a>`)}</span
    >`;
  }
}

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
  #view: string | null = null;
  /** the view shown: the one picked, else the address's, else `fallback` */
  protected viewIn<V extends string>(c: InstContext, views: readonly V[], fallback: V): V {
    return this.#view !== null && (views as readonly string[]).includes(this.#view) ? (this.#view as V) : viewOf(c, views, fallback);
  }
  protected pickView(v: string): void {
    this.#view = v;
    this.requestUpdate();
  }
  /** the run's ⓘ, in the area's tooltip */
  protected tip(text: string): TemplateResult {
    return instTip(this.t.bind(this), text);
  }
}
