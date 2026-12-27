/**
 * #/inst/reports — the school's reports (docs/adr/095, UI-4 "School reports and teacher workload", the owner's choice B:
 * tabs). Attendance, Results, Homework load and the Exam calendar (report.get_institution_report), the staff's Workload
 * (report.get_teacher_workload: a fact sheet, never a ranking; a teacher reads their own row) and Learning, the
 * programme-learning tab (report.get_programme_learning's coverage, docs/adr/096), each for a unit's subtree and a term.
 * No number stands on fewer than five learners ("hidden" with ⓘ). The ⋮ menu works a tab out again (report.refresh) and
 * exports it as CSV (integ.export_report, kept with a receipt).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, instMenu, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { sharedRead } from '../../../ui/screens/inst/shared-read.ts';
import { download, hiddenCell } from './inst-p4.ts';
import { ReportsScreen, unitsAndTerms } from './inst-base.ts';

export const SCHOOL_TABS = ['attendance', 'results', 'homework', 'exams', 'workload', 'programme_learning'] as const;
type Tab = (typeof SCHOOL_TABS)[number];

export interface TableReport {
  readonly columns: readonly { readonly key: string; readonly unit: 'count' | 'bp' | 'minutes' | 'day'; readonly learners: boolean }[];
  readonly rows: readonly {
    readonly level: 'school' | 'unit' | 'class' | 'staff';
    readonly id: unknown;
    readonly label: string;
    readonly cells: Readonly<Record<string, unknown>>;
    readonly suppressed: readonly string[];
    /** why the server hid its cells (S2-04, S2-05) */
    readonly hidden?: 'few_learners' | 'one_teacher' | 'differencing';
  }[];
}

/** a cell's value in words (null: not shown) */
export function cellText(
  f: {
    number(n: number): string;
    percent(n: number, o?: Intl.NumberFormatOptions): string;
    date(x: string, o?: Intl.DateTimeFormatOptions): string;
  },
  unit: 'count' | 'bp' | 'minutes' | 'day',
  v: unknown,
  minutes: (n: number) => string,
): string | null {
  if (v === null || v === undefined) return null;
  if (unit === 'day') return typeof v === 'string' ? f.date(v, { dateStyle: 'medium' }) : null;
  if (typeof v !== 'number') return null;
  if (unit === 'bp') return f.percent(v / 10_000, { maximumFractionDigits: 0 });
  if (unit === 'minutes') return minutes(v);
  return f.number(v);
}

type Learning = Awaited<ReturnType<InstContext['ops']['reportGetProgrammeLearning']>>;
type TabData = { table?: TableReport; at?: string; learning?: Learning } | null;

export class ReportsSchool extends ReportsScreen {
  #unit = '';
  #term = '';
  /** one read of the units and terms per context, shared by the pickers and the tab (phase-4 review S3-26); a failed one
      is read again by Try again (round 2 S3-R2-04) */
  #units = sharedRead(unitsAndTerms);
  #base = new InstLoad(this, ctx => this.#units(ctx));
  #tab = new InstLoad(this, ctx => this.#read(ctx));

