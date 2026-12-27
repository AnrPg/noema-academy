/**
 * What the admin area's screens share (docs/handoff/ui2-screens.md): AdminScreen (an InstScreen that runs commands with
 * an idempotency key kept while the person retries the same action, and shows the last failure in their language), the
 * form's look (every rule under .ia-admin), a field with its label and ⓘ, and the tenant's members by name for a picker
 * (iam.list_members; never an id on screen).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { adoptInstCss, errorText, InstCommand, InstScreen } from '../../../ui/screens/inst/kit.ts';

export class AdminScreen extends InstScreen {
  /** one key per action and input, one command at a time, the failure's words (kit.ts InstCommand, R2-S3-05) */
  #cmd = new InstCommand(this);

  /** the action now running ('' none) */
  get busy(): string {
    return this.#cmd.busy;
  }

  /** the last failure (the error itself, e.g. to read its code); set by a screen that refuses before sending */
  get failure(): unknown {
    return this.#cmd.failed ? (this.#cmd.failed.error ?? this.#cmd.failed.text) : null;
  }
  set failure(e: unknown) {
    if (e === null || e === undefined) this.#cmd.clear();
    else this.#cmd.fail(this.#cmd.last, errorText(this.i18n, e), e);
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
    const r = await this.#cmd.attempt(name, input, run);
    return r.ok ? r.value : undefined;
  }

  /** the last command's failure, in the interface language (never the server's English); `of`: only that action's */
  protected failed(...of: readonly string[]): TemplateResult | typeof nothing {
    return this.#cmd.failure(...of);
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

export { peopleSelect, tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';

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
  .ia-admin details > summary h2 {
    font-size: 1.05rem;
  }
  .ia-admin .am-part[open] {
    gap: 10px;
  }
  .ia-admin .am-filter input[type='search'] {
    flex: 1 1 10em;
    min-width: 0;
    min-height: 44px;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-admin .am-filter select,
  .ia-admin .am-manage select {
    min-height: 44px;
    max-width: 100%;
  }
  .ia-admin .am-row {
    padding-block: 8px;
  }
  .ia-admin .am-manage > summary {
    min-height: 32px;
    color: var(--ia-ink2);
    font-size: 0.9rem;
  }
  .ia-admin .am-manage[open] {
    display: grid;
    gap: 8px;
  }
  /* the owner's chosen designs (phase 2 screens, B): rows with a value, a table that becomes cards, chips, a timeline */
  .ia-admin .ia-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .ia-admin .as-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }
  .ia-admin .as-kv {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .ia-admin .as-kv .ia-muted {
    font-size: 0.85rem;
  }
  .ia-admin .as-edit {
    min-height: 40px;
    padding: 4px 12px;
    border-color: transparent;
    background: none;
    color: var(--ia-acc);
  }
  .ia-admin .ia-ok {
    background: var(--ok-soft, #e7f4ec);
    color: var(--ok-text, #1d6b3a);
  }
  .ia-admin .ia-warn {
    background: var(--warn-soft, #fbf0dc);
    color: var(--warn-text, #7a4b00);
  }
  .ia-admin .ia-bad {
    background: var(--bad-soft, #fbe9e8);
    color: var(--bad-text, #a3251f);
  }
  .ia-admin .sy-attention {
    padding: 8px 12px;
    border-radius: 10px;
  }
  .ia-admin .ad-table {
    container-type: inline-size;
    min-width: 0;
  }
  .ia-admin .ad-table table {
    inline-size: 100%;
    border-collapse: collapse;
    font-size: 0.95rem;
  }
  .ia-admin .ad-table th,
  .ia-admin .ad-table td {
    padding: 8px 6px;
    border-block-end: 1px solid var(--ia-line);
    text-align: start;
    vertical-align: middle;
  }
  .ia-admin .ad-table thead th {
    color: var(--ia-ink2);
    font-weight: 500;
    font-size: 0.85rem;
  }
  .ia-admin .ad-table tbody th {
    font-weight: 500;
  }
  .ia-admin .ad-table td input {
    max-width: 110px;
    min-height: 40px;
  }
  .ia-admin .ad-mark svg.i {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: var(--ok-text, #1d6b3a);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    vertical-align: middle;
  }
  .ia-admin .ad-link {
    min-height: 40px;
    padding: 4px 0;
    border: 0;
    background: none;
    color: var(--ia-acc);
    font: inherit;
    font-weight: 500;
    text-align: start;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .ia-admin .ad-link:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  @container (max-width: 560px) {
    .ia-admin .ad-table thead {
      display: none;
    }
    .ia-admin .ad-table tr {
      display: grid;
      gap: 2px;
      padding: 8px 0;
      border-block-end: 1px solid var(--ia-line);
    }
    .ia-admin .ad-table td,
    .ia-admin .ad-table tbody th {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 2px 0;
      border: 0;
    }
    .ia-admin .ad-table td[data-label]::before {
      content: attr(data-label);
      color: var(--ia-ink2);
    }
  }
  .ia-admin .ad-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-admin .ad-chips .ia-btn {
    min-height: 40px;
    padding: 4px 12px;
    border-radius: 999px;
  }
  .ia-admin .ad-day {
    margin: 6px 0 0;
    font-size: 0.85rem;
    font-weight: 500;
    color: var(--ia-ink2);
  }
  .ia-admin .ad-when {
    color: var(--ia-ink2);
    font-variant-numeric: tabular-nums;
  }
  .ia-admin .ad-fold {
    display: grid;
    gap: 10px;
  }
  .ia-admin summary svg.i,
  .ia-admin .sy-attention > span > svg.i,
  .ia-admin .ia-pill svg.i {
    width: 16px;
    height: 16px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    vertical-align: -3px;
  }
  .ia-admin .ad-table th {
    background: none;
  }
  .ia-admin .ad-chain .ia-pill {
    white-space: nowrap;
  }
`;
