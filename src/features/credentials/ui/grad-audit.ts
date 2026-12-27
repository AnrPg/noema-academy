/**
 * #/inst/grad/audit — the learner's degree audit (docs/adr/101, 103): what is done and what is missing, from the same rules
 * that decide graduation. The owner chose Progress per requirement (B: a ring for the degree and a bar for each
 * requirement) and asked for the Map of semesters (C: done, this semester, still to take) as another view.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredCheckProgressOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { Explained, Missing } from '../../../contracts/graduation.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { bar, ring } from '../../../ui/screens/inst/p5-kit.ts';
import { GradScreen, loadGradCatalogue, requirements, type AuditRow, type GradCatalogue } from './grad-kit.ts';

type Courses = CredCheckProgressOutput['courses'];

export class GradAudit extends GradScreen {
  #data = new InstLoad(this, async ctx => {
    const [cat, audit] = await Promise.all([loadGradCatalogue(ctx), ctx.ops.credCheckProgress({ tenantId: ctx.tenant.id })]);
    return { cat, audit };
  });

  #progress(cat: GradCatalogue, a: AuditRow): TemplateResult {
    const tree = a.tree as unknown as Explained | undefined;
    const missing = (a.missing ?? []) as unknown as Missing[];
    return html`<div class="ia-row gr-sum">
        ${ring(a.progress, this.w('audit.ring', { n: Math.round(a.progress / 100) }))}
        <div>
          <b>${a.met ? this.w('audit.met') : this.w('audit.left', { n: this.num(a.ectsLeft ?? 0) })}</b>
          <p class="ia-muted">
            ${this.w('audit.intake', { year: a.intakeYear ?? '' })} ${instTip(k => this.t(k), this.w('audit.intakeTip'))}
          </p>
        </div>
      </div>
      <div class="p5-bar-wrap gr-reqs">
        ${requirements(tree).map(r =>
          bar(
            this.auditName(cat, r),
            r.progress,
            r.met ? this.w('audit.done') : this.measureWords(r),
            r.met,
            r.missing.length && !r.met
              ? html`<span class="ia-muted">${this.i18n.format.list(r.missing.slice(0, 4).map(m => this.missingWords(cat, m)))}</span>`
              : nothing,
          ),
        )}
      </div>
      ${missing.length ? html`<p class="ia-muted gr-missing">${this.w('audit.missingCount', { n: missing.length })}</p>` : nothing}`;
  }

  #map(cat: GradCatalogue, a: AuditRow, courses: Courses): TemplateResult {
    const p = cat.programmes.find(x => x.id === a.programmeId);
    if (!p) return html``;
    const state = (id: string) => {
      const mine = courses.filter(c => c.courseId === id);
      if (mine.some(c => c.completed)) return 'done';
      if (mine.some(c => c.state === 'active')) return 'now';
      return 'open';
    };
    const sems = [...new Set(p.courses.map(c => c.semester ?? 0))].sort((x, y) => x - y);
    return html`<div class="p5-sem gr-map">
        ${sems.map(s => {
          const list = p.courses.filter(c => (c.semester ?? 0) === s);
          return html`<div data-semester=${s}>
            <b>${s ? this.w('map.semester', { n: s }) : this.w('map.any')}</b>
            ${list.map(x => {
              const st = state(x.courseId);
              const c = cat.courses.get(x.courseId);
              return html`<span
                class="p5-chip ${st === 'done' ? 'p5-ok' : st === 'now' ? 'p5-now' : x.kind === 'elective' ? '' : 'p5-warn'}"
                data-state=${st}
                >${st === 'done' ? icon('check') : nothing}${c?.code ?? '?'}${x.kind === 'elective' ? ' · ' + this.w('map.elective') : ''}<span
                  class="ia-vh"
                >
                  · ${this.w('map.' + st)}</span
                ></span
              >`;
            })}
          </div>`;
        })}
      </div>
      <p class="ia-muted">${this.w('map.legend')}</p>`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-p5 gr-audit">
      <div class="ia-head">
        <h1>${this.w('audit.title')}</h1>
        <a class="ia-btn gr-whatif" href=${this.ctx.href('grad.whatif')}>${icon('regenerate')}<span>${this.w('audit.whatIf')}</span></a>
      </div>
      ${this.#data.render(
        this.i18n,
        ({ cat, audit }) =>
          html`${this.views('grad.audit', [
            { key: 'progress', label: this.w('view.progress'), icon: 'progress' },
            { key: 'map', label: this.w('view.map'), icon: 'map' },
          ])}
          ${audit.audits.map(a => {
            const p = cat.programmes.find(x => x.id === a.programmeId);
            return html`<section class="ia-list gr-prog" data-programme=${p?.code ?? ''}>
              ${audit.audits.length > 1 ? html`<h2>${p?.name ?? ''}</h2>` : nothing}
              ${
                a.unavailable
                  ? html`<p class="ia-muted">${this.w('audit.' + a.unavailable)}</p>`
                  : this.view === 'map'
                    ? this.#map(cat, a, audit.courses)
                    : this.#progress(cat, a)
              }
            </section>`;
          })}`,
        { when: v => !v.audit.audits.length, text: this.w('audit.noProgramme') },
      )}
    </section>`;
  }
}
