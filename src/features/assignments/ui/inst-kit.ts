/**
 * What the screens of the area "assign" share (docs/adr/035–041, docs/handoff/ui2-screens.md): the base AsgScreen (one
 * idempotency key per action while the person retries it, the action's error beside it), the area's own sheet (every rule
 * under .ia-asg), fields with a label and an optional ⓘ, the phase and status pills, the rubric's choices (grading and
 * peer review) and the read-only view of a grade or a review. Words only through the catalog i18n/inst-assign.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, InstScreen } from '../../../ui/screens/inst/kit.ts';
import type { AssignGetRubricOutput, AssignGetDueForOutput } from '../../../contracts/generated/ops-sdk.ts';

export type Rubric = AssignGetRubricOutput;
export type Assignment = AssignGetDueForOutput['assignments'][number];
export type Choice = { readonly criterion: string; readonly level: string; readonly comment?: string };
export type ShownChoice = Choice & { readonly title?: string; readonly label?: string; readonly points?: number };

const code = (e: unknown): string => {
  const c = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof c === 'string' ? c : '';
};
/** a read that may find nothing (no rubric yet, nothing handed in, not graded): null instead of an error */
export async function maybe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (code(e) === 'state.not_found') return null;
    throw e;
  }
}
/** the rule of an input.constraint refusal (params.rule), else null */
export const ruleOf = (e: unknown): string | null => {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: { rule?: unknown } }) : {};
  return o.code === 'input.constraint' && typeof o.params?.rule === 'string' ? o.params.rule : null;
};
/** no answer from the server (offline, a gateway down) */
export const unreachable = (e: unknown): boolean => ['dependency.unavailable', 'rate.limited'].includes(code(e));

