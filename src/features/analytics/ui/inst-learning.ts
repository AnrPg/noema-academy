/**
 * #/inst/reports/learning — learning across the school (docs/adr/096, UI-4 "School-wide learning": A, the goal coverage
 * table, is the default; B, the heat map of units × outcomes, and C, the trend over the term, are its other views,
 * ?view=coverage|heatmap|trend).
 * Phase-4 review S3-04: the owner's choice is A, with B "Misconceptions that persist" and C "Three tabs" (Coverage,
 * Misconceptions, Policies that worked). So the screen has those three tabs (?view=misconceptions|policies); the heat map
 * and the trend stay as two other ways to show the coverage (a small "Show as" row inside its tab). report.get_programme_learning over a unit: how the classes teach, set work on and examine
 * each outcome, where the learners stand (only units above the classes, groups of at least 5 from more than one teacher:
 * else "hidden" with the reason), the gaps as suggestions. Outcomes in the school's order, never sorted by a result; no
 * teacher is ranked. For the managers and whoever's unit role allows `learning.overview`.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip, instViews, instWords } from '../../../ui/screens/inst/kit.ts';
import { hiddenCell, shareBar, viewOf } from './inst-p4.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ReportsScreen, unitsAndTerms } from './inst-base.ts';

type Out = Awaited<ReturnType<InstContext['ops']['reportGetProgrammeLearning']>>;
export type Misconception = NonNullable<Out['misconceptions']>[number];
type Policy = NonNullable<Out['policies']>[number];

export const LEARNING_VIEWS = ['coverage', 'heatmap', 'trend', 'misconceptions', 'policies'] as const;
type View = (typeof LEARNING_VIEWS)[number];
/** the owner's C: three tabs; the coverage tab shows as a table (A), a heat map or the trend */
export const LEARNING_TABS = ['coverage', 'misconceptions', 'policies'] as const;
const COVERAGE_SHOWS = ['coverage', 'heatmap', 'trend'] as const;

