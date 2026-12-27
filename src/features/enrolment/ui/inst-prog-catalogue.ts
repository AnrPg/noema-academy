/**
 * #/inst/prog/catalogue — the catalogue of courses and the term's sections (docs/adr/103). The owner chose the Searchable
 * list (A) and asked for the Week of sections (B) and By year and kind (C) as other views, all with filters, grouping and
 * sorting: what a person may ask of a catalogue — passed, in progress, not passed, waiting, not taken yet (a learner);
 * compulsory, elective, outside the programme; offered this term, with free seats, prerequisites met; retired; from
 * other departments; with or without a kind of work (project, lab, exam …).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instEmpty } from '../../../ui/screens/inst/kit.ts';
import {
  loadCatalogue,
  missingFor,
  ProgScreen,
  standingOf,
  WEEKDAYS,
  type Catalogue,
  type Course,
  type Programme,
  type Section,
  type Standing,
} from './inst-prog-kit.ts';

const COMPONENTS = ['lecture', 'tutorial', 'lab', 'seminar', 'project', 'fieldwork', 'coursework', 'exam', 'thesis'] as const;
/** the questions a filter chip asks; a learner's own standing first */
const STANDING_CHIPS: readonly Standing[] = ['passed', 'active', 'notPassed', 'waiting', 'open'];
const PLAN_CHIPS = ['compulsory', 'elective', 'outside'] as const;
const OFFER_CHIPS = ['offered', 'freeSeats', 'ready', 'retired', 'otherDept'] as const;
const GROUPS = ['none', 'semester', 'kind', 'dept', 'standing'] as const;
const SORTS = ['code', 'title', 'ects', 'semester', 'seats'] as const;
type Group = (typeof GROUPS)[number];
type Sort = (typeof SORTS)[number];

interface Row {
  readonly course: Course;
  readonly kind: 'compulsory' | 'elective' | 'outside';
  readonly semester: number | null;
  readonly sections: readonly Section[];
  readonly free: number;
  readonly standing: Standing;
}

export class ProgCatalogue extends ProgScreen {
  static override properties = {
    ...ProgScreen.properties,
    q: { state: true },
    programmeId: { state: true },
    chips: { state: true },
    component: { state: true },
    hasComponent: { state: true },
    group: { state: true },
    sort: { state: true },
  };
  declare q: string;
  declare programmeId: string;
  declare chips: ReadonlySet<string>;
  declare component: string;
  declare hasComponent: 'has' | 'hasnt';
  declare group: Group;
  declare sort: Sort;
  #data = new InstLoad(this, loadCatalogue);
  /** the filters stay open once the person opened them, whatever they pick */
  #filtersOpen = false;

  constructor() {
    super();
    this.q = '';
    this.programmeId = '';
    this.chips = new Set();
    this.component = '';
    this.hasComponent = 'has';
    this.group = 'none';
    this.sort = 'code';
  }

