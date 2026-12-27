/**
 * What the exams screens share (phase 4, UI-4): the area's stylesheet (every rule under .ia-exam), the refusals of the
 * exams, marking and diagnosis in their own words (inst.exam.problem.<rule>, inst.exam.marking.problem.<rule>,
 * inst.diagnosis.problem.<rule>), the base class with its commands, the views' switch (?view=, one row of links), a table
 * that becomes cards on a phone, and an exam's head (title, kind, when).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import type { I18n } from '../../../ports/i18n.ts';
import {
  instCrumb,
  adoptInstCss,
  InstCommand,
  InstScreen,
  instTip,
  instViews,
  instWord,
  personName,
  problemText,
} from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { Exam } from './inst-view.ts';

const PROBLEMS = ['inst.exam.problem.', 'inst.exam.marking.problem.', 'inst.diagnosis.problem.'];

/** the tenant's word for a class, inside a sentence (its own word, from the area: S3-02) */
export function classWord(i18n: I18n, ctx: Pick<InstContext, 'tenant' | 'term'> | null): string {
  return instWord(i18n, ctx, 'class', true);
}

/** a refusal's words: the rule of the exams, the marking or the diagnosis, else the area's general text */
export function examError(i18n: I18n, e: unknown, word: string): string {
  return problemText(i18n, e, PROBLEMS, { classWord: word });
}

/** a link that looks like a button: a line icon and its words */
export const linkBtn = (href: string, ico: IconName, label: string, cls = ''): TemplateResult =>
  html`<a class="ia-btn ${cls}" href=${href}>${icon(ico)}<span>${label}</span></a>`;

export type Tone = '' | 'ok' | 'warn' | 'bad' | 'mute';
export const pill = (text: string, tone: Tone = ''): TemplateResult =>
  html`<span class="ia-pill ${tone ? 'ex-' + tone : ''}">${text}</span>`;

/**
 * A table that becomes one card per row in a narrow box (a container query): `head` the columns' names, each cell is
 * labelled by its column on a phone; `rowAttr` names a row for tests (data-row).
 */