/** a bank's code in words: "heavier_faster" → "Heavier faster" (the codes have no text of their own: ADR 096 addendum) */
export const codeWords = (code: string): string => {
  const w = code.replace(/[_.-]+/g, ' ').trim();
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/**
 * The misconceptions that persist, the most persistent first (then the most widespread). Phase-4 review round 2
 * S3-R2-06: one no learner still shows after teaching is not listed; a held-back one keeps its place at the end, with its
 * reason. Review S2-R2-09: one that fewer than five still show comes with `stillFew` and no count — it persists, so it is
 * listed after those with a share.
 */
export function persisting(all: readonly Misconception[]): Misconception[] {
  const held = (m: Misconception): number => (m.hidden || m.seen === undefined ? 1 : 0);
  const shown = all.filter(m => held(m) || m.stillFew || (m.still ?? 0) > 0);
  return [...shown].sort(
    (a, b) =>
      held(a) - held(b) || (b.stillShare ?? 0) - (a.stillShare ?? 0) || (b.classes ?? 0) - (a.classes ?? 0) || a.code.localeCompare(b.code),
  );
}

export class ReportsLearning extends ReportsScreen {
  #unit = '';
  #outcome = '';
  // the units and terms do not change with the tab or "Show as" (phase-4 review round 2 S3-R2-13)
  #base = new InstLoad(this, unitsAndTerms, { sameOnView: true });
  #data = new InstLoad(this, ctx =>
    ctx.ops.reportGetProgrammeLearning({
      tenantId: ctx.tenant.id,
      view: this.#view,
      ...(this.#unit ? { unitId: this.#unit } : {}),
      ...(this.#outcome && this.#view === 'trend' ? { outcomeId: this.#outcome } : {}),
    }),
  );

  get #view(): View {
    return viewOf(this.ctx?.query ?? {}, LEARNING_VIEWS) as View;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = this.#view;
    const tab = (COVERAGE_SHOWS as readonly string[]).includes(view) ? 'coverage' : view;
    const why = (h: string | undefined): TemplateResult =>
      hiddenCell((k, p) => this.t(k, p), this.t('inst.programme.hidden.' + (h ?? 'few_learners')));
    return html`<section class="ia-page ia-p4 ia-reports rp-learning">
      <div class="ia-head"><h1>${this.r('learning.title')}</h1></div>
      ${this.#base.render(this.i18n, base =>
        this.pickers({ units: base.units, terms: [] }, this.#unit || base.units[0]?.id || '', '', u => {
          this.#unit = u;
          void this.#data.reload();
        }),
      )}
      ${instViews(
        c,
        this.r('learning.views'),
        LEARNING_TABS.map(v => ({ key: v, label: this.t('inst.programme.view.' + v) })),
        tab,
        { cls: 'p4-views rp-tabs' },
      )}
      ${
        tab === 'coverage'
          ? html`<div class="rp-showrow">
              <span class="rp-showlb" aria-hidden="true">${this.t('inst.programme.view.show')}</span>
              ${instViews(
                c,
                this.t('inst.programme.view.show'),
                COVERAGE_SHOWS.map(v => ({ key: v, label: this.t('inst.programme.view.' + (v === 'coverage' ? 'table' : v)) })),
                view,
                { cls: 'p4-views rp-show' },
              )}
            </div>`
          : nothing
      }
      ${this.#data.render(this.i18n, d => {
        if (d.pending) return html`<p class="ia-muted" data-state="pending">${this.t('inst.programme.pending')}</p>`;
        const note = html`${d.run?.stale ? html`<p class="ia-muted">${this.t('inst.programme.stale')}</p>` : nothing}
          <p class="p4-note">${this.t('inst.programme.never_ranked')}</p>`;
        if (view === 'misconceptions') return html`${this.#misconceptions(d.misconceptions ?? [], why)}${note}`;
        if (view === 'policies') return html`${this.#policies(d.policies ?? [], why)}${note}`;
        if (view === 'heatmap') {
          const cols = d.columns ?? [];
          return html`<div class="p4-heat" tabindex="0" role="region" aria-label=${this.t('inst.programme.view.heatmap')}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">${this.word('unit')}</th>
                    ${cols.map(o => html`<th scope="col" title=${o.text}>${o.code || o.text}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${(d.units ?? []).map(
                    u =>
                      html`<tr>
                        <th scope="row">${u.name}</th>
                        ${cols.map(o => {
                          const cell = (d.cells ?? []).find(x => x.unitId === u.id && x.outcomeId === o.id);
                          if (!cell) return html`<td>—</td>`;
                          if (cell.hidden || cell.mastered === undefined) return html`<td>${why(cell.hidden)}</td>`;
                          return html`<td class="p4-h" style=${styleMap({ '--p4-h': String(cell.mastered / 10_000) })}>
                            ${this.pct(cell.mastered / 10_000)}
                          </td>`;
                        })}
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>
            ${note}`;
        }
        if (view === 'trend') {
          const s = (d.series ?? [])[0];
          return html`<div class="p4-field rp-outcome">
              <label for="rp-oc">${this.r('learning.outcome')}</label>
              <select
                id="rp-oc"
                @change=${(e: Event) => {
                  this.#outcome = (e.target as HTMLSelectElement).value;
                  void this.#data.reload();
                }}
              >
                <option value="">${this.r('learning.allOutcomes')}</option>
                ${(d.columns ?? []).map(o => html`<option value=${o.id} ?selected=${o.id === this.#outcome}>${[o.code, o.text].filter(Boolean).join(' · ')}</option>`)}
              </select>
            </div>
            ${
              !s || s.hidden
                ? why(s?.hidden)
                : html`<ul class="ia-list rp-trend">
                    ${s.weeks.map(w => {
                      const all = w.mastered + w.developing + w.notYet + w.none;
                      return html`<li>
                        ${shareBar(this.r('learning.week', { n: w.week, when: this.date(w.from) }), all ? w.mastered / all : 0, this.r('learning.masteredOf', { n: w.mastered, of: all }))}
                      </li>`;
                    })}
                  </ul>`
            }${note}`;
        }
        if (d.unit.kind === 'class') return html`<p class="ia-muted">${this.t('inst.programme.problem.class_unit')}</p>`;
        return html`<div class="p4-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">${this.t('inst.reports.column.outcomes')}</th>
                  <th scope="col">${this.t('inst.programme.column.taught')}</th>
                  <th scope="col">${this.t('inst.programme.column.assigned')}</th>
                  <th scope="col">${this.t('inst.programme.column.examined')}</th>
                  <th scope="col">${this.t('inst.reports.column.mastered')}</th>
                </tr>
              </thead>
              <tbody>
                ${(d.outcomes ?? []).map(
                  o =>
                    html`<tr data-outcome=${o.outcome.id}>
                      <th scope="row">
                        ${[o.outcome.code, o.outcome.text].filter(Boolean).join(' · ')}
                        ${o.gaps.length ? html`<span class="ia-row">${o.gaps.map(g => html`<span class="ia-pill p4-warn">${this.t('inst.programme.gap.' + g)}</span>`)}</span>` : nothing}
                      </th>
                      <td data-label=${this.t('inst.programme.column.taught')}>${this.r('ofClasses', { n: o.taught, of: o.classes })}</td>
                      <td data-label=${this.t('inst.programme.column.assigned')}>
                        ${this.r('ofClasses', { n: o.assigned, of: o.classes })}
                      </td>
                      <td data-label=${this.t('inst.programme.column.examined')}>
                        ${this.r('ofClasses', { n: o.examined, of: o.classes })}
                      </td>
                      <td data-label=${this.t('inst.reports.column.mastered')}>
                        ${o.result?.shares ? html`<span class="ia-pill ${o.result.shares.mastered >= 5000 ? 'p4-ok' : 'p4-warn'}">${this.pct(o.result.shares.mastered / 10_000)}</span>${instTip(k => this.t(k), this.t('inst.programme.source', { exams: o.result.fromExams ?? 0, practice: o.result.fromPractice ?? 0 }))}` : o.result?.hidden ? why(o.result.hidden) : html`<span class="ia-muted">${this.t('inst.programme.state.none')}</span>`}
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>
          ${note}`;
      })}
    </section>`;
  }

  /** B: the misconceptions that persist, the most widely seen first (the server's order), each with a way to the library */
  #misconceptions(all: readonly Misconception[], why: (h: string | undefined) => TemplateResult): TemplateResult {
    const c = this.ctx;
    const words = instWords(this.i18n, c);
    const library = c?.can('owner', 'admin', 'teacher', 'staff') ?? false;
    const rows = persisting(all);
    return html`<h2>${this.t('inst.programme.mis.title')}</h2>
      <p class="ia-muted">${this.t('inst.programme.mis.lead')}</p>
      ${
        rows.length
          ? html`<ul class="ia-list rp-mis">
              ${rows.map(
                m =>
                  html`<li class="ia-card rp-mis-item" data-code=${m.code}>
                    <b>${codeWords(m.code)}</b>
                    ${
                      m.hidden || m.seen === undefined
                        ? why(m.hidden)
                        : html`<span class="ia-row ia-muted rp-mis-what"
                            ><span
                              >${this.t('inst.programme.mis.where', { n: m.classes ?? 0, of: m.ofClasses ?? 0, classesWord: words['classesWord'] ?? '' })}
                              ·
                              ${
                                m.stillFew
                                  ? this.t('inst.programme.mis.stillFew')
                                  : this.t('inst.programme.mis.still', { share: this.pct((m.stillShare ?? 0) / 10_000) })
                              }</span
                            >${instTip(
                              k => this.t(k),
                              m.stillFew
                                ? this.t('inst.programme.mis.stillFewTip', { seen: m.seen })
                                : this.t('inst.programme.mis.stillTip', { still: m.still ?? 0, seen: m.seen }),
                            )}</span
                          >`
                    }
                    ${
                      library && c
                        ? html`<a class="ia-btn rp-act" href=${c.href('course.library', {}, { misconception: m.code })}
                            >${icon('forward')}<span>${this.t('inst.programme.mis.activities')}</span></a
                          >`
                        : nothing
                    }
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-muted" data-state="none">
              ${this.t(all.length ? 'inst.programme.mis.allResolved' : 'inst.programme.mis.none')}
            </p>`
      }`;
  }

  /** C's third tab: the policies in force, stretch by stretch, and the change in the share mastered meanwhile */
  #policies(rows: readonly Policy[], why: (h: string | undefined) => TemplateResult): TemplateResult {
    const name = (id: string): string => {
      if (id === 'catalogue-defaults') return this.t('inst.programme.pol.defaults');
      const [n = id, v] = id.split('@');
      return v ? `${codeWords(n)} · ${v}` : codeWords(n);
    };
    return html`<h2>${this.t('inst.programme.pol.title')}</h2>
      <p class="ia-muted">${this.t('inst.programme.pol.lead')}</p>
      ${
        rows.length
          ? html`<ul class="ia-list rp-pol">
              ${rows.map(
                p =>
                  html`<li class="ia-card rp-pol-item" data-policy=${p.policy}>
                    <b>${name(p.policy)}</b>
                    <span class="ia-muted">${this.t('inst.programme.pol.since', { when: this.date(p.from) })}</span>
                    ${
                      p.hidden || p.startBp === undefined || p.endBp === undefined
                        ? why(p.hidden)
                        : html`<span
                            >${this.t('inst.programme.pol.change', {
                              from: this.pct(p.startBp / 10_000),
                              to: this.pct(p.endBp / 10_000),
                              weeks: p.weeks,
                            })}
                            <span class="ia-pill ${p.endBp >= p.startBp ? 'p4-ok' : 'p4-warn'}"
                              >${this.t('inst.programme.pol.points', {
                                change: Math.round(Math.abs(p.endBp - p.startBp) / 100),
                                sign: p.endBp >= p.startBp ? '+' : '−',
                              })}</span
                            ></span
                          >`
                    }
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-muted" data-state="none">${this.t('inst.programme.pol.none')}</p>`
      }`;
  }
}
