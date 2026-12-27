/**
 * What the screens of "prog" share (docs/adr/093, 094, 103): their base (words under inst.prog.*, the area's sheet, the
 * view switch kept per page), the catalogue read once per screen (courses, programmes, the term's sections, the
 * departments, a learner's progress), a learner's standing in a course, the prerequisites upstream and downstream of a
 * course, a week of sections, and the course's details over the page (a native dialog).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type {
  EnrolGetProgrammeProgressOutput,
  EnrolListApplicationsOutput,
  EnrolListCoursesOutput,
  EnrolListProgrammesOutput,
  EnrolListSectionsOutput,
  OrgGetTreeOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstViewsScreen } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';

export type Course = EnrolListCoursesOutput['courses'][number];
export type Programme = EnrolListProgrammesOutput['programmes'][number];
export type Section = EnrolListSectionsOutput['sections'][number];
export type Unit = OrgGetTreeOutput['units'][number];
export type Progress = EnrolGetProgrammeProgressOutput;
export type Waiting = EnrolListApplicationsOutput['applications'][number];
/** a learner's standing in a course */
export type Standing = 'passed' | 'active' | 'waiting' | 'notPassed' | 'open';

/** a term of the institution's calendar (org.get_calendar, a period of kind term) */
export interface Term {
  readonly id: string;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
}
/** the registration window (enrol.get_registration_settings, the office's) */
export interface RegistrationWindow {
  readonly opens: string;
  readonly closes: string;
}

/**
 * The term a page shows when its address names none (review 1 S2-02): while the registration window is open, the term it
 * registers for (the first that starts on or after the day it opens, else the one it opens in); else the calendar's open
 * term, the term today is in, the next one, the last one. Days are YYYY-MM-DD.
 */
export function defaultTerm(terms: readonly Term[], today: string, current: string | null, window: RegistrationWindow | null): Term | null {
  return (
    registeringTerm(terms, today, window) ??
    terms.find(t => t.id === current) ??
    terms.find(t => t.startsOn <= today && today <= t.endsOn) ??
    terms.find(t => t.startsOn > today) ??
    terms.at(-1) ??
    null
  );
}

/** the term an open registration window registers for (the first to start after it opens, else the one it opens in) */
export function registeringTerm(terms: readonly Term[], today: string, window: RegistrationWindow | null): Term | null {
  if (!window || today < window.opens || window.closes < today) return null;
  return terms.find(t => t.startsOn >= window.opens) ?? terms.find(t => t.startsOn <= window.opens && window.opens <= t.endsOn) ?? null;
}

export interface Catalogue {
  /** the calendar's terms, in order, and the one the page shows (its address's ?term=, else defaultTerm); none: no calendar */
  readonly terms: readonly Term[];
  readonly term: Term | null;
  /** the institution's registration window: the office's settings, or a learner's progress (review 2 S2-R2-08) */
  readonly window: RegistrationWindow | null;
  /** the term the window registers for while it is open, marked in the term picker */
  readonly registering: Term | null;
  readonly courses: readonly Course[];
  readonly byId: ReadonlyMap<string, Course>;
  readonly programmes: readonly Programme[];
  readonly sections: readonly Section[];
  readonly units: ReadonlyMap<string, Unit>;
  /** the tree could not be read (not this person's to read): departments are named by their code */
  readonly unitsHidden: boolean;
  /** the learner's progress and waiting lists (null: not a learner) */
  readonly progress: Progress | null;
  readonly waiting: readonly Waiting[];
}