  #programme(cat: Catalogue): Programme | undefined {
    const mine = cat.progress?.programmes[0]?.programmeId;
    return cat.programmes.find(p => p.id === (this.programmeId || mine)) ?? cat.programmes[0];
  }

  #rows(cat: Catalogue, prog: Programme | undefined): Row[] {
    return cat.courses.map(course => {
      const at = prog?.courses.find(x => x.courseId === course.id);
      const sections = cat.sections.filter(s => s.courseId === course.id);
      return {
        course,
        kind: at?.kind ?? 'outside',
        semester: at?.semester ?? null,
        sections,
        free: sections.reduce((n, s) => n + s.free, 0),
        standing: cat.progress ? standingOf(cat, course.id) : 'open',
      };
    });
  }

  #filter(cat: Catalogue, prog: Programme | undefined, rows: Row[]): Row[] {
    const q = this.q.trim().toLowerCase();
    const has = (k: string): boolean => this.chips.has(k);
    const standings = STANDING_CHIPS.filter(has);
    const plans = PLAN_CHIPS.filter(has);
    return rows.filter(r => {
      const c = r.course;
      if (q && !`${c.code} ${c.title} ${this.unitName(cat, c.unitId)}`.toLowerCase().includes(q)) return false;
      if (standings.length && !standings.includes(r.standing)) return false;
      if (plans.length && !plans.includes(r.kind)) return false;
      if (has('offered') && !r.sections.length) return false;
      if (has('freeSeats') && r.free <= 0) return false;
      if (has('ready') && missingFor(cat, c).length) return false;
      // a retired course shows with its filter, or when it is part of the learner's own record (review 1 S2-18)
      if (has('retired') ? c.status !== 'retired' : c.status === 'retired' && (r.standing === 'open' || r.standing === 'waiting'))
        return false;
      if (has('otherDept') && (!c.unitId || c.unitId === prog?.unitId)) return false;
      if (this.component) {
        const with_ = c.components.includes(this.component as Course['components'][number]);
        if (this.hasComponent === 'has' ? !with_ : with_) return false;
      }
      return true;
    });
  }

  #sorted(rows: Row[]): Row[] {
    const by: Record<Sort, (a: Row, b: Row) => number> = {
      code: (a, b) => a.course.code.localeCompare(b.course.code),
      title: (a, b) => a.course.title.localeCompare(b.course.title),
      ects: (a, b) => b.course.ects - a.course.ects,
      semester: (a, b) => (a.semester ?? 99) - (b.semester ?? 99),
      seats: (a, b) => b.free - a.free,
    };
    return [...rows].sort((a, b) => by[this.sort](a, b) || a.course.code.localeCompare(b.course.code));
  }

  #groupOf(cat: Catalogue, r: Row): string {
    switch (this.group) {
      case 'semester':
        return r.semester ? this.p('semester', { n: r.semester }) : this.p('semester.any');
      case 'kind':
        return this.p('kind.' + r.kind);
      case 'dept':
        return this.unitName(cat, r.course.unitId) || this.p('dept.none');
      case 'standing':
        return this.p('standing.' + r.standing);
      default:
        return '';
    }
  }

  #toggle(k: string): void {
    const next = new Set(this.chips);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    this.chips = next;
  }

  #chips(legend: string, keys: readonly string[], word: (k: string) => string): TemplateResult {
    return html`<fieldset class="pg-chips">
      <legend>${legend}</legend>
      ${keys.map(
        k =>
          html`<button
            type="button"
            class="pg-chip"
            data-chip=${k}
            aria-pressed=${this.chips.has(k) ? 'true' : 'false'}
            @click=${() => {
              this.#toggle(k);
            }}
          >
            ${word(k)}
          </button>`,
      )}
    </fieldset>`;
  }

  #bar(cat: Catalogue, prog: Programme | undefined): TemplateResult {
    const n = this.chips.size + (this.component ? 1 : 0);
    return html`<div class="pg-bar">
        <div class="ia-field">
          <label for="pg-q">${this.p('cat.search')}</label>
          <input
            id="pg-q"
            type="search"
            .value=${this.q}
            @input=${(e: Event) => {
              this.q = (e.target as HTMLInputElement).value;
            }}
          />
        </div>
        ${
          cat.programmes.length > 1
            ? html`<div class="ia-field">
                <label for="pg-prog">${this.p('cat.programme')}</label>
                <select
                  id="pg-prog"
                  @change=${(e: Event) => {
                    this.programmeId = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${cat.programmes.map(p => html`<option value=${p.id} ?selected=${p.id === prog?.id}>${p.name}</option>`)}
                </select>
              </div>`
            : nothing
        }
        <div class="ia-field">
          <label for="pg-group">${this.p('cat.group')}</label>
          <select
            id="pg-group"
            @change=${(e: Event) => {
              this.group = (e.target as HTMLSelectElement).value as Group;
            }}
          >
            ${GROUPS.filter(g => (g !== 'standing' || cat.progress) && (g !== 'dept' || !cat.unitsHidden)).map(
              g => html`<option value=${g} ?selected=${g === this.group}>${this.p('cat.groupBy.' + g)}</option>`,
            )}
          </select>
        </div>
        <div class="ia-field">
          <label for="pg-sort">${this.p('cat.sort')}</label>
          <select
            id="pg-sort"
            @change=${(e: Event) => {
              this.sort = (e.target as HTMLSelectElement).value as Sort;
            }}
          >
            ${SORTS.map(s => html`<option value=${s} ?selected=${s === this.sort}>${this.p('cat.sortBy.' + s)}</option>`)}
          </select>
        </div>
      </div>
      <details
        class="pg-filters"
        ?open=${this.#filtersOpen || n > 0}
        @toggle=${(e: Event) => {
          this.#filtersOpen = (e.target as HTMLDetailsElement).open;
        }}
      >
        <summary class="ia-row">${icon('filter')}<span>${this.p('cat.filters', { n })}</span></summary>
        <div class="ia-list">
          ${cat.progress ? this.#chips(this.p('cat.mine'), STANDING_CHIPS, k => this.p('standing.' + k)) : nothing}
          ${this.#chips(this.p('cat.inProgramme'), PLAN_CHIPS, k => this.p('kind.' + k))}
          ${this.#chips(this.p('cat.offer'), cat.progress ? OFFER_CHIPS : OFFER_CHIPS.filter(k => k !== 'ready'), k => this.p('cat.chip.' + k))}
          <div class="pg-bar">
            <div class="ia-field">
              <label for="pg-comp">${this.p('cat.component')}</label>
              <select
                id="pg-comp"
                @change=${(e: Event) => {
                  this.component = (e.target as HTMLSelectElement).value;
                }}
              >
                <option value="" ?selected=${!this.component}>${this.p('cat.anyComponent')}</option>
                ${COMPONENTS.map(k => html`<option value=${k} ?selected=${k === this.component}>${this.p('component.' + k)}</option>`)}
              </select>
            </div>
            <div class="ia-field">
              <label for="pg-has">${this.p('cat.hasLabel')}</label>
              <select
                id="pg-has"
                ?disabled=${!this.component}
                @change=${(e: Event) => {
                  this.hasComponent = (e.target as HTMLSelectElement).value as 'has' | 'hasnt';
                }}
              >
                <option value="has" ?selected=${this.hasComponent === 'has'}>${this.p('cat.has')}</option>
                <option value="hasnt" ?selected=${this.hasComponent === 'hasnt'}>${this.p('cat.hasnt')}</option>
              </select>
            </div>
          </div>
          ${
            n
              ? html`<button
                  type="button"
                  class="ia-btn"
                  @click=${() => {
                    this.chips = new Set();
                    this.component = '';
                  }}
                >
                  ${icon('close')}<span>${this.p('cat.clear')}</span>
                </button>`
              : nothing
          }
        </div>
      </details>`;
  }

  #extra(r: Row): TemplateResult {
    return html`${r.kind !== 'outside' ? html`<span>${this.p('kind.' + r.kind)}</span>` : nothing}${
      r.sections.length
        ? html`<span>${this.p('cat.sections', { n: r.sections.length, free: r.free })}</span>`
        : html`<span>${this.p('cat.notOffered')}</span>`
    }`;
  }

  #grouped(cat: Catalogue, rows: Row[], each: (rs: Row[]) => TemplateResult): TemplateResult {
    // no department to name (the unit tree was refused, review 1 S2-20): no grouping by department
    if (this.group === 'none' || (this.group === 'dept' && cat.unitsHidden)) return each(rows);
    const keys = [...new Set(rows.map(r => this.#groupOf(cat, r)))];
    return html`${keys.map(
      k =>
        html`<section class="pg-group" data-group=${k}>
          <h2>${k}</h2>
          ${each(rows.filter(r => this.#groupOf(cat, r) === k))}
        </section>`,
    )}`;
  }

  #list(cat: Catalogue, rows: Row[]): TemplateResult {
    return this.#grouped(
      cat,
      rows,
      rs =>
        html`<ul class="ia-list">
          ${rs.map(r => html`<li>${this.courseButton(cat, r.course, this.#extra(r))}</li>`)}
        </ul>`,
    );
  }

  #week(cat: Catalogue, rows: Row[]): TemplateResult {
    const ids = new Set(rows.map(r => r.course.id));
    const secs = cat.sections.filter(s => ids.has(s.courseId));
    const days = WEEKDAYS.filter(d => d <= 5 || secs.some(s => s.slots.some(x => x.weekday === d)));
    return html`<div class="pg-week">
      ${days.map(d => {
        const slots = secs
          .flatMap(s => s.slots.filter(x => x.weekday === d).map(x => ({ s, x })))
          .sort((a, b) => a.x.starts.localeCompare(b.x.starts));
        return html`<section class="pg-day" data-day=${d}>
          <h2>${this.p('weekday.' + String(d))}</h2>
          ${
            slots.length
              ? slots.map(({ s, x }) => {
                  const c = cat.byId.get(s.courseId);
                  return html`<button
                    type="button"
                    class="pg-slot"
                    data-section=${s.classId}
                    @click=${() => {
                      this.open = s.courseId;
                    }}
                  >
                    <span class="pg-code">${x.starts}–${x.ends}</span>
                    <b>${c?.code ?? ''} · ${c?.title ?? ''}</b>
                    <span class="pg-meta">${this.p(s.free ? 'seats.free' : 'seats.full', { n: s.free, of: s.places })}</span>
                  </button>`;
                })
              : html`<p class="ia-muted">${this.p('week.free')}</p>`
          }
        </section>`;
      })}
    </div>`;
  }

  #years(cat: Catalogue, rows: Row[]): TemplateResult {
    const yearOf = (r: Row): number => (r.semester ? Math.ceil(r.semester / 2) : 0);
    const years = [...new Set(rows.map(yearOf))].sort((a, b) => (a || 99) - (b || 99));
    return html`<div class="pg-board">
      ${years.map(y => {
        const inYear = rows.filter(r => yearOf(r) === y);
        return html`<section class="pg-col" data-year=${y}>
          <h2>${y ? this.p('year', { n: y }) : this.p('year.none')}</h2>
          ${(['compulsory', 'elective', 'outside'] as const).map(k => {
            const items = inYear.filter(r => r.kind === k);
            return items.length
              ? html`<div class="pg-group">
                  <span class="ia-muted">${this.p('kind.' + k)}</span>
                  ${items.map(r => this.courseButton(cat, r.course, this.#extra(r)))}
                </div>`
              : nothing;
          })}
        </section>`;
      })}
    </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-catalogue">
      ${this.termHead(this.p('catalogue.title'), 'prog.catalogue', this.#data.value)}
      ${this.#data.render(this.i18n, cat => {
        const prog = this.#programme(cat);
        const rows = this.#sorted(this.#filter(cat, prog, this.#rows(cat, prog)));
        return html`${this.views('prog.catalogue', [
            { key: 'list', label: this.p('view.list'), icon: 'search' },
            { key: 'week', label: this.p('view.week'), icon: 'calendar' },
            { key: 'years', label: this.p('view.years'), icon: 'cards' },
          ])}
          ${this.#bar(cat, prog)}
          <p class="ia-muted" role="status">${this.p('cat.count', { n: rows.length, of: cat.courses.length })}</p>
          <div class="pg-view" data-view=${this.view}>
            ${
              rows.length
                ? this.view === 'week'
                  ? this.#week(cat, rows)
                  : this.view === 'years'
                    ? this.#years(cat, rows)
                    : this.#list(cat, rows)
                : instEmpty(this.p('cat.none'))
            }
          </div>
          ${this.courseDialog(cat)}`;
      })}
    </section>`;
  }
}