export function table(
  head: readonly string[],
  rows: readonly { readonly key: string; readonly cells: readonly (TemplateResult | string)[] }[],
  cls = '',
): TemplateResult {
  return html`<div class="ex-tbl ${cls}">
    <table>
      <thead>
        <tr>
          ${head.map(h => html`<th scope="col">${h}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${rows.map(
          r =>
            html`<tr data-row=${r.key}>
              ${r.cells.map((c, i) => (i === 0 ? html`<th scope="row">${c}</th>` : html`<td data-label=${head[i] ?? ''}>${c}</td>`))}
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;
}

/** The base of the area's screens: the kit's InstScreen with the area's sheet, its words and its commands. */
/** a form's text field ('' or the fallback when it is missing or a file) */
export function field(f: FormData, name: string, fallback = ''): string {
  const v = f.get(name);
  return typeof v === 'string' ? v : fallback;
}

export class ExamScreen extends InstScreen {
  #cmd = new InstCommand(this);

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-exam', EXAM_CSS);
  }

  /** a word of the screens: x('list.title') is inst.exam.ui.list.title; {classWord} is always given */
  protected x(key: string, params: Record<string, string | number> = {}): string {
    return this.t('inst.exam.ui.' + key, { classWord: this.word, ...params });
  }

  /** the screen's translators, for the drawing functions shared by two screens */
  protected get dw(): {
    x: (k: string, p?: Record<string, string | number>) => string;
    t: (k: string, p?: Record<string, unknown>) => string;
  } {
    return { x: (k, p) => this.x(k, p), t: (k, p) => this.t(k, p as Record<string, string | number>) };
  }

  protected get word(): string {
    return classWord(this.i18n, this.ctx);
  }

  protected get examId(): string {
    return this.ctx?.params['examId'] ?? '';
  }

  /** a command: one idempotency key while the person retries the same input; the refusal in the area's words */
  protected act<T>(what: string, input: unknown, call: (idempotencyKey: string) => Promise<T>): Promise<T | null> {
    return this.#cmd.run(what, input, call, e => examError(this.i18n, e, this.word));
  }

  protected failure(...what: readonly string[]): TemplateResult | typeof nothing {
    return this.#cmd.failure(...what);
  }

  protected get busy(): string {
    return this.#cmd.busy;
  }

  protected fail(what: string, text: string): void {
    this.#cmd.fail(what, text);
  }

  protected clearFail(): void {
    this.#cmd.clear();
  }

  /** a person's name, "you", or "no name yet" — never an id */
  protected who(id: string | null | undefined): string {
    return this.ctx ? personName(this.ctx, this.t.bind(this), id) : '';
  }

  protected day(d: string | undefined): string {
    return d ? this.i18n.format.date(d + 'T12:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '';
  }

  protected when(iso: string | undefined): string {
    return iso ? this.i18n.format.date(iso, { dateStyle: 'medium' }) : '';
  }

  protected pct(share: number | undefined): string {
    return share === undefined ? '—' : this.i18n.format.percent(share, { maximumFractionDigits: 0 });
  }

  protected tip(text: string): TemplateResult {
    return instTip(k => this.t(k), text);
  }

  /** the views of the screen (the shared kit's row: each view at its address, ?view=; the one shown is pressed) */
  protected views(screen: string, current: string, list: readonly string[], group = screen.split('.')[1] ?? ''): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return instViews(
      c,
      this.x('views'),
      list.map(v => ({ key: v, label: this.x('view.' + group + '.' + v) })),
      current,
      { screen, cls: 'ex-views' },
    );
  }

  #crumb = '';
  /** names a crumb after its item, once per name (after this render) */
  protected nameCrumb(label: string, screen?: string, params?: Readonly<Record<string, string>>): void {
    const c = this.ctx;
    const key = `${screen ?? ''}|${label}`;
    if (!c || this.#crumb === key) return;
    this.#crumb = key;
    void this.updateComplete.then(() => {
      instCrumb(this, c, label, screen, params);
    });
  }

  /** an exam's line: its kind, and its day and start (or "no day yet") */
  protected examLine(e: Exam): string {
    const kind = this.t('inst.exam.kind.' + e.kind);
    return e.day ? this.x('line.when', { kind, day: this.day(e.day), starts: e.starts ?? '' }) : this.x('line.noDay', { kind });
  }

  /** the head of an exam's page: its title (the h1), the page's name and a way back to the exam */
  protected examHead(e: Exam | undefined, page: string, extra: TemplateResult | typeof nothing = nothing): TemplateResult {
    const c = this.ctx;
    // the crumb above is the exam's title, not "Exam" (phase-4 review S3-18)
    if (e && c) this.nameCrumb(e.title, 'exam.exam', { examId: e.id });
    return html`<div class="ia-head">
      <div class="ex-title">
        <h1>${page}</h1>
        ${e && c ? html`<a class="ex-back" href=${c.href('exam.exam', { examId: e.id })}>${e.title}</a>` : nothing}
      </div>
      ${extra}
    </div>`;
  }
}

// prettier-ignore
export const EXAM_CSS = css`
.ia-exam a.ia-btn{text-decoration:none}
.ia-exam svg.i{inline-size:18px;block-size:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.ia-exam .ex-title{display:grid;gap:2px;min-width:0}
.ia-exam .ex-back{color:var(--ia-ink2);font-size:.9rem;min-height:24px}
/* from 760 px the crumbs above name the exam and lead back to it: no second link under the heading (round 2 S3-R2-16) */
@media (min-width:760px){.ia-exam .ex-title>.ex-back{display:none}}
.ia-exam .ex-chips{display:flex;flex-wrap:wrap;gap:6px}
.ia-exam .ex-chips .ia-btn{min-height:44px}
.ia-exam .ia-btn[aria-pressed=true]{border-color:var(--ia-acc);color:var(--ia-acc);background:var(--ia-soft)}
.ia-exam .ia-btn[disabled]{opacity:.55;cursor:default}
.ia-exam .ia-btn.ex-main{border-color:var(--ia-acc);color:var(--ia-acc)}
.ia-exam .ex-ok{background:var(--ok-soft,#e7f4ec);color:var(--ok-text,#1d6b3c)}
.ia-exam .ex-warn{background:var(--warn-soft,#fbf0dc);color:var(--warn-text,#7a4b00)}
.ia-exam .ex-bad{background:var(--bad-soft,#fbe9e7);color:var(--bad-text,#a3251f)}
.ia-exam .ex-mute{background:var(--ia-line);color:var(--ia-ink2)}
.ia-exam .ex-warnt{display:inline-flex;align-items:center;gap:4px;color:var(--warn-text,#7a4b00)}
.ia-exam .ex-warnt svg.i,.ia-exam .ex-note svg.i{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.ia-exam .ex-note{display:flex;gap:6px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:var(--ia-soft);color:var(--ia-ink)}
.ia-exam .ex-mix{display:block;font-size:.85em}
.ia-exam .ex-soft{background:var(--ia-soft);border-color:transparent}
.ia-exam .ex-split{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;min-width:0}
.ia-exam .ex-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.ia-exam .ex-quote{margin:0;padding:8px 12px;border-inline-start:3px solid var(--ia-line);color:var(--ia-ink)}
.ia-exam .ex-form{display:grid;gap:12px;max-width:560px}
.ia-exam .ex-field{display:grid;gap:4px;min-width:0}
.ia-exam .ex-field input,.ia-exam .ex-field select,.ia-exam .ex-field textarea{min-height:44px;max-width:100%;min-width:0;padding:6px 10px;border:1px solid var(--ia-line);border-radius:10px;background:var(--ia-paper);color:var(--ia-ink);font:inherit}
.ia-exam .ex-check{display:flex;align-items:center;gap:8px;min-height:44px}
.ia-exam .ex-check input{inline-size:20px;block-size:20px}
.ia-exam .ex-steps{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none;counter-reset:s}
.ia-exam .ex-steps li{padding:4px 10px;border-radius:999px;border:1px solid var(--ia-line);color:var(--ia-ink2);font-size:.85rem}
.ia-exam .ex-steps li[aria-current]{border-color:var(--ia-acc);color:var(--ia-acc)}
.ia-exam .ex-steps li.ex-done{background:var(--ia-soft)}
.ia-exam .ex-bar{display:grid;gap:4px}
.ia-exam .ex-bar>span:last-child{display:block;block-size:8px;border-radius:4px;background:var(--ia-line);overflow:hidden}
.ia-exam .ex-bar i{display:block;block-size:100%;background:var(--ia-acc);opacity:.45}
.ia-exam .ex-clock{font-size:1.6rem;font-variant-numeric:tabular-nums}
.ia-exam .ex-big{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.ia-exam .ex-big .ia-btn{justify-content:center;min-height:56px}
.ia-exam .ex-timeline{display:grid;gap:8px;margin:0;padding:0;list-style:none}
.ia-exam .ex-timeline li{display:grid;gap:2px;padding-inline-start:14px;border-inline-start:2px solid var(--ia-line)}
.ia-exam .ex-tbl{container-type:inline-size;min-width:0}
.ia-exam .ex-tbl table{inline-size:100%;border-collapse:collapse}
.ia-exam .ex-tbl th,.ia-exam .ex-tbl td{padding:8px 6px;border-block-end:1px solid var(--ia-line);text-align:start;vertical-align:top}
.ia-exam .ex-tbl thead th{color:var(--ia-ink2);font-weight:500;font-size:.85rem}
.ia-exam .ex-tbl tbody th{font-weight:500}
.ia-exam .ex-tbl td .ia-btn{min-height:44px}
@container (max-width:560px){
.ia-exam .ex-tbl thead{display:none}
.ia-exam .ex-tbl tr{display:grid;gap:2px;margin-block-end:8px;padding:10px 12px;border:1px solid var(--ia-line);border-radius:12px}
.ia-exam .ex-tbl td,.ia-exam .ex-tbl tbody th{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;padding:2px 0;border:0}
.ia-exam .ex-tbl td[data-label]::before{content:attr(data-label);color:var(--ia-ink2)}}
.ia-exam details>summary{cursor:pointer;min-height:44px;display:flex;align-items:center}
.ia-exam :focus-visible{outline:2px solid var(--ia-acc);outline-offset:2px}
`;