/** the catalogue as this person may read it, with the sections of one term (the address's ?term=, else defaultTerm) */
export async function loadCatalogue(ctx: InstContext): Promise<Catalogue> {
  const tenantId = ctx.tenant.id;
  const learner = ctx.can('learner');
  const office = ctx.can('owner', 'admin', 'staff');
  const [courses, programmes, tree, progress, waiting, cal, settings] = await Promise.all([
    ctx.ops.enrolListCourses({ tenantId }),
    ctx.ops.enrolListProgrammes({ tenantId }),
    ctx.ops.orgGetTree({ tenantId }).then(
      r => r.units,
      () => null, // unread (any member may read it, org.get_tree): no department to name, so no grouping by department
    ),
    learner ? ctx.ops.enrolGetProgrammeProgress({ tenantId }) : Promise.resolve(null),
    learner
      ? ctx.ops
          .enrolListApplications({ tenantId, mine: true })
          .then(r => r.applications.filter(a => a.kind === 'registration' && (a.status === 'waitlisted' || a.status === 'submitted')))
      : Promise.resolve([] as Waiting[]),
    ctx.ops.orgGetCalendar({ tenantId }),
    office ? ctx.ops.enrolGetRegistrationSettings({ tenantId }) : Promise.resolve(null),
  ]);
  const terms = cal.periods
    .filter(x => x.kind === 'term')
    .map(x => ({ id: x.id, name: x.name, startsOn: x.startsOn, endsOn: x.endsOn }))
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const window = settings?.effective.window ?? progress?.registrationWindow ?? null;
  const asked = ctx.query['term'];
  const term = terms.find(t => t.id === asked) ?? defaultTerm(terms, cal.today, cal.currentTerm ?? null, window);
  const registering = registeringTerm(terms, cal.today, window);
  const sections = await ctx.ops.enrolListSections({ tenantId, ...(term ? { termId: term.id } : {}) });
  return {
    terms,
    term,
    window,
    registering,
    courses: courses.courses,
    byId: new Map(courses.courses.map(c => [c.id, c])),
    programmes: programmes.programmes,
    sections: sections.sections,
    units: new Map((tree ?? []).map(u => [u.id, u])),
    unitsHidden: tree === null,
    progress,
    waiting: waiting.filter(w => !term || sections.sections.some(s => s.classId === w.classId)),
  };
}

/** the learner's courses in progress in the term shown (their sections are the term's) */
export const activeInTerm = (cat: Catalogue): Progress['courses'] =>
  (cat.progress?.courses ?? []).filter(c => c.state === 'active' && (!cat.term || cat.sections.some(s => s.classId === c.classId)));

/** a learner's standing in a course (what the progress and their waiting lists say) */
export function standingOf(cat: Catalogue, courseId: string): Standing {
  const mine = (cat.progress?.courses ?? []).filter(c => c.courseId === courseId);
  if (mine.some(c => c.completed)) return 'passed';
  if (mine.some(c => c.state === 'active')) return 'active';
  const sectionIds = new Set(cat.sections.filter(s => s.courseId === courseId).map(s => s.classId));
  if (cat.waiting.some(w => w.classId && sectionIds.has(w.classId))) return 'waiting';
  if (mine.length) return 'notPassed';
  return 'open';
}

/** the courses needed before this one, level by level (nearest first) */
export function upstream(cat: Catalogue, id: string): Course[][] {
  const levels: Course[][] = [];
  const seen = new Set([id]);
  let now = [id];
  while (now.length) {
    const next: Course[] = [];
    for (const c of now)
      for (const p of cat.byId.get(c)?.prerequisites ?? []) {
        const pc = cat.byId.get(p);
        if (pc && !seen.has(p)) {
          seen.add(p);
          next.push(pc);
        }
      }
    if (next.length) levels.push(next);
    now = next.map(c => c.id);
  }
  return levels;
}

/** the courses this one opens, level by level (nearest first) */
export function downstream(cat: Catalogue, id: string): Course[][] {
  const levels: Course[][] = [];
  const seen = new Set([id]);
  let now = [id];
  while (now.length) {
    const next = cat.courses.filter(c => !seen.has(c.id) && c.prerequisites.some(p => now.includes(p)));
    for (const c of next) seen.add(c.id);
    if (next.length) levels.push(next);
    now = next.map(c => c.id);
  }
  return levels;
}

/** the prerequisites of a course a learner has not passed */
export const missingFor = (cat: Catalogue, c: Course): Course[] =>
  c.prerequisites.map(p => cat.byId.get(p)).filter((x): x is Course => !!x && standingOf(cat, x.id) !== 'passed');

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const minutes = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
/** two sections meet at the same time */
export const clash = (a: Section, b: Section): boolean =>
  a.classId !== b.classId &&
  a.slots.some(x =>
    b.slots.some(y => x.weekday === y.weekday && minutes(x.starts) < minutes(y.ends) && minutes(y.starts) < minutes(x.ends)),
  );

