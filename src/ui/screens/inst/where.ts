/**
 * #/spaces — "Where to?" (docs/adr/073, choice C: ask each time): at a start on #/ with two spaces or more, one card per
 * space (My learning first, then each institution with its kind of space and the person's role) and "Remember my
 * choice". A card opens its space; with the box ticked, that space opens at every start until "Ask at start" in the
 * switcher's menu clears it.
 */
import { css, html, type TemplateResult } from 'lit';
import { icon } from '../../kit/icons.ts';
import type { IconName } from '../../kit/icons.ts';
import { adoptInstCss, INST_CSS, InstScreen } from './kit.ts';

/** a space on the page: its key (`learn` or an institution's id), its name and what it is for the person */
export interface WhereSpace {
  readonly key: string;
  readonly name: string;
  readonly sub: string;
  readonly icon: IconName;
}

const WHERE_CSS = css`
  .ia-where {
    display: grid;
    gap: 14px;
    max-width: 640px;
    margin-inline: auto;
  }
  .ia-where ul {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-where .ia-space {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 56px;
    padding: 12px 14px;
    border: 1px solid var(--line, #ebe7dd);
    border-radius: 14px;
    background: var(--paper, #ffffff);
    color: var(--ink, #1f2330);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .ia-where .ia-space:hover {
    border-color: var(--acc-text, #4b2fc4);
  }
  .ia-where .ia-space:focus-visible {
    outline: 2px solid var(--acc-text, #4b2fc4);
    outline-offset: 2px;
  }
  .ia-where .ia-space span.ia-sp-ico {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--acc-soft, #efebff);
    color: var(--acc-text, #4b2fc4);
  }
  .ia-where .ia-space svg.i {
    width: 22px;
    height: 22px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: var(--cap, round);
    stroke-linejoin: round;
  }
  .ia-where .ia-space b,
  .ia-where .ia-space small {
    display: block;
    overflow-wrap: anywhere;
  }
  .ia-where .ia-space small {
    color: var(--ink2, #5b6172);
  }
  .ia-where label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
`;

export class NoemaInstWhere extends InstScreen {
  static override properties = { ...InstScreen.properties, spaces: { attribute: false }, pick: { attribute: false } };
  declare spaces: readonly WhereSpace[];
  /** opens a space; `remember`: open it at every start */
  declare pick: ((key: string, remember: boolean) => void) | null;
  #remember = false;

  constructor() {
    super();
    this.spaces = [];
    this.pick = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-where', INST_CSS, WHERE_CSS);
  }

  override render(): TemplateResult {
    return html`<section class="ia-page ia-where">
      <h1 tabindex="-1">${this.t('inst.space.where.title')}</h1>
      <p class="ia-muted">${this.t('inst.space.where.lead')}</p>
      <ul>
        ${this.spaces.map(
          s =>
            html`<li>
              <button type="button" class="ia-space" data-space=${s.key} @click=${() => this.pick?.(s.key, this.#remember)}>
                <span class="ia-sp-ico" aria-hidden="true">${icon(s.icon)}</span><span><b>${s.name}</b><small>${s.sub}</small></span>
              </button>
            </li>`,
        )}
      </ul>
      <label
        ><input
          type="checkbox"
          class="ia-remember"
          @change=${(e: Event) => {
            this.#remember = (e.target as HTMLInputElement).checked;
          }}
        />${this.t('inst.space.where.remember')}</label
      >
    </section>`;
  }
}