/** a datetime-local value (the device's own time zone) ↔ an ISO time */
export const toIso = (local: string): string => new Date(local).toISOString();
export const localIn = (t: number): string => {
  const d = new Date(t),
    p = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export class AsgScreen extends InstScreen {
  /** the screen's commands (kit.ts InstCommand: one key per action and input, one at a time, the error's words) */
  #cmd = new InstCommand(this);
  #own = '';
  /** the action running now ('' none): a command, or work of the screen's own (`hold`) */
  protected get busy(): string {
    return this.#cmd.busy || this.#own;
  }

  /** marks work of the screen's own as running ('' when it ends) */
  protected hold(name: string): void {
    this.#own = name;
    this.requestUpdate();
  }

  /** shows an error beside an action without a command */
  protected fail(name: string, text: string): void {
    this.#cmd.failed = { what: name, text };
    this.requestUpdate();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-assign', ASG_CSS);
  }

  /** drops what the person typed for another address (kept for the screens that call it; the area makes a new element) */
  protected fresh(): void {
    this.#cmd.failed = null;
  }

  /**
   * runs a command once: the same key while it is retried with the same `input` (what the action sends), a message on
   * success, the error beside the action
   */
  protected async act<T>(name: string, run: (key: string) => Promise<T>, done?: string, input?: unknown): Promise<T | undefined> {
    const out = await this.#cmd.run(name, input, run);
    if (out === null) return undefined;
    if (done) this.ctx?.toast(this.t(done));
    return out;
  }

  /** the error of this action, if it failed last */
  protected errOf(name: string): TemplateResult | typeof nothing {
    return this.#cmd.failure(name);
  }

  protected btn(
    name: string,
    label: string,
    run: () => unknown,
    o: { icon?: Parameters<typeof icon>[0]; main?: boolean; off?: boolean } = {},
  ): TemplateResult {
    return html`<button
      type="button"
      class="ia-btn ${o.main ? 'asg-main' : ''}"
      ?disabled=${!!this.busy || !!o.off}
      aria-busy=${this.busy === name ? 'true' : 'false'}
      @click=${run}
    >
      ${o.icon ? icon(o.icon) : nothing}<span>${label}</span>
    </button>`;
  }

  /** a labelled field: `<label for>` + the control + an optional ⓘ */
  protected field(id: string, label: string, control: TemplateResult, tip?: string): TemplateResult {
    return html`<div class="asg-f">
      <span class="asg-l"><label for=${id}>${label}</label>${tip ? html`<noema-tip topic=${label}>${tip}</noema-tip>` : nothing}</span
      >${control}
    </div>`;
  }

  protected when(t: string | number): string {
    return this.i18n.format.date(t, { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** the pills of an assignment: draft / its phase (or "excused" for the learner it was excused for), Claude's draft waiting for a person */
  protected pills(a: Pick<Assignment, 'status' | 'phase' | 'aiDraft'> & { readonly excused?: boolean }): TemplateResult {
    if (a.excused) return html`<span class="ia-pill asg-excused">${this.t('inst.assign.excused')}</span>`;
    const phase = a.status === 'draft' ? 'draft' : (a.phase ?? 'open');
    return html`<span class="ia-pill asg-${phase}">${this.t('inst.assign.phase.' + phase)}</span>${
        a.aiDraft && !a.aiDraft.approvedAt ? html` <span class="ia-pill asg-ai">${this.t('inst.assign.ai.pill')}</span>` : nothing
      }`;
  }

  /** the late policy in words */
  protected policy(p: Assignment['latePolicy']): string {
    return p.kind === 'penalty'
      ? this.t('inst.assign.late.penaltyText', { perDay: p.perDay ?? 0, max: p.max ?? 100 })
      : this.t('inst.assign.late.' + p.kind);
  }

  /** the late policy's fields (a select, and the penalty's percent per day and at most) */
  protected lateFields(id: string, p: Assignment['latePolicy'], change: (p: Assignment['latePolicy']) => void): TemplateResult {
    const num = (k: 'perDay' | 'max', v: string): void => {
      change({ ...p, [k]: Math.max(0, Math.min(100, Math.round(Number(v) || 0))) });
    };
    const box = (k: 'perDay' | 'max'): TemplateResult =>
      this.field(
        `${id}-${k}`,
        this.t('inst.assign.late.' + k),
        html`<input
          id="${id}-${k}"
          type="number"
          min="0"
          max="100"
          .value=${String(p[k] ?? 0)}
          @change=${(e: Event) => {
            num(k, (e.target as HTMLInputElement).value);
          }}
        />`,
      );
    return html`<div class="asg-grid">
      ${this.field(
        id,
        this.t('inst.assign.late.label'),
        html`<select
          id=${id}
          @change=${(e: Event) => {
            const kind = (e.target as HTMLSelectElement).value as Assignment['latePolicy']['kind'];
            change(kind === 'penalty' ? { kind, perDay: p.perDay ?? 10, max: p.max ?? 50 } : { kind });
          }}
        >
          ${(['accept', 'penalty', 'closed'] as const).map(k => html`<option value=${k} ?selected=${p.kind === k}>${this.t('inst.assign.late.' + k)}</option>`)}
        </select>`,
        this.t('inst.assign.late.tip'),
      )}
      ${p.kind === 'penalty' ? html`${box('perDay')}${box('max')}` : nothing}
    </div>`;
  }

  /** a rubric's choices: one level per criterion (radios in a fieldset) and a comment on each */
  protected pick(id: string, r: Rubric, chosen: Map<string, Choice>, change: () => void): TemplateResult {
    const set = (criterion: string, patch: Partial<Choice>): void => {
      const was = chosen.get(criterion);
      chosen.set(criterion, { criterion, level: was?.level ?? '', ...(was?.comment ? { comment: was.comment } : {}), ...patch });
      change();
    };
    return html`${r.criteria.map(
      (c, i) =>
        html`<fieldset class="asg-crit">
          <legend>${c.title}</legend>
          <div class="ia-row">
            ${c.levels.map(
              l =>
                html`<label class="asg-lvl"
                  ><input
                    type="radio"
                    name="${id}-${c.id}"
                    .checked=${chosen.get(c.id)?.level === l.id}
                    @change=${() => {
                      set(c.id, { level: l.id });
                    }}
                  /><span>${l.label}</span> <span class="ia-muted">${this.t('inst.assign.points', { n: l.points })}</span>${
                    l.description ? html`<noema-tip topic=${l.label}>${l.description}</noema-tip>` : nothing
                  }</label
                >`,
            )}
          </div>
          ${this.field(
            `${id}-c${String(i)}`,
            this.t('inst.assign.grade.critComment'),
            html`<input
              id="${id}-c${String(i)}"
              maxlength="2000"
              .value=${chosen.get(c.id)?.comment ?? ''}
              @input=${(e: Event) => {
                set(c.id, { comment: (e.target as HTMLInputElement).value });
              }}
            />`,
          )}
        </fieldset>`,
    )}`;
  }

  /** a grade's or a review's choices and comment, read only */
  protected shown(choices: readonly ShownChoice[], comment: string): TemplateResult {
    return html`<ul class="ia-list">
        ${choices.map(
          c =>
            html`<li class="asg-choice">
              <b>${c.title ?? c.criterion}</b> <span>${c.label ?? c.level}</span>${
                c.points !== undefined ? html` <span class="ia-muted">${this.t('inst.assign.points', { n: c.points })}</span>` : nothing
              }${c.comment ? html`<p class="ia-muted">${c.comment}</p>` : nothing}
            </li>`,
        )}
      </ul>
      ${comment ? html`<p class="asg-quote">${comment}</p>` : nothing}`;
  }

  /** the earlier versions of a piece of work (ADR 038): each with why it was asked for again */
  protected versions(
    vs: readonly {
      version: number;
      text: string;
      submittedAt?: string;
      reason: string;
      parts: readonly { id: string; name: string; size: number; url?: string; kind: string }[];
    }[],
  ): TemplateResult | typeof nothing {
    if (!vs.length) return nothing;
    return html`<div class="ia-card">
      <h2>${this.t('inst.assign.versions.title')}</h2>
      ${vs.map(
        v =>
          html`<details>
            <summary>
              ${this.t('inst.assign.version', { n: v.version })}${v.submittedAt ? html` · <span class="ia-muted">${this.when(v.submittedAt)}</span>` : nothing}
            </summary>
            ${v.reason ? html`<p class="asg-quote">${this.t('inst.assign.versions.reason', { reason: v.reason })}</p>` : nothing}
            ${v.text ? html`<pre class="asg-work">${v.text}</pre>` : nothing}${this.parts(v.parts)}
          </details>`,
      )}
    </div>`;
  }

  /** the parts of a piece of work: links (signed for 10 minutes) when the server gives them */
  protected parts(ps: readonly { id: string; name: string; size: number; url?: string; kind: string }[]): TemplateResult | typeof nothing {
    if (!ps.length) return nothing;
    return html`<ul class="ia-list">
      ${ps.map(
        p =>
          html`<li class="ia-row">
            ${icon(p.kind === 'audio' ? 'mic' : p.kind === 'photo' ? 'eye' : 'attach')}${
              p.url ? html`<a href=${p.url} target="_blank" rel="noopener">${p.name}</a>` : html`<span>${p.name}</span>`
            }<span class="ia-muted">${this.i18n.format.number(p.size / 1048576, { maximumFractionDigits: 1 })} MB</span>
          </li>`,
      )}
    </ul>`;
  }
}

/** the area's own rules (under .ia-asg; tokens with fallbacks; nothing wider than 320 px) */
export const ASG_CSS = css`
  .ia-asg .asg-f {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-asg .asg-l {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.9rem;
    color: var(--ia-ink2);
  }
  .ia-asg input:not([type='radio']):not([type='checkbox']),
  .ia-asg select,
  .ia-asg textarea {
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
  .ia-asg textarea {
    min-height: 96px;
    resize: vertical;
  }
  .ia-asg input:focus-visible,
  .ia-asg select:focus-visible,
  .ia-asg textarea:focus-visible,
  .ia-asg a:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-asg .ia-btn[disabled] {
    opacity: 0.55;
    cursor: default;
  }
  .ia-asg .asg-main {
    border-color: var(--ia-acc);
    color: var(--ia-acc);
  }
  .ia-asg .asg-err {
    color: var(--err-text, #9b2c2c);
    font-size: 0.9rem;
  }
  .ia-asg .asg-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 10px;
  }
  .ia-asg fieldset {
    display: grid;
    gap: 8px;
    min-width: 0;
    margin: 0;
    padding: 10px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-asg legend {
    padding-inline: 4px;
    font-weight: 600;
  }
  .ia-asg .asg-lvl {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 4px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-asg .asg-lvl input {
    width: 18px;
    height: 18px;
    margin: 0;
  }
  .ia-asg .asg-check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  .ia-asg .asg-work {
    margin: 0;
    padding: 12px;
    border-radius: 10px;
    background: var(--ia-soft);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: inherit;
  }
  .ia-asg .asg-quote {
    padding-inline-start: 10px;
    border-inline-start: 3px solid var(--ia-line);
  }
  .ia-asg mark {
    background: #fff1b8;
    color: inherit;
  }
  .ia-asg .asg-late,
  .ia-asg .asg-offline {
    background: #fdf0dc;
    color: #6b4200;
  }
  .ia-asg .asg-closed,
  .ia-asg .asg-draft,
  .ia-asg .asg-none {
    background: #eef0f3;
    color: #3d4450;
  }
  .ia-asg .asg-submitted,
  .ia-asg .asg-graded {
    background: #e3f4ea;
    color: #1d5a36;
  }
  .ia-asg progress {
    width: 100%;
    height: 8px;
    accent-color: var(--ia-acc);
  }
  .ia-asg summary {
    min-height: 44px;
    padding-block: 10px;
    cursor: pointer;
  }
  .ia-asg .ia-actions {
    position: relative;
  }
  .ia-asg a.ia-btn {
    text-decoration: none;
  }
  .ia-asg .asg-hide {
    position: absolute;
    inset-inline-start: 0;
    inset-block-start: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
    clip-path: inset(50%);
    pointer-events: none;
  }
  .ia-asg .asg-hide:focus-visible + label {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-asg .asg-choice {
    display: block;
  }
  .ia-asg .ia-row a {
    color: var(--ia-acc);
  }
  .ia-asg .asg-t {
    width: 100%;
    border-collapse: collapse;
  }
  .ia-asg .asg-t th,
  .ia-asg .asg-t td {
    padding: 10px 8px;
    border-block-end: 1px solid var(--ia-line);
    background: none;
    color: inherit;
    text-align: start;
    vertical-align: top;
  }
  .ia-asg .asg-t thead th {
    color: var(--ia-ink2);
    font-size: 0.9rem;
    font-weight: 500;
  }
  .ia-asg .asg-t tbody th {
    display: grid;
    gap: 2px;
    font-weight: 600;
  }
  .ia-asg .asg-t a {
    color: var(--ia-acc);
  }
  .ia-asg .asg-prog {
    display: grid;
    gap: 4px;
    min-width: 7em;
  }
  .ia-asg .asg-meter {
    display: block;
    height: 6px;
    border: 1px solid var(--ia-line);
    border-radius: 9px;
    background: var(--ia-soft);
    overflow: hidden;
  }
  .ia-asg .asg-meter i {
    display: block;
    height: 100%;
    background: var(--ia-acc);
    opacity: 0.6;
  }
  @media (max-width: 600px) {
    .ia-asg .asg-t thead {
      display: none;
    }
    .ia-asg .asg-t tr {
      display: grid;
      gap: 4px;
      padding-block: 10px;
      border-block-end: 1px solid var(--ia-line);
    }
    .ia-asg .asg-t th,
    .ia-asg .asg-t td {
      padding: 0;
      border: 0;
    }
    .ia-asg .asg-t td {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .ia-asg .asg-t td::before {
      content: attr(data-l);
      flex: none;
      min-width: 6.5em;
      color: var(--ia-ink2);
      font-size: 0.9rem;
    }
    .ia-asg .asg-t td .asg-prog {
      flex: 1;
    }
  }
  .ia-asg .asg-filter {
    width: auto;
    max-width: 100%;
  }
  .ia-asg .asg-menu {
    position: relative;
  }
  .ia-asg .asg-menu > summary {
    list-style: none;
  }
  .ia-asg .asg-menu > summary::-webkit-details-marker {
    display: none;
  }
  .ia-asg .asg-pop {
    position: absolute;
    inset-inline-end: 0;
    z-index: 5;
    display: grid;
    gap: 8px;
    width: max-content;
    max-width: min(280px, 90vw);
    margin-block-start: 6px;
    padding: 10px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.08);
  }
  .ia-asg .asg-title {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .ia-asg .asg-stack {
    display: grid;
    gap: 14px;
  }
`;