export const PROG_CSS = css`
  .ia-prog .pg-head {
    flex-wrap: wrap;
    gap: 6px 12px;
  }
  .ia-prog .pg-term {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
  }
  .ia-prog .pg-term label {
    flex: none;
    white-space: nowrap;
  }
  .ia-prog .pg-term select {
    min-height: 44px;
    min-width: 0;
    max-width: 100%;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-prog.pg-detail {
    display: grid;
    gap: 12px;
  }
  .ia-prog .pg-h3 {
    margin: 0 0 6px;
    font-size: 1rem;
  }
  .ia-prog .pg-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px;
  }
  .ia-prog .pg-bar .ia-field {
    flex: 1 1 140px;
    min-width: 0;
  }
  .ia-prog .pg-bar select,
  .ia-prog .pg-bar input {
    width: 100%;
  }
  .ia-prog .pg-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .ia-prog .pg-chips legend {
    margin-block-end: 4px;
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-prog .pg-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 36px;
    padding: 4px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .ia-prog .pg-chip[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-prog .pg-course {
    display: grid;
    gap: 2px;
    width: 100%;
    text-align: start;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .ia-prog .pg-course .pg-code {
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }
  .ia-prog .pg-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-prog .ia-pill.pg-passed {
    background: var(--ok-soft, #e6f4ea);
    color: var(--ok-text, #1e6b37);
  }
  .ia-prog .ia-pill.pg-active {
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-prog .ia-pill.pg-waiting,
  .ia-prog .ia-pill.pg-warn {
    background: var(--warn-soft, #fdf1dc);
    color: var(--warn-text, #7a4a00);
  }
  .ia-prog .ia-pill.pg-notPassed,
  .ia-prog .ia-pill.pg-bad {
    background: var(--bad-soft, #fbe7e6);
    color: var(--bad-text, #a3251f);
  }
  .ia-prog .pg-board {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 10px;
  }
  .ia-prog .pg-col {
    display: grid;
    align-content: start;
    gap: 6px;
    padding: 10px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
  }
  .ia-prog .pg-col h2,
  .ia-prog .pg-group h2 {
    margin: 0;
    font-size: 0.95rem;
  }
  .ia-prog .pg-group {
    display: grid;
    gap: 6px;
  }
  .ia-prog .pg-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.92rem;
  }
  .ia-prog .pg-table th,
  .ia-prog .pg-table td {
    padding: 8px 6px;
    border-block-end: 1px solid var(--ia-line);
    text-align: start;
    vertical-align: top;
  }
  .ia-prog .pg-table th[scope='col'] {
    color: var(--ia-ink2);
    font-weight: 600;
    font-size: 0.85rem;
  }
  @media (max-width: 640px) {
    .ia-prog .pg-table thead {
      display: none;
    }
    .ia-prog .pg-table,
    .ia-prog .pg-table tbody,
    .ia-prog .pg-table tr,
    .ia-prog .pg-table td,
    .ia-prog .pg-table th[scope='row'] {
      display: block;
      width: auto;
    }
    .ia-prog .pg-table tr {
      margin-block-end: 8px;
      padding: 8px 10px;
      border: 1px solid var(--ia-line);
      border-radius: 12px;
    }
    .ia-prog .pg-table td,
    .ia-prog .pg-table th[scope='row'] {
      padding: 2px 0;
      border: 0;
    }
    .ia-prog .pg-table td[data-label]::before {
      content: attr(data-label) ': ';
      color: var(--ia-ink2);
    }
  }
  .ia-prog .pg-week {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }
  @media (max-width: 760px) {
    .ia-prog .pg-week {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .ia-prog .pg-day {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
  }
  .ia-prog .pg-day h2 {
    margin: 0;
    font-size: 0.9rem;
    color: var(--ia-ink2);
  }
  .ia-prog .pg-slot {
    display: grid;
    gap: 2px;
    padding: 8px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper, #fff);
    text-align: start;
    font: inherit;
    color: inherit;
    min-width: 0;
  }
  .ia-prog .pg-slot[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-prog .pg-slot.pg-clash {
    border-color: var(--bad-text, #a3251f);
  }
  .ia-prog .pg-graph {
    display: grid;
    gap: 10px;
  }
  .ia-prog .pg-graph ol {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-prog .pg-graph .pg-level {
    display: grid;
    gap: 4px;
  }
  .ia-prog .pg-graph .pg-arrow {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-prog .pg-node {
    min-height: 36px;
    padding: 4px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .ia-prog .pg-node.pg-here {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    font-weight: 600;
    cursor: default;
  }
  .ia-prog .pg-over {
    color: var(--warn-text, #7a4a00);
    font-size: 0.9rem;
  }
  .ia-prog .pg-drop-confirm,
  .ia-prog .pg-reason-form {
    flex-basis: 100%;
  }
  .ia-prog .pg-reason-form textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-prog .pg-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .ia-prog .ia-link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ia-acc);
    font: inherit;
    text-align: start;
    text-decoration: underline;
    cursor: pointer;
  }
  .ia-prog .pg-meter {
    width: 100%;
    height: 10px;
  }
  .ia-prog .pg-fill {
    height: 8px;
    border-radius: 4px;
    background: var(--ia-line);
    overflow: hidden;
  }
  .ia-prog .pg-fill span {
    display: block;
    height: 100%;
    background: var(--ia-acc);
  }
  .ia-prog .pg-fill.pg-full span {
    background: var(--warn-text, #7a4a00);
  }
  .ia-prog .pg-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-prog .pg-steps button[aria-current='step'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-prog .pg-side {
    display: grid;
    gap: 12px;
  }
  @media (min-width: 760px) {
    .ia-prog .pg-side {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      align-items: start;
    }
  }
  .ia-prog .pg-change-new {
    border-inline-start: 3px solid var(--ok-text, #1e6b37);
  }
  .ia-prog .pg-change-changed {
    border-inline-start: 3px solid var(--warn-text, #7a4a00);
  }
  .ia-prog .pg-change-gone {
    border-inline-start: 3px solid var(--bad-text, #a3251f);
  }
  .ia-prog del {
    color: var(--ia-ink2);
  }
  .ia-prog .pg-sentence {
    /* a menu's longest choice never sets the line's least width: the field shrinks to the line (review 1 S2-08) */
    min-width: 0;
    line-height: 1.7;
  }
  .ia-prog .pg-sentence input,
  .ia-prog .pg-sentence select {
    width: auto;
    max-width: 100%;
    min-height: 36px;
    margin: 0 2px;
  }
  .ia-prog textarea {
    width: 100%;
    min-height: 140px;
    font-family: ui-monospace, monospace;
    font-size: 0.85rem;
  }
  .ia-prog .ia-row > svg,
  .ia-prog h2 > svg,
  .ia-prog .ia-pill > svg {
    flex: none;
    width: 16px;
    height: 16px;
  }
`;

