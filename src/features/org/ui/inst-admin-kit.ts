/**
 * What the admin area's screens share (docs/handoff/ui2-screens.md): AdminScreen (an InstScreen that runs commands with
 * an idempotency key kept while the person retries the same action, and shows the last failure in their language), the
 * form's look (every rule under .ia-admin), a field with its label and ⓘ, and the people of the tenant's classes for a
 * picker (ids only: the server gives no names here).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { adoptInstCss, errorText, InstScreen } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';

export class AdminScreen extends InstScreen {
  static override properties = { ...InstScreen.properties, busy: { state: true }, failure: { state: true } };
  /** the action now running ('' none) */
  declare busy: string;
  declare failure: unknown;
  #keys = new Map<string, string>();

  constructor() {
    super();
    this.busy = '';
    this.failure = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-admin', ADMIN_CSS);
  }

  /**
   * Runs a command once at a time: the same action with the same input keeps its idempotency key until it succeeds, so a
   * retry after a lost answer never runs it twice. → its answer, or undefined (the failure is shown by failed()).
   */
  protected async act<T>(name: string, input: unknown, run: (key: string) => Promise<T>): Promise<T | undefined> {
    if (this.busy) return undefined;
    const id = name + '\u001f' + JSON.stringify(input);
    let key = this.#keys.get(id);
    if (!key) this.#keys.set(id, (key = crypto.randomUUID()));
    this.busy = name;
    this.failure = null;
    try {
      const v = await run(key);
      this.#keys.delete(id);
      return v;
    } catch (e) {
      this.failure = e;
      return undefined;
    } finally {
      this.busy = '';
    }
  }

  /** the last command's failure, in the interface language (never the server's English) */
  protected failed(): TemplateResult | typeof nothing {
    return this.failure ? html`<p class="ia-admin-err" role="alert">${errorText(this.i18n, this.failure)}</p>` : nothing;
  }

  protected toast(key: string, params?: Record<string, string | number>): void {
    this.ctx?.toast(this.t(key, params));
  }
}

/** a labelled control, with an optional ⓘ beside the label */
export const field = (id: string, label: string, control: TemplateResult, tip?: string): TemplateResult =>
  html`<div class="ia-field">
    <span class="ia-row"><label for=${id}>${label}</label>${tip ? html`<noema-tip topic=${label}>${tip}</noema-tip>` : nothing}</span
    >${control}
  </div>`;

/** a form's values by name (text, trimmed) */
export const formValues = (e: Event): Record<string, string> => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const out: Record<string, string> = {};
  new FormData(f).forEach((v, k) => {
    if (typeof v === 'string') out[k] = out[k] !== undefined ? out[k] + '\n' + v.trim() : v.trim();
  });
  return out;
};

/** the people of the tenant's classes (ids, by role), for a picker; [] where the person may not read them */
export async function classPeople(ctx: InstContext): Promise<readonly { readonly id: string; readonly role: string }[]> {
  try {
    const { spaces } = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id });
    const seen = new Map<string, string>();
    for (const s of spaces.slice(0, 20)) {
      const g = await ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId: s.id });
      for (const m of g.members) if (!seen.has(m.personId)) seen.set(m.personId, m.role);
    }
    return [...seen].map(([id, role]) => ({ id, role }));
  } catch {
    return [];
  }
}

/** a datalist of people ids (for an <input list=…>) */
export const peopleList = (id: string, people: readonly { readonly id: string }[]): TemplateResult =>
  html`<datalist id=${id}>${people.map(p => html`<option value=${p.id}></option>`)}</datalist>`;

/** a date (and time) in the interface language */
export const when = (i: { format: { date(d: string, o?: Intl.DateTimeFormatOptions): string } }, at: string): string =>
  i.format.date(at, { dateStyle: 'medium', timeStyle: 'short' });

export const ADMIN_CSS = css`
  .ia-admin form,
  .ia-admin .ia-form {
    display: grid;
    gap: 10px;
  }
  .ia-admin .ia-field {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-admin .ia-field label {
    font-size: 0.9rem;
    color: var(--ia-ink2);
  }
  .ia-admin input:not([type='checkbox']),
  .ia-admin select,
  .ia-admin textarea {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-admin textarea {
    min-height: 88px;
    resize: vertical;
  }
  .ia-admin input:focus-visible,
  .ia-admin select:focus-visible,
  .ia-admin textarea:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 1px;
  }
  .ia-admin .ia-check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  .ia-admin .ia-check input {
    width: 20px;
    height: 20px;
    margin: 0;
  }
  .ia-admin .ia-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 10px;
  }
  .ia-admin .ia-btn[aria-pressed='true'],
  .ia-admin .ia-btn.ia-main {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-admin .ia-btn[disabled] {
    opacity: 0.6;
    cursor: default;
  }
  .ia-admin .ia-admin-err {
    color: var(--danger, #a3262a);
  }
  .ia-admin code {
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .ia-admin .ia-done {
    color: var(--ok-text, #1d6b3a);
  }
  .ia-admin .ia-step[aria-current='step'] {
    border-color: var(--ia-acc);
  }
  .ia-admin details > summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
`;
