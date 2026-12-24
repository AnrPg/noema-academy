/**
 * The base of the class area's screens: the area's screen (kit.ts InstScreen) with the area's sheet and one way to run a
 * command — an idempotency key kept while the person retries the same action and forgotten on success, the button busy
 * meanwhile, the error in the interface language under the form (never the server's English).
 */
import type { nothing } from 'lit';
import { html, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, InstScreen } from '../../../ui/screens/inst/kit.ts';
import { CLASS_CSS } from './inst-css.ts';

/** a button of the area: a line icon and its words; `run` absent: it submits its form */
export const btn = (
  label: string,
  ic: IconName,
  run?: () => void,
  o: { readonly main?: boolean; readonly off?: boolean } = {},
): TemplateResult =>
  html`<button class=${o.main ? 'ia-btn ic-main' : 'ia-btn'} type=${run ? 'button' : 'submit'} ?disabled=${!!o.off} @click=${run}>
    ${icon(ic)}<span>${label}</span>
  </button>`;
/** a link that looks like a button */
export const linkBtn = (label: string, ic: IconName, href: string, main = false): TemplateResult =>
  html`<a class=${main ? 'ia-btn ic-main' : 'ia-btn'} href=${href}>${icon(ic)}<span>${label}</span></a>`;
/** a row of buttons (one under the other when they do not fit) */
export const row = (...items: unknown[]): TemplateResult => html`<div class="ia-actions">${items}</div>`;
/** a labelled field */
export const field = (label: string, control: TemplateResult): TemplateResult => html`<label class="ic-field">${label}${control}</label>`;
export const muted = (text: string): TemplateResult => html`<p class="ia-muted">${text}</p>`;
/** a section with its heading (and its ⓘ beside it, never inside it, when `tip` is given) */
export const part = (id: string, title: string, body: unknown, tip?: string): TemplateResult =>
  html`<section aria-labelledby=${id}>
    ${
      tip
        ? html`<div class="ia-row">
            <h2 id=${id}>${title}</h2>
            <noema-tip topic=${title}>${tip}</noema-tip>
          </div>`
        : html`<h2 id=${id}>${title}</h2>`
    }
    ${body}
  </section>`;

export class ClassScreen extends InstScreen {
  /** the screen's commands (kit.ts InstCommand: one key per action and input, one at a time, the error's words) */
  #cmd = new InstCommand(this);
  /** the command running now (its name) */
  protected get busy(): string {
    return this.#cmd.busy;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-class', CLASS_CSS);
  }

  /** a command named `what` with this input: `fn(key)` with its idempotency key; → its answer, or null when it failed */
  protected run<T>(
    what: string,
    input: unknown,
    fn: (idempotencyKey: string) => Promise<T>,
    explain?: (e: unknown) => string | null,
  ): Promise<T | null> {
    return this.#cmd.run(what, input, fn, explain);
  }

  /** a day in the interface language */
  protected day(iso: string): string {
    return this.i18n.format.date(iso, { dateStyle: 'medium' });
  }

  /** the error of the command `what`, announced */
  protected failure(what: string): TemplateResult | typeof nothing {
    return this.#cmd.failure(what);
  }

  /** a field's value of a form by its name */
  protected static field(form: HTMLFormElement, name: string): string {
    const el = form.elements.namedItem(name);
    return el && 'value' in el ? String((el as { value: unknown }).value).trim() : '';
  }
}

/** the rule of an input.constraint refusal (params.rule), else null */
export const ruleOf = (e: unknown): string | null => {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: { rule?: unknown } }) : {};
  return o.code === 'input.constraint' && typeof o.params?.rule === 'string' ? o.params.rule : null;
};