/** the base of the screens of "prog": their words, their sheet, their views, the course over the page */
export class ProgScreen extends InstViewsScreen {
  static override properties = { ...InstViewsScreen.properties, open: { state: true } };
  /** the course open over the page (null: none) */
  declare open: string | null;

  constructor() {
    super();
    this.open = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-prog', PROG_CSS);
  }

  /** a word of the area (inst.prog.<key>) */
  p(key: string, params?: Readonly<Record<string, string | number>>): string {
    return this.t('inst.prog.' + key, params);
  }

  /** an enrolment rule's words (inst.enrol.* reasons come with the error), else the general ones */
  explain = (e: unknown): string => errorText(this.i18n, e);

  /**
   * a registration rule's words (inst.enrol.problem.<rule>, i18n/inst-enrol), its English when the words are missing;
   * {courseWord} and {classWord} name the course (its code) and the section (its title)
   */
  reasonText(
    r: { readonly key: string; readonly message: string; readonly params?: Readonly<Record<string, unknown>> },
    words: { readonly courseWord: string; readonly classWord: string },
  ): string {
    const params: Record<string, string | number> = { ...words };
    for (const [k, v] of Object.entries(r.params ?? {})) if (typeof v === 'string' || typeof v === 'number') params[k] = v;
    const said = this.t(r.key, params);
    return said === r.key ? r.message : said;
  }

