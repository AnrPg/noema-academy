/**
 * #/inst/prog — the programmes; #/inst/prog/programme/:programmeId — one programme; #/inst/prog/mine — the learner's own
 * (docs/adr/103). The owner chose the Outline (A) and asked for the Semester board (B) and the Table (C) as other views of
 * it; a course opens over the page with its details and its prerequisites upstream and downstream. A learner sees their
 * standing on each course and the ECTS they earned.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, instEmpty } from '../../../ui/screens/inst/kit.ts';
import { loadCatalogue, ProgScreen, standingOf, type Catalogue, type Course, type Programme } from './inst-prog-kit.ts';

type Entry = Programme['courses'][number] & { readonly course: Course };

const entries = (cat: Catalogue, p: Programme): Entry[] =>
  p.courses.flatMap(x => {
    const course = cat.byId.get(x.courseId);
    return course ? [{ ...x, course }] : [];
  });

export class ProgProgrammes extends ProgScreen {
  #data = new InstLoad(this, loadCatalogue);

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-programmes">
      <div class="ia-head"><h1>${this.p('programmes.title')}</h1></div>
      ${this.#data.render(
        this.i18n,
        cat =>
          html`<ul class="ia-list">
            ${cat.programmes.map(p => {
              const list = entries(cat, p);
              const electives = list.filter(e => e.kind === 'elective').length;
              return html`<li>
                <a class="ia-item ia-card" data-programme=${p.code} href=${c.href('prog.programme', { programmeId: p.id })}>
                  <span class="ia-row"
                    ><span class="pg-code">${p.code}</span
                    ><b>${p.name}</b
                    >${p.status === 'retired' ? html`<span class="ia-pill pg-warn">${this.p('retired')}</span>` : nothing}</span
                  >
                  <span class="pg-meta">
                    <span>${this.ects(p.ects)}</span>
                    <span>${this.p('programmes.courses', { n: list.length, electives })}</span>
                    ${p.unitId && this.unitName(cat, p.unitId) ? html`<span>${this.unitName(cat, p.unitId)}</span>` : nothing}
                  </span>
                </a>
              </li>`;
            })}
          </ul>`,
        { when: cat => !cat.programmes.length, text: this.p('programmes.empty') },
      )}
    </section>`;
  }
}

/** one programme in the three views the owner asked for */
export class ProgProgramme extends ProgScreen {
  #data = new InstLoad(this, loadCatalogue);

  /** the programme shown: the route's, or the learner's own (prog.mine) */
  protected pick(cat: Catalogue): Programme | undefined {
    const id = this.ctx?.params['programmeId'];
    return cat.programmes.find(p => p.id === id);
  }

