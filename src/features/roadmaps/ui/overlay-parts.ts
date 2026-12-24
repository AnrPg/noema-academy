/**
 * The frame of the Roadmap screens on the classic pages (config.shell false), where a map or the library is a full-screen
 * overlay instead of a page of the frame: the bar above a map (← the Roadmaps, ➕ a step, 👥, ⚙️, ✕) and an overlay's
 * footer with its Close button. Light DOM (src/features/roadmaps/ui/css/curricula.css .cm-ovtop, src/ui/screens/shell/css/pickers.css .noema-ovfoot).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { I18n } from '../../../ports/i18n.ts';
import { LightElement } from '../../translation/ui/light.ts';

export interface MapBarCalls {
  /** a member of a shared Roadmap adds no steps and shares nothing */
  readonly member: boolean;
  library(): void;
  addStep(): void;
  share(): void;
  settings(): void;
  close(): void;
}

/** The bar above a map in an overlay. */
export class NoemaRoadmapOverlayBar extends LightElement {
  readonly #c: MapBarCalls;

  constructor(i18n: I18n, calls: MapBarCalls) {
    super(i18n);
    this.#c = calls;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  protected override render(): TemplateResult {
    const t = (k: string): string => this.t(k),
      c = this.#c;
    return html`<div class="row cm-ovtop">
      <button
        class="btn small ghost"
        @click=${(): void => {
          c.library();
        }}
      >
        ${(this.i18n.dir() === 'rtl' ? '→ ' : '← ') + t('roadmap.map.lib.title')}
      </button>
      <span class="grow"></span>
      ${
        c.member
          ? nothing
          : html`<button
                class="btn small cm-addstepbtn"
                title=${t('roadmap.map.ed.addTitle')}
                @click=${(): void => {
                  c.addStep();
                }}
              >
                ${'➕ ' + t('roadmap.map.map.step')}</button
              ><button
                class="btn small cm-sharetool"
                title=${t('roadmap.map.lib.shareTip')}
                aria-label=${t('roadmap.map.lib.shareTip')}
                @click=${(): void => {
                  c.share();
                }}
              >
                👥
              </button>`
      }
      <button
        class="btn small cm-settingsbtn"
        title=${t('roadmap.map.map.settingsTip')}
        aria-label=${t('roadmap.map.map.settingsTip')}
        @click=${(): void => {
          c.settings();
        }}
      >
        ⚙️
      </button>
      <button
        class="btn small"
        aria-label=${t('roadmap.map.close')}
        @click=${(): void => {
          c.close();
        }}
      >
        ✕
      </button>
    </div>`;
  }
}

/** An overlay's footer: its Close button. */
export class NoemaOverlayFoot extends LightElement {
  readonly #close: () => void;

  constructor(i18n: I18n, close: () => void) {
    super(i18n);
    this.#close = close;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  protected override render(): TemplateResult {
    return html`<div class="row noema-ovfoot">
      <button
        class="btn small"
        @click=${(): void => {
          this.#close();
        }}
      >
        ${this.t('roadmap.map.close')}
      </button>
    </div>`;
  }
}