  /**
   * the page's heading, naming the term its sections are of, and a picker of the term when the calendar has two or more:
   * the choice goes into the address (?term=), so a link keeps it (review 1 S2-02)
   */
  termHead(title: string, screen: string, cat: Catalogue | undefined): TemplateResult {
    const c = this.ctx;
    const term = cat?.term;
    return html`<div class="ia-head pg-head">
      <h1>${term ? this.p('termTitle', { title, term: term.name }) : title}</h1>
      ${
        c && cat && term && cat.terms.length > 1
          ? html`<span class="pg-term">
              <label for="pg-term">${this.p('term')}</label>
              <select
                id="pg-term"
                @change=${(e: Event) => {
                  c.go(c.href(screen, c.params, { ...c.query, term: (e.target as HTMLSelectElement).value }));
                }}
              >
                ${cat.terms.map(
                  t =>
                    html`<option value=${t.id} ?selected=${t.id === term.id}>
                      ${t.id === cat.registering?.id ? this.p('termOpen', { term: t.name }) : t.name}
                    </option>`,
                )}
              </select>
            </span>`
          : nothing
      }
    </div>`;
  }

  /**
   * a message with controls in place of its placeholders (review 1 S2-06): each language orders its words and the fields
   * itself; the message is formatted with a mark for each slot, then cut at the marks
   */
  sentence(
    key: string,
    slots: Readonly<Record<string, TemplateResult>>,
    params: Readonly<Record<string, string | number>> = {},
  ): TemplateResult {
    const marks: Record<string, string> = {};
    for (const k of Object.keys(slots)) marks[k] = `\u2063${k}\u2063`;
    const parts = this.p(key, { ...params, ...marks }).split(/\u2063(\w+)\u2063/);
    return html`${parts.map((part, i) => (i % 2 ? (slots[part] ?? nothing) : part))}`;
  }

  ects(n: number): string {
    return this.p('ects', { n: this.i18n.format.number(n) });
  }

  /** a department's name (its code when the tree is not this person's to read) */
  unitName(cat: Catalogue, id: string | undefined): string {
    if (!id) return '';
    return cat.units.get(id)?.name ?? '';
  }

  standingPill(s: Standing): TemplateResult | typeof nothing {
    return s === 'open' ? nothing : html`<span class="ia-pill pg-${s}" data-standing=${s}>${this.p('standing.' + s)}</span>`;
  }

  /** a course as a button that opens it over the page */
  courseButton(cat: Catalogue, c: Course, extra: TemplateResult | typeof nothing = nothing): TemplateResult {
    return html`<button
      type="button"
      class="ia-item pg-course"
      data-course=${c.code}
      @click=${() => {
        this.open = c.id;
      }}
    >
      <span class="ia-row"
        ><span class="pg-code">${c.code}</span><b>${c.title}</b>${cat.progress ? this.standingPill(standingOf(cat, c.id)) : nothing}</span
      >
      <span class="pg-meta"
        ><span>${this.ects(c.ects)}</span
        >${c.status === 'retired' ? html`<span class="ia-pill pg-warn">${this.p('retired')}</span>` : nothing}${extra}</span
      >
    </button>`;
  }