  #extra(cat: Catalogue, e: Entry): TemplateResult {
    return html`<span>${this.p('kind.' + e.kind)}</span>${
        e.course.prerequisites.length
          ? html`<span
              >${this.p('needsList', { list: this.i18n.format.list(e.course.prerequisites.map(x => cat.byId.get(x)?.code ?? '')) })}</span
            >`
          : nothing
      }`;
  }

  #outline(cat: Catalogue, p: Programme): TemplateResult {
    const list = entries(cat, p);
    const groups: { key: string; title: string; note?: string; items: Entry[] }[] = [
      { key: 'compulsory', title: this.p('kind.compulsory'), items: list.filter(e => e.kind === 'compulsory') },
      ...p.groups.map(g => ({
        key: g.key,
        title: g.name,
        ...(g.minEcts ? { note: this.p('group.min', { n: this.i18n.format.number(g.minEcts) }) } : {}),
        items: list.filter(e => e.kind === 'elective' && e.group === g.key),
      })),
      {
        key: 'other',
        title: this.p('kind.elective'),
        items: list.filter(e => e.kind === 'elective' && !p.groups.some(g => g.key === e.group)),
      },
    ].filter(g => g.items.length);
    return html`${groups.map(
      g =>
        html`<section class="pg-group" data-group=${g.key}>
          <h2 class="ia-row">${g.title}${g.note ? html`<span class="ia-muted">${g.note}</span>` : nothing}</h2>
          <ul class="ia-list">
            ${g.items
              .sort((a, b) => (a.semester ?? 99) - (b.semester ?? 99) || a.course.code.localeCompare(b.course.code))
              .map(
                e =>
                  html`<li>
                    ${this.courseButton(cat, e.course, html`${e.semester ? html`<span>${this.p('semester', { n: e.semester })}</span>` : nothing}${this.#extra(cat, e)}`)}
                  </li>`,
              )}
          </ul>
        </section>`,
    )}`;
  }

  #board(cat: Catalogue, p: Programme): TemplateResult {
    const list = entries(cat, p);
    const sems = [...new Set(list.map(e => e.semester ?? 0))].sort((a, b) => (a || 99) - (b || 99));
    return html`<div class="pg-board">
      ${sems.map(s => {
        const items = list.filter(e => (e.semester ?? 0) === s);
        const sum = items.reduce((n, e) => n + e.course.ects, 0);
        return html`<section class="pg-col" data-semester=${s}>
          <h2 class="ia-row">
            <span>${s ? this.p('semester', { n: s }) : this.p('semester.any')}</span><span class="ia-muted">${this.ects(sum)}</span>
          </h2>
          ${items.map(e => this.courseButton(cat, e.course, html`<span>${this.p('kind.' + e.kind)}</span>`))}
        </section>`;
      })}
    </div>`;
  }

  #table(cat: Catalogue, p: Programme): TemplateResult {
    const list = entries(cat, p).sort((a, b) => (a.semester ?? 99) - (b.semester ?? 99) || a.course.code.localeCompare(b.course.code));
    const learner = !!cat.progress;
    return html`<table class="pg-table">
      <caption class="ia-vh">
        ${p.name}
      </caption>
      <thead>
        <tr>
          <th scope="col">${this.p('col.course')}</th>
          <th scope="col">${this.p('col.ects')}</th>
          <th scope="col">${this.p('col.kind')}</th>
          <th scope="col">${this.p('col.semester')}</th>
          <th scope="col">${this.p('col.needs')}</th>
          ${learner ? html`<th scope="col">${this.p('col.standing')}</th>` : nothing}
        </tr>
      </thead>
      <tbody>
        ${list.map(
          e =>
            html`<tr data-course=${e.course.code}>
              <th scope="row">
                <button
                  type="button"
                  class="ia-link"
                  @click=${() => {
                    this.open = e.course.id;
                  }}
                >
                  ${e.course.code} · ${e.course.title}
                </button>
              </th>
              <td data-label=${this.p('col.ects')}>${this.i18n.format.number(e.course.ects)}</td>
              <td data-label=${this.p('col.kind')}>
                ${this.p('kind.' + e.kind)}${e.group ? ' · ' + (p.groups.find(g => g.key === e.group)?.name ?? '') : ''}
              </td>
              <td data-label=${this.p('col.semester')}>${e.semester ?? '—'}</td>
              <td data-label=${this.p('col.needs')}>${e.course.prerequisites.map(x => cat.byId.get(x)?.code ?? '').join(', ') || '—'}</td>
              ${learner ? html`<td data-label=${this.p('col.standing')}>${this.standingPill(standingOf(cat, e.course.id))}</td>` : nothing}
            </tr>`,
        )}
      </tbody>
    </table>`;
  }

  /** what a learner has earned in it */
  #earned(cat: Catalogue, p: Programme): TemplateResult | typeof nothing {
    if (!cat.progress) return nothing;
    const earned = cat.progress.ectsEarned;
    return html`<div class="ia-card pg-earned">
      <span class="ia-row"
        ><b>${this.p('mine.earned', { n: this.i18n.format.number(earned), of: this.i18n.format.number(p.ects) })}</b></span
      >
      <meter
        class="pg-meter"
        min="0"
        max=${p.ects}
        .value=${earned}
        aria-label=${this.p('mine.earned', { n: this.i18n.format.number(earned), of: this.i18n.format.number(p.ects) })}
      ></meter>
    </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-programme">
      ${this.#data.render(this.i18n, cat => {
        const p = this.pick(cat);
        if (!p) return html`${this.failedHead()}${instEmpty(this.p(cat.progress ? 'mine.none' : 'programme.notFound'))}`;
        return html`<div class="ia-head">
            <h1>${p.name}</h1>
            <span class="pg-meta"
              ><span>${p.code}</span><span>${this.ects(p.ects)}</span
              ><span>${this.p('programme.perTerm', { n: this.i18n.format.number(p.maxTermEcts) })}</span></span
            >
          </div>
          ${this.#earned(cat, p)}
          ${this.views('prog.programme', [
            { key: 'outline', label: this.p('view.outline'), icon: 'list' },
            { key: 'board', label: this.p('view.board'), icon: 'cards' },
            { key: 'table', label: this.p('view.table'), icon: 'doc' },
          ])}
          <div class="pg-view" data-view=${this.view}>
            ${this.view === 'board' ? this.#board(cat, p) : this.view === 'table' ? this.#table(cat, p) : this.#outline(cat, p)}
          </div>
          ${this.courseDialog(cat)}`;
      })}
    </section>`;
  }
}

/** the learner's own programme (Grades › My programme) */
export class ProgMine extends ProgProgramme {
  protected override pick(cat: Catalogue): Programme | undefined {
    const mine = cat.progress?.programmes.find(x => !x.until) ?? cat.progress?.programmes[0];
    return mine ? cat.programmes.find(p => p.id === mine.programmeId) : undefined;
  }
}
