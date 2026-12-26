/**
 * #/inst/grades/class/:classId/reports — progress reports for families (docs/adr/091, UI-4 "Progress reports for
 * families": B, the class list with each report's status, is the default; A, one learner at a time, and C, the editor
 * beside what the family will see, are views of the same screen, ?view=list|one|family).
 *
 * A report per learner and period, its facts taken from the gradebook, attendance and work (grade.create_progress_report,
 * grade.list_reports, grade.get_report); the teacher writes the comment (grade.update_report), approves it or hands it for
 * review (grade.review_report) and publishes the approved ones (grade.publish_report). A comment an AI drafted
 * (grade.draft_report_text, an agent's only) says so until a person approves it: nothing reaches a family unapproved.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, instEmpty, InstLoad, instMenu, instTip, type InstMenuItem } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { ReportFacts, ReportStatus, ReportStep } from '../../../contracts/grades.ts';
import { P4_CSS, viewOf, viewSwitch } from '../../analytics/ui/inst-p4.ts';
import { classTitles, GradesScreen } from './inst-common.ts';

const VIEWS = ['list', 'one', 'family'] as const;
const DAY = 86_400_000;

export interface WireReport {
  readonly id: string;
  readonly classId: string;
  readonly learnerId: string;
  readonly period: { readonly label: string; readonly from: string; readonly to: string };
  readonly facts: ReportFacts;
  readonly comment: string;
  readonly aiDrafted?: boolean;
  readonly status?: ReportStatus;
  readonly sentAt?: string;
  readonly revision?: number;
}
interface Row {
  readonly id: string;
  readonly learnerId: string;
  readonly period: { readonly label: string; readonly from: string; readonly to: string };
  readonly status: ReportStatus;
  readonly commentMissing: boolean;
  readonly aiDrafted: boolean;
  readonly revision: number;
}

/** the periods of a class's reports, newest first (one key per label and span) */
export const periodsOf = (rows: readonly Pick<Row, 'period'>[]): { key: string; label: string; from: string; to: string }[] => {
  const seen = new Map<string, { key: string; label: string; from: string; to: string }>();
  for (const r of rows) {
    const key = r.period.from + '|' + r.period.to;
    if (!seen.has(key)) seen.set(key, { key, ...r.period });
  }
  return [...seen.values()].sort((a, b) => b.from.localeCompare(a.from));
};

/** a report's facts in short words: the final grade, the goals, attendance and work */
export function factsView(
  g: (k: string, p?: Record<string, string | number>) => string,
  pct: (x: number) => string,
  f: ReportFacts,
): TemplateResult {
  return html`<dl class="gr-facts">
    <div>
      <dt>${g('reports.final')}</dt>
      <dd>${f.finalLabel ?? '—'}</dd>
    </div>
    <div>
      <dt>${g('reports.goals')}</dt>
      <dd>${g('reports.goalsOf', { n: f.outcomes.reached, of: f.outcomes.total })}</dd>
    </div>
    <div>
      <dt>${g('reports.attendance')}</dt>
      <dd>${f.attendance.rate === null ? '—' : pct(f.attendance.rate / 10_000)}</dd>
    </div>
    <div>
      <dt>${g('reports.work')}</dt>
      <dd>${g('reports.workOf', { n: f.work.handedIn, of: f.work.due })}</dd>
    </div>
  </dl>`;
}

async function load(ctx: InstContext) {
  const classId = ctx.params['classId'] ?? '';
  const [list, titles, book] = await Promise.all([
    ctx.ops.gradeListReports({ tenantId: ctx.tenant.id, classId }),
    classTitles(ctx),
    ctx.ops.gradeGetGradebook({ tenantId: ctx.tenant.id, classId }),
  ]);
  await ctx.people.load([...list.reports.map(r => r.learnerId), ...book.learners.map(l => l.learnerId)]);
  return { list, titles, learners: book.learners.map(l => l.learnerId) };
}

