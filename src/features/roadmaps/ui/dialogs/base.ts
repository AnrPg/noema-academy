/**
 * The base of the Roadmap dialogs: a Roadmap element drawn in the light DOM inside an overlay of the older screens
 * (`.noema-overlay > .noema-ovbox`), so the page's sheets (src/features/roadmaps/ui/css/*.css: cg-*, cm-*) and the browser suites read
 * the classes they always read. Each dialog is opened by open.ts, which hands it `close` (the overlay's). The dialogs are
 * the lazy piece build/roadmap-dialogs.js on build/ui.js's Lit and kit: of src/ui they import only its shared core.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { MessageParams } from '../../../../ports/i18n.ts';
import { NoemaElement } from '../../../../ui/core/element.ts';
import { requestRoadmapsData, type RoadmapsData } from '../data.ts';
import type { DialogsPort } from './port.ts';

export type Part = TemplateResult | string | typeof nothing | null | undefined;

export abstract class RoadmapDialog extends NoemaElement {
  static override properties = { account: { type: String } };
  declare account: string;
  /** closes the overlay the dialog is in (set by the opener) */
  close: () => void = () => undefined;

  constructor() {
    super();
    this.account = '';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  #data: RoadmapsData | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.style.display) this.style.display = 'contents'; // (a part its dialog hides keeps display: none)
    this.#data = requestRoadmapsData(this);
  }

  /** The screens' data port (throws when the dialog is not in the app: a wiring mistake). */
  protected get data(): RoadmapsData {
    const d = this.#data ?? requestRoadmapsData(this);
    if (!d) throw new Error(`<${this.localName}> is not inside a Roadmaps data provider`);
    this.#data = d;
    return d;
  }

  protected get dlg(): DialogsPort {
    return this.data.dialogs;
  }

  /** the dialog's title and its line below; `name`: what the dialog is called for screen readers, when the title says something else */
  protected head(title: string, sub?: string | null, name?: string): TemplateResult {
    return html`<div class="noema-ovhead" data-dialog-name=${name ?? nothing}>
      <div>
        <h1>${title}</h1>
        ${sub ? html`<p class="muted">${sub}</p>` : nothing}
      </div>
    </div>`;
  }

  /** ⓘ more information, folded */
  protected tip(...body: Part[]): TemplateResult {
    const more = this.t('roadmap.map.moreInfo');
    return html`<details class="cg-tip">
      <summary title=${more} aria-label=${more}>i</summary>
      <div class="cg-tipbody">${body}</div>
    </details>`;
  }

  /** a message with **bold** parts (inside one sentence) */
  protected bold(key: string, params?: MessageParams): Part[] {
    return this.t(key, params)
      .split('**')
      .map((x, i) => (i % 2 ? html`<b>${x}</b>` : x))
      .filter(x => x !== '');
  }

  /** ← in left-to-right languages, → in right-to-left ones */
  protected get backArrow(): string {
    return this.uiDir === 'rtl' ? '→' : '←';
  }

  /** "← Roadmaps": the library */
  protected backToLibrary(before?: () => boolean): TemplateResult {
    return html`<button
      class="btn small ghost cg-back"
      @click=${() => {
        if (before && !before()) return;
        this.close();
        this.dlg.openLibrary();
      }}
    >
      ${this.backArrow + ' ' + this.t('roadmap.map.lib.title')}
    </button>`;
  }

  /** A button whose text is exactly `text` (no whitespace around it: code reads its textContent). */
  protected textButton(cls: string, text: string, onClick: () => void, label?: string): TemplateResult {
    return html`<button class=${cls} aria-label=${label ?? nothing} @click=${onClick}>${text}</button>`;
  }

  /** the footer's Close / Cancel */
  protected closeButton(key = 'roadmap.map.close'): TemplateResult {
    return html`<button
      class="btn small"
      @click=${() => {
        this.close();
      }}
    >
      ${this.t(key)}
    </button>`;
  }

  /** A Roadmap's language: its name in the interface language (English keeps the words it always had: "Greek (Ελληνικά)"). */
  protected langLabel(code: string): string {
    const loc = this.i18n.locale();
    if (loc !== 'en')
      try {
        return new Intl.DisplayNames([loc, 'en'], { type: 'language' }).of(code) ?? code;
      } catch {
        return code; // a code Intl does not know: shown as it is
      }
    return this.data.sources.languages()[code] ?? code;
  }

  /** A stored error (c.error, a step's pack.error) in the interface language: its code's words when it has one. */
  protected storedErr(info: unknown, text: unknown): string {
    const i = info && typeof info === 'object' && 'code' in info && (info as { code?: unknown }).code ? info : null;
    return this.i18n.err(i ? { ...i, message: text } : text);
  }

  protected toast(text: string, ms?: number): void {
    this.dlg.toast(text, ms);
  }

  /** the value of a form control of this dialog */
  protected field(selector: string): HTMLInputElement | null {
    return this.querySelector<HTMLInputElement>(selector);
  }
}

/** The menu of steps prepared ahead. */
export const aheadOptions = (
  t: (k: string, p?: MessageParams) => string,
  key: string,
  choices: readonly number[],
  selected: number,
): TemplateResult[] => choices.map(n => html`<option value=${String(n)} ?selected=${n === selected}>${t(key, { n })}</option>`);

/** A step's role as a pictograph. */
export const ICON: Readonly<Record<string, string>> = {
  foundation: '🧱',
  intro: '🚪',
  aspect: '🎯',
  subtopic: '🔹',
  related: '🔗',
  synthesis: '🏁',
  application: '🚀',
  goal: '🎯',
};
export const iconOf = (role: string | undefined): string => ICON[role ?? ''] ?? '•';