  get #which(): Tab {
    const q = this.ctx?.query['tab'];
    return (SCHOOL_TABS as readonly string[]).includes(q ?? '') ? (q as Tab) : 'attendance';
  }

  async #read(ctx: InstContext): Promise<TabData> {
    const base = await this.#units(ctx);
    const unit = this.#unit || base.units[0]?.id || '';
    const term = this.#term || base.current || '';
    const tab = this.#which;
    const t = ctx.tenant.id;
    const scope = { tenantId: t, ...(unit ? { unitId: unit } : {}) };
    if (tab === 'programme_learning') return { learning: await ctx.ops.reportGetProgrammeLearning({ ...scope, view: 'coverage' }) };
    if (!term) return null;
    if (tab === 'workload') {
      const r = await ctx.ops
        .reportGetTeacherWorkload({ ...scope, termId: term })
        .catch(() => ctx.ops.reportGetTeacherWorkload({ ...scope, termId: term, personId: ctx.person }));
      // a staff row is a person (its label is their id): their name, never the id (round 2, found by S3-R2-08's probe)
      await ctx.people.load(
        (r.report as TableReport).rows.filter(x => x.level === 'staff').map(x => (typeof x.id === 'string' ? x.id : null)),
      );
      return { table: r.report, ...(r.at ? { at: r.at } : {}) };
    }
    const r = await ctx.ops.reportGetInstitutionReport({ ...scope, termId: term, kind: tab });
    return { table: r.report, ...(r.at ? { at: r.at } : {}) };
  }

  #pick(unit: string, term: string): void {
    this.#unit = unit;
    this.#term = term;
    void this.#tab.reload();
  }

  #go(tab: Tab): void {
    const c = this.ctx;
    if (c) c.go(c.href('reports.school', {}, tab === 'attendance' ? {} : { tab }));
  }

  async #refresh(unit: string, term: string): Promise<void> {
    const c = this.ctx;
    if (!c || !term) return;
    const ok = await this.run('refresh', async () => {
      await c.ops.reportRefresh({ tenantId: c.tenant.id, ...(unit ? { unitId: unit } : {}), termId: term, kind: this.#which });
    });
    if (ok) {
      c.toast(this.r('school.refreshed'));
      await this.#tab.reload();
    }
  }

  async #export(unit: string, term: string): Promise<void> {
    const c = this.ctx;
    if (!c || !term) return;
    await this.run('export', async () => {
      const r = await c.ops.integExportReport({
        tenantId: c.tenant.id,
        ...(unit ? { unitId: unit } : {}),
        termId: term,
        report: this.#which,
        format: 'csv',
      });
      download(this.ownerDocument, `${this.#which}-${r.receipt.requestedAt.slice(0, 10)}.csv`, 'text/csv', r.content ?? '');
      c.toast(this.r('school.exported', { n: r.receipt.rows }));
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const tab = this.#which;
    return html`<section class="ia-page ia-p4 ia-reports rp-school">
      ${this.#base.render(this.i18n, base => {
        const unit = this.#unit || base.units[0]?.id || '';
        const term = this.#term || base.current || '';
        return html`<div class="ia-head">
            <h1>${this.r('school.title')}</h1>
            ${instMenu(this.r('more'), [
              ...(tab !== 'programme_learning'
                ? [
                    {
                      label: this.r('school.refresh'),
                      icon: 'regenerate' as const,
                      cls: 'rp-refresh',
                      run: () => void this.#refresh(unit, term),
                    },
                  ]
                : []),
              { label: this.r('school.export'), icon: 'download', cls: 'rp-export', run: () => void this.#export(unit, term) },
            ])}
          </div>
          ${this.pickers(base, unit, term, (u, t) => {
            this.#pick(u, t);
          })}
          <div class="p4-tabs" role="tablist" aria-label=${this.r('school.tabs')}>
            ${SCHOOL_TABS.map(
              k =>
                html`<button
                  type="button"
                  role="tab"
                  id=${'rp-tab-' + k}
                  data-tab=${k}
                  aria-selected=${k === tab ? 'true' : 'false'}
                  aria-controls="rp-panel"
                  tabindex=${k === tab ? '0' : '-1'}
                  @click=${() => {
                    this.#go(k);
                  }}
                  @keydown=${(e: KeyboardEvent) => {
                    const i = SCHOOL_TABS.indexOf(k);
                    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -9;
                    const to = SCHOOL_TABS[(n + SCHOOL_TABS.length) % SCHOOL_TABS.length];
                    if (n !== -9 && to) {
                      this.#go(to);
                      requestAnimationFrame(() => this.querySelector<HTMLElement>('#rp-tab-' + to)?.focus());
                    }
                  }}
                >
                  ${this.t('inst.reports.kind.' + k)}
                </button>`,
            )}
          </div>
          ${this.failure('refresh', 'export')}
          <div id="rp-panel" role="tabpanel" aria-labelledby=${'rp-tab-' + tab} class="p4-sec">
            ${
              !base.terms.length && tab !== 'programme_learning'
                ? html`<p class="ia-muted rp-noterm">
                    ${this.r('school.noTerm')}
                    ${this.ctx?.can('owner', 'admin') ? html`<a href=${this.ctx.href('school.calendar')}>${this.r('school.openCalendar')}</a>` : nothing}
                  </p>`
                : this.#tab.render(this.i18n, d => this.#panel(tab, d))
            }
          </div>`;
      })}
    </section>`;
  }

  #panel(tab: Tab, d: TabData): TemplateResult {
    if (!d) return html`<p class="ia-muted">${this.r('school.noTerm')}</p>`;
    if (d.learning) {
      const l = d.learning;
      if (l.pending) return html`<p class="ia-muted">${this.t('inst.programme.pending')}</p>`;
      return html`<div class="p4-table">
          <table>
            <thead>
              <tr>
                <th scope="col">${this.t('inst.reports.column.outcomes')}</th>
                <th scope="col">${this.t('inst.programme.column.taught')}</th>
                <th scope="col">${this.t('inst.programme.column.examined')}</th>
                <th scope="col">${this.t('inst.reports.column.mastered')}</th>
              </tr>
            </thead>
            <tbody>
              ${(l.outcomes ?? []).map(
                o =>
                  html`<tr>
                    <th scope="row">${[o.outcome.code, o.outcome.text].filter(Boolean).join(' · ')}</th>
                    <td data-label=${this.t('inst.programme.column.taught')}>${this.r('ofClasses', { n: o.taught, of: o.classes })}</td>
                    <td data-label=${this.t('inst.programme.column.examined')}>${this.r('ofClasses', { n: o.examined, of: o.classes })}</td>
                    <td data-label=${this.t('inst.reports.column.mastered')}>
                      ${o.result?.shares ? this.pct(o.result.shares.mastered / 10_000) : hiddenCell((k, p) => this.t(k, p), this.t('inst.programme.hidden.' + (o.result?.hidden ?? 'few_learners')))}
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
        <p class="p4-note">${this.t('inst.programme.never_ranked')}</p>
        <a class="ia-btn" href=${this.ctx?.href('reports.learning') ?? '#'}>${this.r('school.openLearning')}</a>`;
    }
    const tb = d.table;
    if (!tb) return html``;
    const f = this.i18n.format;
    const minutes = (n: number): string => this.r('minutes', { n: Math.round(n) });
    const name = (k: string): string => (this.i18n.has('inst.reports.column.' + k) ? this.r('column.' + k) : k);
    return html`${tab === 'workload' ? html`<p class="p4-note">${this.t('inst.reports.notRanking')}${instTip(k => this.t(k), this.r('school.workloadTip'))}</p>` : nothing}
      <div class="p4-table">
        <table>
          <thead>
            <tr>
              <th scope="col">${this.r('school.who')}</th>
              ${tb.columns.map(x => html`<th scope="col">${name(x.key)}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${tb.rows.map(
              row =>
                html`<tr class=${row.level === 'class' || row.level === 'staff' ? 'p4-sub' : ''} data-level=${row.level}>
                  <th scope="row">
                    ${
                      row.level === 'staff' && typeof row.id === 'string' && this.ctx
                        ? personName(this.ctx, (k, p) => this.t(k, p), row.id)
                        : row.label || this.r('level.' + row.level)
                    }
                  </th>
                  ${tb.columns.map(x => {
                    const v = cellText(f, x.unit, row.cells[x.key], minutes);
                    return html`<td data-label=${name(x.key)}>
                      ${
                        // hidden only when the server hid it, in its words: a group under 5, one teacher's classes, or
                        // a complement against differencing (S2-04, S2-05); an empty value is a dash: a class of 5 with
                        // no lesson yet is not hidden (S3-08)
                        row.suppressed.includes(x.key)
                          ? hiddenCell(
                              (k, p) => this.t(k, p),
                              typeof row.hidden === 'string'
                                ? this.t(`inst.programme.hidden.${row.hidden}`)
                                : this.t('inst.reports.suppressed', { min: 5 }),
                            )
                          : (v ?? '—')
                      }
                    </td>`;
                  })}
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${d.at ? html`<p class="ia-muted">${this.r('school.dataFrom', { when: f.date(d.at, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>` : nothing}`;
  }
}