export class GradesReports extends GradesScreen {
  #data = new InstLoad(this, load);
  #period = '';
  #open = '';
  #index = 0;
  #as: 'guardian' | 'learner' = 'guardian';
  #full = new Map<string, WireReport>();
  #preview = new Map<string, WireReport>();
  /** a report that could not be read, by its key: its error (not asked again until it changes) */
  #failed = new Map<string, unknown>();
  #creating = false;

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-p4', P4_CSS);
  }

  #view(): string {
    return viewOf(this.ctx?.query ?? {}, VIEWS);
  }

  #go(view: string): void {
    const c = this.ctx;
    if (c) c.go(c.href('grades.reports', { classId: c.params['classId'] ?? '' }, view === 'list' ? {} : { view }));
  }

  /** the whole report (its facts and comment), read once and kept until it changes */
  async #get(id: string, as?: 'guardian' | 'learner'): Promise<void> {
    const c = this.ctx;
    const keep = as ? this.#preview : this.#full;
    const k = as ? id + '|' + as : id;
    if (!c || keep.has(k) || this.#failed.has(k)) return;
    try {
      const r = await c.ops.gradeGetReport({ tenantId: c.tenant.id, reportId: id, ...(as ? { as } : {}) });
      keep.set(k, r.report as unknown as WireReport);
    } catch (e) {
      // the family's preview is not drawn: the editor shows its words
      this.#failed.set(k, e);
    }
    this.requestUpdate();
  }

  async #after(id: string): Promise<void> {
    this.#full.delete(id);
    for (const k of [...this.#preview.keys()]) if (k.startsWith(id + '|')) this.#preview.delete(k);
    for (const k of [...this.#failed.keys()]) if (k.startsWith(id)) this.#failed.delete(k);
    await this.#data.reload();
  }

  async #save(row: Row, comment: string): Promise<number> {
    const c = this.ctx;
    if (!c) return row.revision;
    const r = (await c.ops.gradeUpdateReport({ tenantId: c.tenant.id, reportId: row.id, revision: row.revision, comment })) as {
      revision?: number;
    };
    return r.revision ?? row.revision + 1;
  }

  async #step(row: Row, step: ReportStep | 'save' | 'refresh', comment: string | null): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    await this.command(async () => {
      const full = this.#full.get(row.id);
      let revision = row.revision;
      if (step === 'refresh') {
        await c.ops.gradeUpdateReport({ tenantId: c.tenant.id, reportId: row.id, revision, refresh: true });
      } else {
        if (comment !== null && comment.trim() !== (full?.comment ?? '').trim()) revision = await this.#save(row, comment.trim());
        if (step !== 'save') await c.ops.gradeReviewReport({ tenantId: c.tenant.id, reportId: row.id, revision, step });
      }
      c.toast(this.g('reports.saved.' + step));
      await this.#after(row.id);
    });
  }

  async #publish(period: { from: string; to: string }, n: number): Promise<void> {
    const c = this.ctx;
    if (!c || !n) return;
    await this.command(async () => {
      const r = await c.ops.gradePublishReport({
        tenantId: c.tenant.id,
        classId: c.params['classId'] ?? '',
        periodFrom: period.from,
        periodTo: period.to,
      });
      c.toast(this.g('reports.published', { n: r.sent.length, people: r.sent.reduce((s, x) => s + x.recipients, 0) }));
      this.#full.clear();
      this.#preview.clear();
      this.#failed.clear();
      await this.#data.reload();
    });
  }

  async #create(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const f = e.target as HTMLFormElement;
    const v = (n: string): string => (f.elements.namedItem(n) as HTMLInputElement | null)?.value.trim() ?? '';
    const from = Date.parse(v('from') + 'T00:00:00Z'),
      to = Date.parse(v('to') + 'T00:00:00Z') + DAY;
    if (!c || !v('label') || !(to > from)) {
      this.fail(this.t('inst.grades.problem.period'));
      return;
    }
    await this.command(async () => {
      const r = await c.ops.gradeCreateProgressReport({
        tenantId: c.tenant.id,
        classId: c.params['classId'] ?? '',
        period: { label: v('label'), from: new Date(from).toISOString(), to: new Date(to).toISOString() },
      });
      c.toast(this.g('reports.created', { n: r.created.length }));
      this.#creating = false;
      this.#period = '';
      await this.#data.reload();
    });
  }

  #createForm(): TemplateResult {
    const today = new Date();
    const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
    return html`<form
      class="ia-card p4-form gr-create"
      @submit=${(e: Event) => void this.#create(e)}
      @input=${() => {
        this.changed();
      }}
    >
      <h2>${this.g('reports.newPeriod')}</h2>
      <div class="p4-field">
        <label for="gr-pl">${this.g('reports.periodLabel')}</label>
        <input id="gr-pl" name="label" required maxlength="80" placeholder=${this.g('reports.periodHint')} />
      </div>
      <div class="p4-grid2">
        <div class="p4-field">
          <label for="gr-pf">${this.g('reports.from')}</label
          ><input id="gr-pf" name="from" type="date" required .value=${day(today.getTime() - 90 * DAY)} />
        </div>
        <div class="p4-field">
          <label for="gr-pt">${this.g('reports.to')}</label
          ><input id="gr-pt" name="to" type="date" required .value=${day(today.getTime())} />
        </div>
      </div>
      ${this.errorView()}
      <div class="ia-actions">
        <button class="ia-btn gr-primary" type="submit" ?disabled=${this.busy}>
          ${icon('plus')}<span>${this.g('reports.make')}</span>
        </button>
        ${
          this.#creating
            ? html`<button
                class="ia-btn"
                type="button"
                @click=${() => {
                  this.#creating = false;
                  this.requestUpdate();
                }}
              >
                ${this.g('cancel')}
              </button>`
            : nothing
        }
      </div>
    </form>`;
  }

  #pill(row: Row): TemplateResult {
    const tone = row.status === 'approved' ? 'ia-pill gr-ok' : row.status === 'sent' ? 'ia-pill' : 'ia-pill gr-warn';
    const text =
      row.status === 'draft' && row.commentMissing ? this.g('reports.commentMissing') : this.t('inst.grades.report.status.' + row.status);
    return html`<span class=${tone} data-status=${row.status}>${text}</span>${
        row.aiDrafted && row.status !== 'sent' && row.status !== 'approved'
          ? html`<span class="ia-pill gr-warn gr-ai">${this.t('inst.grades.report.aiDrafted')}</span>`
          : nothing
      }`;
  }

  /** the comment and the steps of one report */
  #editor(row: Row): TemplateResult {
    const full = this.#full.get(row.id);
    if (!full) {
      void this.#get(row.id);
      return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    }
    const sent = row.status === 'sent';
    const id = 'gr-c-' + row.id;
    const text = (e: Event): string =>
      ((e.currentTarget as HTMLElement).closest('.gr-editor')?.querySelector('textarea')?.value ?? '').trim();
    const more: InstMenuItem[] = [
      ...(row.status === 'draft'
        ? [
            {
              label: this.g('reports.submit'),
              icon: 'send' as const,
              cls: 'gr-submit',
              run: () => void this.#step(row, 'submit', this.#text(row)),
            },
          ]
        : []),
      ...(row.status === 'in_review' || row.status === 'approved'
        ? [{ label: this.g('reports.return'), icon: 'undo' as const, cls: 'gr-return', run: () => void this.#step(row, 'return', null) }]
        : []),
      { label: this.g('reports.refresh'), icon: 'regenerate', run: () => void this.#step(row, 'refresh', null) },
    ];
    return html`<div class="gr-editor p4-sec" data-report=${row.id}>
      ${factsView(
        (k, p) => this.g(k, p),
        x => this.i18n.format.percent(x, { maximumFractionDigits: 0 }),
        full.facts,
      )}
      ${
        sent
          ? html`<p class="p4-quote">${full.comment || '—'}</p>`
          : html`<div class="p4-field">
                <label for=${id}>${this.g('reports.comment')}</label>
                <textarea
                  id=${id}
                  maxlength="4000"
                  .value=${full.comment}
                  @input=${() => {
                    this.changed();
                  }}
                ></textarea>
              </div>
              ${row.aiDrafted && row.status !== 'approved' ? html`<p class="ia-muted">${icon('spark')} ${this.g('reports.aiNote')}</p>` : nothing}
              ${this.errorView()}
              <div class="ia-actions">
                <button
                  type="button"
                  class="ia-btn"
                  data-act="save"
                  ?disabled=${this.busy}
                  @click=${(e: Event) => void this.#step(row, 'save', text(e))}
                >
                  ${icon('check')}<span>${this.g('reports.save')}</span>
                </button>
                ${
                  row.status !== 'approved'
                    ? html`<button
                        type="button"
                        class="ia-btn gr-primary"
                        data-act="approve"
                        ?disabled=${this.busy}
                        @click=${(e: Event) => void this.#step(row, 'approve', text(e))}
                      >
                        ${icon('done')}<span>${this.g('reports.approve')}</span>
                      </button>`
                    : nothing
                }
                ${instMenu(this.g('reports.more'), more)}
              </div>`
      }
    </div>`;
  }

  #text(row: Row): string | null {
    const ta = this.querySelector<HTMLTextAreaElement>('#gr-c-' + row.id);
    return ta ? ta.value : null;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '';
    const view = this.#view();
    return html`<section class="ia-page ia-grades ia-p4 gr-reports">
      ${this.#data.render(this.i18n, ({ list, titles, learners }) => {
        const rows = list.reports as readonly Row[];
        const periods = periodsOf(rows);
        const period = periods.find(p => p.key === this.#period) ?? periods[0];
        const mine = period ? rows.filter(r => r.period.from + '|' + r.period.to === period.key) : [];
        mine.sort((a, b) => this.who(a.learnerId).localeCompare(this.who(b.learnerId)));
        const approved = mine.filter(r => r.status === 'approved').length;
        const head = html`<div class="ia-head">
          <h1>${this.g('reports.title', { class: this.classTitle(titles, classId) })}</h1>
          ${
            period
              ? instMenu(this.g('reports.more'), [
                  {
                    label: this.g('reports.newPeriod'),
                    icon: 'plus',
                    cls: 'gr-new-period',
                    run: () => {
                      this.#creating = true;
                      this.requestUpdate();
                    },
                  },
                ])
              : nothing
          }
        </div>`;
        if (!period || this.#creating)
          return html`${head}${!period && !learners.length ? instEmpty(this.g('book.noLearners')) : this.#createForm()}`;
        const publish = html`<div class="ia-actions gr-publish">
          <button
            type="button"
            class="ia-btn gr-primary"
            data-act="publish"
            ?disabled=${!approved || this.busy}
            @click=${() => void this.#publish(period, approved)}
          >
            ${icon('send')}<span>${this.g('reports.publish', { n: approved })}</span>
          </button>
          ${instTip(k => this.t(k), this.g('reports.publishTip'))}
        </div>`;
        return html`${head}
          <div class="ia-row">
            ${
              periods.length > 1
                ? html`<div class="p4-field">
                    <label for="gr-per">${this.g('reports.period')}</label
                    ><select
                      id="gr-per"
                      @change=${(e: Event) => {
                        this.#period = (e.target as HTMLSelectElement).value;
                        this.#index = 0;
                        this.requestUpdate();
                      }}
                    >
                      ${periods.map(p => html`<option value=${p.key} ?selected=${p.key === period.key}>${p.label}</option>`)}
                    </select>
                  </div>`
                : html`<span class="ia-pill">${period.label}</span>`
            }
          </div>
          ${viewSwitch(
            this.g('reports.views'),
            VIEWS.map(v => ({ key: v, label: this.g('reports.view.' + v) })),
            view,
            v => {
              this.#go(v);
            },
          )}
          ${view === 'one' ? this.#one(mine, publish) : view === 'family' ? this.#family(mine, publish) : this.#list(mine, publish)}`;
      })}
    </section>`;
  }

  /** B: every learner with the state of their report; a press writes the comment in place */
  #list(rows: readonly Row[], publish: TemplateResult): TemplateResult {
    return html`<ul class="ia-list gr-rlist">
        ${rows.map(
          r =>
            html`<li class="ia-item" data-learner=${r.learnerId}>
              <span class="ia-row">
                <button
                  type="button"
                  class="gr-linkish"
                  aria-expanded=${this.#open === r.id ? 'true' : 'false'}
                  @click=${() => {
                    this.#open = this.#open === r.id ? '' : r.id;
                    this.changed();
                    this.requestUpdate();
                  }}
                >
                  <b>${this.who(r.learnerId)}</b>
                </button>
                ${this.#pill(r)}
              </span>
              ${this.#open === r.id ? this.#editor(r) : nothing}
            </li>`,
        )}
      </ul>
      ${publish}`;
  }

  /** A: one learner at a time, Previous and Next */
  #one(rows: readonly Row[], publish: TemplateResult): TemplateResult {
    const i = Math.min(this.#index, Math.max(0, rows.length - 1));
    const r = rows[i];
    if (!r) return html``;
    const move = (d: number): void => {
      this.#index = Math.max(0, Math.min(rows.length - 1, i + d));
      this.changed();
      this.requestUpdate();
    };
    return html`<div class="ia-card p4-sec gr-one" data-learner=${r.learnerId}>
        <span class="ia-row"><span class="ia-muted">${this.g('reports.nOf', { n: i + 1, of: rows.length })}</span>${this.#pill(r)}</span>
        <h2>${this.who(r.learnerId)}</h2>
        ${this.#editor(r)}
        <div class="ia-actions">
          <button
            type="button"
            class="ia-btn"
            ?disabled=${i === 0}
            @click=${() => {
              move(-1);
            }}
          >
            ${icon('back')}<span>${this.g('reports.prev')}</span>
          </button>
          <button
            type="button"
            class="ia-btn"
            data-act="next"
            ?disabled=${i >= rows.length - 1}
            @click=${() => {
              move(1);
            }}
          >
            ${icon('forward')}<span>${this.g('reports.next')}</span>
          </button>
        </div>
      </div>
      ${publish}`;
  }

  /** C: the editor beside what the family will see, as the guardian or as the learner */
  #family(rows: readonly Row[], publish: TemplateResult): TemplateResult {
    const i = Math.min(this.#index, Math.max(0, rows.length - 1));
    const r = rows[i];
    if (!r) return html``;
    const k = r.id + '|' + this.#as;
    const pv = this.#preview.get(k);
    if (!pv) void this.#get(r.id, this.#as);
    return html`<div class="p4-field">
        <label for="gr-who">${this.g('reports.learner')}</label>
        <select
          id="gr-who"
          @change=${(e: Event) => {
            this.#index = Number((e.target as HTMLSelectElement).value);
            this.changed();
            this.requestUpdate();
          }}
        >
          ${rows.map((x, j) => html`<option value=${j} ?selected=${j === i}>${this.who(x.learnerId)}</option>`)}
        </select>
      </div>
      <div class="gr-side">
        <div class="ia-card p4-sec">${this.#pill(r)}${this.#editor(r)}</div>
        <div class="ia-card p4-sec p4-soft gr-preview">
          ${viewSwitch(
            this.g('reports.previewAs'),
            [
              { key: 'guardian', label: this.g('reports.asGuardian') },
              { key: 'learner', label: this.g('reports.asLearner') },
            ],
            this.#as,
            v => {
              this.#as = v as 'guardian' | 'learner';
              this.requestUpdate();
            },
          )}
          ${
            pv
              ? familyCard(
                  (k, p) => this.t(k, p),
                  x => this.i18n.format.percent(x, { maximumFractionDigits: 0 }),
                  pv,
                  this.#as,
                )
              : this.#failed.has(k)
                ? html`<p class="gr-err" role="alert">${errorText(this.i18n, this.#failed.get(k))}</p>`
                : html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
          }
        </div>
      </div>
      ${publish}`;
  }
}

/** what a family reads of a sent report (and the staff's preview of it): no word on who drafted or approved it */
export function familyCard(
  t: (k: string, p?: Record<string, string | number>) => string,
  pct: (x: number) => string,
  r: WireReport,
  as: 'guardian' | 'learner',
): TemplateResult {
  const g = (k: string, p?: Record<string, string | number>): string => t('inst.grades.' + k, p);
  return html`<div class="gr-family p4-sec" data-as=${as}>
    <b>${r.period.label}</b>
    ${factsView(g, pct, r.facts)} ${r.comment ? html`<p class="p4-quote">${r.comment}</p>` : nothing}
    <p class="ia-muted">${g(as === 'guardian' ? 'reports.nextGuardian' : 'reports.nextLearner')}</p>
  </div>`;
}