  #node(c: Course, here = false): TemplateResult {
    return html`<li>
      <button
        type="button"
        class="pg-node ${here ? 'pg-here' : ''}"
        data-node=${c.code}
        aria-current=${here ? 'true' : 'false'}
        @click=${() => {
          if (!here) this.open = c.id;
        }}
      >
        ${c.code} · ${c.title}
      </button>
    </li>`;
  }

  /** the course over the page: its facts, its sections, its prerequisites upstream and what it opens downstream */
  courseDialog(cat: Catalogue): TemplateResult | typeof nothing {
    const c = this.open ? cat.byId.get(this.open) : undefined;
    if (!c) return nothing;
    const up = upstream(cat, c.id).reverse();
    const down = downstream(cat, c.id);
    const secs = cat.sections.filter(s => s.courseId === c.id);
    const inProgs = cat.programmes.filter(p => p.courses.some(x => x.courseId === c.id));
    const missing = cat.progress ? missingFor(cat, c) : [];
    return html`<noema-dialog
      open
      wide
      class="ia-prog pg-dialog"
      heading=${`${c.code} · ${c.title}`}
      @noema-close=${() => {
        this.open = null;
      }}
    >
      <div class="ia-prog pg-detail">
        <div class="pg-meta">
          <span>${this.ects(c.ects)}</span>
          ${c.unitId && this.unitName(cat, c.unitId) ? html`<span>${this.unitName(cat, c.unitId)}</span>` : nothing}
          ${c.status === 'retired' ? html`<span class="ia-pill pg-warn">${this.p('retired')}</span>` : nothing}
          ${cat.progress ? this.standingPill(standingOf(cat, c.id)) : nothing}
        </div>
        ${c.components.length ? html`<p class="pg-meta">${this.i18n.format.list(c.components.map(k => this.p('component.' + k)))}</p>` : nothing}
        ${
          inProgs.length
            ? html`<p class="pg-meta">
                ${inProgs.map(pr => {
                  const at = pr.courses.find(x => x.courseId === c.id);
                  return html`<span
                    >${pr.code}:
                    ${this.p('kind.' + (at?.kind ?? 'compulsory'))}${at?.semester ? ' · ' + this.p('semester', { n: at.semester }) : ''}</span
                  >`;
                })}
              </p>`
            : nothing
        }
        ${missing.length ? html`<p class="ia-row">${icon('alert')}<span>${this.p('detail.missing', { list: this.i18n.format.list(missing.map(x => x.code)) })}</span></p>` : nothing}
        <section class="pg-graph" aria-label=${this.p('detail.graph')}>
          <h3 class="pg-h3">${this.p('detail.graph')}</h3>
          ${
            up.length
              ? up.map(
                  (lvl, i) =>
                    html`<div class="pg-level">
                      <span class="pg-arrow">${this.p(i === up.length - 1 ? 'detail.needs' : 'detail.needsBefore')}</span>
                      <ol>
                        ${lvl.map(x => this.#node(x))}
                      </ol>
                    </div>`,
                )
              : html`<p class="pg-arrow">${this.p('detail.noNeeds')}</p>`
          }
          <div class="pg-level">
            <ol>
              ${this.#node(c, true)}
            </ol>
          </div>
          ${
            down.length
              ? down.map(
                  (lvl, i) =>
                    html`<div class="pg-level">
                      <span class="pg-arrow">${this.p(i === 0 ? 'detail.opens' : 'detail.opensLater')}</span>
                      <ol>
                        ${lvl.map(x => this.#node(x))}
                      </ol>
                    </div>`,
                )
              : html`<p class="pg-arrow">${this.p('detail.opensNone')}</p>`
          }
        </section>
        <section>
          <h3 class="pg-h3">${this.p('detail.sections')}</h3>
          ${
            secs.length
              ? html`<ul class="ia-list">
                  ${secs.map(s => html`<li class="ia-item">${this.sectionLine(s)}</li>`)}
                </ul>`
              : html`<p class="ia-muted">${this.p('detail.noSections')}</p>`
          }
        </section>
      </div>
    </noema-dialog>`;
  }

  /** a section: its title, its times, its seats */
  sectionLine(s: Section): TemplateResult {
    return html`<span class="ia-row"
        ><b>${s.title}</b
        ><span class="ia-pill ${s.free ? '' : 'pg-warn'}"
          >${this.p(s.free ? 'seats.free' : 'seats.full', { n: s.free, of: s.places })}</span
        ></span
      >
      <span class="pg-meta">${s.slots.map(x => html`<span>${this.p('weekday.' + String(x.weekday))} ${x.starts}–${x.ends}</span>`)}</span>`;
  }
}
