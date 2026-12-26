/**
 * What the screens of the area "comm" share (docs/adr/082, 088): the base CommScreen (the screen's commands with their
 * error beside the action, a button, a labelled field, the row of views a screen can be toggled between, the
 * institution's own words for its terms) and the area's own sheet (every rule under .ia-comm: pale, wrapping, nothing
 * wider than 320 px). Words only through the catalog i18n/inst-comm.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, InstScreen } from '../../../ui/screens/inst/kit.ts';
import { termWord } from '../../../ui/screens/inst/spaces.ts';

type IconName = Parameters<typeof icon>[0];

export class CommScreen extends InstScreen {
  protected cmd = new InstCommand(this);

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-comm', COMM_CSS);
  }

  protected get busy(): boolean {
    return !!this.cmd.busy;
  }

  /** runs a command once (one key while it is retried with the same input); a message on success */
  protected async act<T>(name: string, input: unknown, run: (key: string) => Promise<T>, done?: string): Promise<T | null> {
    const out = await this.cmd.run(name, input, run);
    if (out !== null && done) this.ctx?.toast(done);
    return out;
  }

  protected btn(
    label: string,
    run: () => unknown,
    o: { icon?: IconName; main?: boolean; off?: boolean; cls?: string; small?: boolean; label?: string } = {},
  ): TemplateResult {
    return html`<button
      type="button"
      class="ia-btn ${o.main ? 'cm-main' : ''} ${o.small ? 'cm-sm' : ''} ${o.cls ?? ''}"
      ?disabled=${this.busy || !!o.off}
      aria-label=${o.label ?? nothing}
      @click=${run}
    >
      ${o.icon ? icon(o.icon) : nothing}<span>${label}</span>
    </button>`;
  }

  /** a labelled field: `<label for>` + the control + an optional hint under it */
  protected field(id: string, label: string, control: TemplateResult, hint?: string): TemplateResult {
    return html`<div class="ia-field cm-f">
      <label for=${id}>${label}</label>${control}${hint ? html`<span class="ia-muted">${hint}</span>` : nothing}
    </div>`;
  }

  /** the row of views of a screen (aria-pressed buttons); a press goes to the same screen with ?view= */
  protected views(screen: string, views: readonly string[], now: string, label: (v: string) => string): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<div class="cm-views" role="group" aria-label=${this.t('inst.comm.views')}>
      ${views.map(
        v =>
          html`<button
            type="button"
            class="ia-btn cm-sm cm-view"
            data-view=${v}
            aria-pressed=${v === now ? 'true' : 'false'}
            @click=${() => {
              c.go(c.href(screen, c.params, { ...c.query, view: v }));
            }}
          >
            ${label(v)}
          </button>`,
      )}
    </div>`;
  }

  /** the institution's word for a term, lower case inside a sentence (German keeps its capital) */
  protected word(term: string): string {
    const c = this.ctx;
    const w = termWord(this.i18n, term, c?.tenant.kind ?? null, this.i18n.locale());
    return this.i18n.locale().startsWith('de') ? w : w.toLocaleLowerCase(this.i18n.locale());
  }

  /** the same word as a label or a column's heading: its first letter a capital */
  protected wordLabel(term: string): string {
    const w = this.word(term);
    return w.charAt(0).toLocaleUpperCase(this.i18n.locale()) + w.slice(1);
  }

  protected get terms(): Record<string, string> {
    return { classWord: this.word('class'), unitWord: this.word('unit'), learnerWord: this.word('learner') };
  }

  protected when(t: string | number): string {
    return this.i18n.format.date(t, { dateStyle: 'medium', timeStyle: 'short' });
  }

  protected get staff(): boolean {
    return !!this.ctx?.can('owner', 'admin', 'teacher', 'staff');
  }
}

/** a short line of muted text */
export const muted = (text: string): TemplateResult => html`<p class="ia-muted">${text}</p>`;

export const COMM_CSS = css`
  .ia-comm .cm-views,
  .ia-comm .cm-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
  .ia-comm .cm-sm {
    min-height: 36px;
    padding: 4px 10px;
    font-size: 0.9rem;
  }
  .ia-comm .ia-btn[aria-pressed='true'],
  .ia-comm .cm-main {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-comm .ia-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .ia-comm a.ia-btn {
    text-decoration: none;
  }
  .ia-comm .cm-f textarea,
  .ia-comm .cm-f input,
  .ia-comm .cm-f select {
    width: 100%;
    min-width: 0;
  }
  .ia-comm .cm-f textarea {
    min-height: 88px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-comm .cm-form {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .ia-comm .cm-two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 10px;
  }
  .ia-comm fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .ia-comm legend {
    padding: 0;
    margin-block-end: 4px;
  }
  .ia-comm .cm-chk {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    margin-inline-end: 12px;
  }
  .ia-comm .cm-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }
  .ia-comm .cm-note {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--ia-soft);
    color: var(--ia-ink);
  }
  .ia-comm .cm-note svg.i,
  .ia-comm .cm-ico svg.i {
    flex: none;
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ia-comm .cm-warn {
    border-color: var(--warn, #c98a00);
  }
  .ia-comm .cm-pill-ok {
    background: var(--ok-soft, #e6f4ea);
    color: var(--ok-text, #1e6b34);
  }
  .ia-comm .cm-pill-warn {
    background: var(--warn-soft, #fff4d6);
    color: var(--warn-text, #6b4a00);
  }
  .ia-comm .cm-bubbles {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-comm .cm-bub {
    justify-self: start;
    max-width: min(85%, 560px);
    padding: 8px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 14px;
    background: var(--ia-paper);
  }
  .ia-comm .cm-bub.cm-me {
    justify-self: end;
    border-color: transparent;
    background: var(--ia-soft);
  }
  .ia-comm .cm-bub time {
    display: block;
    color: var(--ia-ink2);
    font-size: 0.75rem;
  }
  .ia-comm .cm-week {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 112px), 1fr));
    gap: 6px;
    min-width: 0;
  }
  .ia-comm .cm-day {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
    padding: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
  }
  .ia-comm .cm-day.cm-today {
    border-color: var(--ia-acc);
  }
  .ia-comm .cm-slot {
    min-height: 36px;
    padding: 2px 6px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: none;
    color: var(--ia-ink);
    font: inherit;
    font-size: 0.85rem;
    text-align: start;
  }
  .ia-comm button.cm-slot {
    cursor: pointer;
  }
  .ia-comm .cm-slot.cm-open {
    border-color: var(--ia-acc);
    color: var(--ia-acc);
  }
  .ia-comm .cm-slot.cm-mine {
    border-color: transparent;
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-comm .cm-slot.cm-shut {
    color: var(--ia-ink2);
  }
  .ia-comm .cm-slot:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-comm .cm-sw {
    position: relative;
    flex: none;
    width: 46px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--ia-ink2);
    border-radius: 99px;
    background: var(--ia-paper);
    cursor: pointer;
  }
  .ia-comm .cm-sw::after {
    content: '';
    position: absolute;
    top: 3px;
    inset-inline-start: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--ia-ink2);
  }
  .ia-comm .cm-sw[aria-checked='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-comm .cm-sw[aria-checked='true']::after {
    background: var(--ia-acc);
    inset-inline-start: 21px;
  }
  .ia-comm .cm-sw:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-comm .cm-parts {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-comm .cm-parts > li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
    min-width: 0;
    padding: 8px 0;
    border-block-end: 1px solid var(--ia-line);
  }
  .ia-comm .cm-parts .cm-val {
    flex: 1 1 160px;
    min-width: 0;
  }
  .ia-comm .cm-card-head {
    display: grid;
    gap: 2px;
  }
  .ia-comm .cm-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-comm .cm-link {
    font-family: ui-monospace, monospace;
    font-size: 0.85rem;
  }
`;
