/**
 * Two small parts the study area adds to the frame around a subject: ⏱️ the focus sprint's clock next to the frame's ⋮
 * while it runs, and the Yes / Cancel question of a dialog (the engine's modal), as a promise.
 */
import { html, type TemplateResult } from 'lit';
import { NoemaElement } from '../../../ui/core/element.ts';

/** The minutes and seconds left (mm:ss). */
export const clockText = (ms: number): string =>
  `${String(Math.floor(ms / 60e3)).padStart(2, '0')}:${String(Math.floor(ms / 1e3) % 60).padStart(2, '0')}`;

/** ⏱️ The focus sprint's clock: a tap stops it. */
export class NoemaFocusClock extends NoemaElement {
  static override properties = { left: { attribute: false } };
  /** ms left; null: no sprint */
  declare left: number | null;
  constructor() {
    super();
    this.left = null;
  }
  protected override createRenderRoot(): HTMLElement {
    return this;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }
  override render(): TemplateResult {
    const left = this.left;
    return html`<button
      class=${'chip timer ns-focus' + (left !== null ? ' running' : '')}
      title=${this.t('top.focusTitle')}
      @click=${(): void => {
        this.emit('focus-toggle');
      }}
    >
      ${left === null ? '' : `⏱️ ${clockText(left)}`}
    </button>`;
  }
}

/** A question with Cancel and Yes; emits "answer" (detail: true on Yes). */
export class NoemaConfirmBox extends NoemaElement {
  static override properties = { text: { attribute: false } };
  declare text: string;
  constructor() {
    super();
    this.text = '';
  }
  protected override createRenderRoot(): HTMLElement {
    return this;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }
  override render(): TemplateResult {
    const done = (v: boolean): void => {
      this.emit('answer', v);
    };
    return html`<h3>${this.text}</h3>
      <div class="row" style="margin-top:18px;justify-content:flex-end">
        <button
          class="btn"
          @click=${(): void => {
            done(false);
          }}
        >
          ${this.t('engine.core.cancel')}</button
        ><button
          class="btn primary"
          @click=${(): void => {
            done(true);
          }}
        >
          ${this.t('engine.core.yes')}
        </button>
      </div>`;
  }
}
