/**
 * #/inst/school/calendar — "Academic calendar" (the owner's choice C: a table of periods, plus a calendar preview that is
 * navigated on its own; docs/adr/075). Each row — a term, a holiday, an exam period or an event — has its own colour (a
 * pale one suggested at random, the person may change it), its name, kind and dates, all editable; Save sends the whole
 * list (org.define_calendar). A term is opened and closed from its row's ⋮. The preview shows a month or a week (arrows,
 * or month, year and a date picked on their own), each day filled with the colours of the periods that hold it: periods
 * may overlap, and a day in several shows every colour as a block.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { OrgGetCalendarOutput, OrgDefineCalendarInput } from '../../../contracts/generated/ops-sdk.ts';
import { PERIOD_KINDS } from '../../../contracts/school.ts';
import { SchoolScreen, viewPick } from './school-kit.ts';
import { addDays, addMonths, holding, isDay, monthWeeks, suggestColour, weekDays, weekday } from './school-dates.ts';

type Period = OrgGetCalendarOutput['periods'][number];
type Kind = (typeof PERIOD_KINDS)[number];

/** a row of the table as the person edits it */
export interface Row {
  readonly key: number;
  id?: string;
  kind: Kind;
  name: string;
  startsOn: string;
  endsOn: string;
  colour: string;
  status?: Period['status'];
}

/** the rows that can be saved (named, both days, in order) as org.define_calendar wants them; null: one is not ready */
export function periodsToSave(rows: readonly Row[]): OrgDefineCalendarInput['periods'] | null {
  const out: OrgDefineCalendarInput['periods'][number][] = [];
  for (const r of rows) {
    if (!r.name.trim() || !isDay(r.startsOn) || !isDay(r.endsOn) || r.endsOn < r.startsOn) return null;
    out.push({
      ...(r.id ? { id: r.id } : {}),
      kind: r.kind,
      name: r.name.trim(),
      startsOn: r.startsOn,
      endsOn: r.endsOn,
      ...(/^#[0-9a-fA-F]{6}$/.test(r.colour) ? { colour: r.colour } : {}),
    });
  }
  return out;
}

export class SchoolCalendar extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, mode: { state: true }, cursor: { state: true } };
  /** the preview's view: month or week */
  declare mode: 'month' | 'week';
  /** the day the preview shows (its month or week) */
  declare cursor: string;
  #rows: Row[] = [];
  #rowsOf = -1;
  #next = 1;

  /** null: the school has no top unit yet (the calendar belongs to it) */
  #data = new InstLoad<OrgGetCalendarOutput | null>(this, ctx =>
    ctx.ops.orgGetCalendar({ tenantId: ctx.tenant.id }).catch((e: unknown) => {
      if ((e as { params?: { rule?: string } } | null)?.params?.rule === 'no_root') return null;
      throw e;
    }),
  );

  constructor() {
    super();
    this.mode = 'month';
    this.cursor = '';
  }

  #sync(cal: OrgGetCalendarOutput): void {
    if (this.#rowsOf === cal.revision && this.#rows.length) return;
    this.#rowsOf = cal.revision;
    this.#rows = cal.periods
      .filter(p => !p.inherited)
      .map(p => ({
        key: this.#next++,
        id: p.id,
        kind: p.kind,
        name: p.name,
        startsOn: p.startsOn,
        endsOn: p.endsOn,
        colour: p.colour,
        ...(p.status ? { status: p.status } : {}),
      }));
    if (!this.cursor) this.cursor = cal.today;
  }

  #day(day: string, o: Intl.DateTimeFormatOptions): string {
    return this.i18n.format.date(day + 'T00:00:00Z', { ...o, timeZone: 'UTC' });
  }

  #add(cal: OrgGetCalendarOutput): void {
    const from = this.cursor || cal.today;
    this.#rows = [
      ...this.#rows,
      {
        key: this.#next++,
        kind: 'term',
        name: '',
        startsOn: from,
        endsOn: addDays(from, 6),
        colour: suggestColour([...this.#rows.map(r => r.colour), ...cal.periods.map(p => p.colour)]),
      },
    ];
    this.forget();
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.sk-table tbody tr:last-child input[name="name"]')?.focus());
  }

  #set(r: Row, field: 'kind' | 'name' | 'startsOn' | 'endsOn' | 'colour', value: string): void {
    if (field === 'kind') r.kind = (PERIOD_KINDS as readonly string[]).includes(value) ? (value as Kind) : r.kind;
    else r[field] = value;
    this.requestUpdate();
  }

  async #save(e: Event, c: InstContext, cal: OrgGetCalendarOutput): Promise<void> {
    e.preventDefault();
    const periods = periodsToSave(this.#rows);
    if (!periods) {
      this.refuse('save', this.t('inst.school.cal.incomplete'));
      return;
    }
    const input = { tenantId: c.tenant.id, unitId: cal.unitId, revision: cal.revision, schoolDays: cal.schoolDays, periods };
    const r = await this.act('save', input, key => c.ops.orgDefineCalendar(input, { idempotencyKey: key }));
    if (r) {
      this.#rows = [];
      this.toast('inst.school.cal.saved');
      await this.#data.reload();
    }
  }

  async #term(c: InstContext, r: Row, open: boolean): Promise<void> {
    if (!r.id) return;
    const input = { tenantId: c.tenant.id, periodId: r.id };
    const done = await this.act('term', input, key =>
      open ? c.ops.orgOpenTerm(input, { idempotencyKey: key }) : c.ops.orgCloseTerm(input, { idempotencyKey: key }),
    );
    if (done) {
      this.#rows = [];
      this.toast(open ? 'inst.school.cal.opened' : 'inst.school.cal.closed', { name: r.name });
      await this.#data.reload();
    }
  }

  #table(c: InstContext, cal: OrgGetCalendarOutput): TemplateResult {
    const inherited = cal.periods.filter(p => p.inherited);
    const head = (k: string): string => this.t('inst.school.cal.col.' + k);
    return html`<form class="sk-form" @submit=${(e: Event) => void this.#save(e, c, cal)} novalidate>
      <div class="ad-table sk-table">
        <table>
          <caption class="ia-vh">
            ${this.t('inst.school.cal.tableCaption')}
          </caption>
          <thead>
            <tr>
              <th scope="col">${head('colour')}</th>
              <th scope="col">${head('name')}</th>
              <th scope="col">${head('kind')}</th>
              <th scope="col">${head('from')}</th>
              <th scope="col">${head('to')}</th>
              <th scope="col"><span class="ia-vh">${this.t('inst.school.cal.col.more')}</span></th>
            </tr>
          </thead>
          <tbody>
            ${this.#rows.map((r, i) => {
              const id = `sk-${String(r.key)}`;
              const menu = [
                ...(r.kind === 'term' && r.id && r.status === 'planned'
                  ? [
                      {
                        label: this.t('inst.school.cal.open'),
                        icon: 'play' as const,
                        cls: 'sk-open',
                        run: () => void this.#term(c, r, true),
                      },
                    ]
                  : []),
                ...(r.kind === 'term' && r.id && r.status === 'open'
                  ? [
                      {
                        label: this.t('inst.school.cal.close'),
                        icon: 'stop' as const,
                        cls: 'sk-close',
                        run: () => void this.#term(c, r, false),
                      },
                    ]
                  : []),
                ...(r.status === 'open'
                  ? []
                  : [
                      {
                        label: this.t('inst.school.cal.remove'),
                        icon: 'trash' as const,
                        cls: 'sk-remove',
                        run: () => {
                          this.#rows = this.#rows.filter(x => x !== r);
                          this.requestUpdate();
                        },
                      },
                    ]),
              ];
              return html`<tr data-row=${i}>
                <td data-label=${head('colour')}>
                  <label class="ia-vh" for=${id + 'c'}>${head('colour')}</label>
                  <input
                    id=${id + 'c'}
                    class="sk-colour"
                    type="color"
                    .value=${r.colour}
                    @input=${(e: Event) => {
                      this.#set(r, 'colour', (e.target as HTMLInputElement).value);
                    }}
                  />
                </td>
                <th scope="row" data-label=${head('name')}>
                  <label class="ia-vh" for=${id + 'n'}>${head('name')}</label>
                  <input
                    id=${id + 'n'}
                    name="name"
                    .value=${r.name}
                    maxlength="120"
                    required
                    @input=${(e: Event) => {
                      this.#set(r, 'name', (e.target as HTMLInputElement).value);
                    }}
                  />
                  ${r.status ? html`<span class="ia-pill ${r.status === 'open' ? 'ia-ok' : ''}">${this.t('inst.school.term.' + r.status)}</span>` : nothing}
                </th>
                <td data-label=${head('kind')}>
                  <label class="ia-vh" for=${id + 'k'}>${head('kind')}</label>
                  <select
                    id=${id + 'k'}
                    class="sk-kind"
                    @change=${(e: Event) => {
                      this.#set(r, 'kind', (e.target as HTMLSelectElement).value);
                    }}
                    ?disabled=${!!r.status && r.status !== 'planned'}
                  >
                    ${PERIOD_KINDS.map(k => html`<option value=${k} ?selected=${k === r.kind}>${this.t('inst.school.period.' + k)}</option>`)}
                  </select>
                </td>
                <td data-label=${head('from')}>
                  <label class="ia-vh" for=${id + 'f'}>${head('from')}</label>
                  <input
                    id=${id + 'f'}
                    type="date"
                    .value=${r.startsOn}
                    @input=${(e: Event) => {
                      this.#set(r, 'startsOn', (e.target as HTMLInputElement).value);
                    }}
                  />
                </td>
                <td data-label=${head('to')}>
                  <label class="ia-vh" for=${id + 't'}>${head('to')}</label>
                  <input
                    id=${id + 't'}
                    type="date"
                    .value=${r.endsOn}
                    @input=${(e: Event) => {
                      this.#set(r, 'endsOn', (e.target as HTMLInputElement).value);
                    }}
                  />
                </td>
                <td>${menu.length ? instMenu(this.t('inst.school.cal.rowMenu', { name: r.name || '—' }), menu) : nothing}</td>
              </tr>`;
            })}
            ${inherited.map(
              p =>
                html`<tr class="sk-inherited">
                  <td data-label=${head('colour')}><span class="sc-dot" style="background:${p.colour}"></span></td>
                  <th scope="row" data-label=${head('name')}>
                    ${p.name} <span class="ia-muted">${icon('up')} ${this.t('inst.school.cal.fromAbove')}</span>
                  </th>
                  <td data-label=${head('kind')}>${this.t('inst.school.period.' + p.kind)}</td>
                  <td data-label=${head('from')}>${this.#day(p.startsOn, { dateStyle: 'medium' })}</td>
                  <td data-label=${head('to')}>${this.#day(p.endsOn, { dateStyle: 'medium' })}</td>
                  <td></td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${this.#rows.length || inherited.length ? nothing : html`<p class="ia-muted">${this.t('inst.school.cal.empty')}</p>`}
      ${this.failed('save', 'term')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn sk-add"
          @click=${() => {
            this.#add(cal);
          }}
        >
          ${icon('plus')}<span>${this.t('inst.school.cal.add')}</span>
        </button>
        <button type="submit" class="ia-btn ia-main sk-save" ?disabled=${!!this.busy}>
          ${icon('check')}<span>${this.t('inst.school.cal.save')}</span>
        </button>
      </div>
    </form>`;
  }

  /** a day's cell: its number in a badge over the colours of every period that holds it */
  #cell(
    day: string,
    all: readonly { name: string; colour: string; startsOn: string; endsOn: string }[],
    today: string,
    long: boolean,
  ): TemplateResult {
    const on = holding(all, day);
    const names = on.map(p => p.name).join(', ');
    return html`<div class="sk-day ${day === today ? 'sk-today' : ''}" data-day=${day} data-n=${on.length}>
      <span class="sk-fill" aria-hidden="true">${on.map(p => html`<i style="background:${p.colour}"></i>`)}</span>
      <span class="sk-num"
        >${long ? this.#day(day, { weekday: 'short', day: 'numeric', month: 'short' }) : this.#day(day, { day: 'numeric' })}</span
      >
      ${long && on.length ? html`<span class="sk-names">${names}</span>` : names ? html`<span class="ia-vh">${names}</span>` : nothing}
    </div>`;
  }

  #preview(cal: OrgGetCalendarOutput): TemplateResult {
    const cur = this.cursor || cal.today;
    const y = Number(cur.slice(0, 4)),
      m = Number(cur.slice(5, 7));
    const all = [...this.#rows.filter(r => isDay(r.startsOn) && isDay(r.endsOn)), ...cal.periods.filter(p => p.inherited)];
    const weekStart = cal.schoolDays.length ? 1 : 1;
    const heads = weekDays(cur, weekStart).map(d => ({
      short: this.#day(d, { weekday: 'short' }),
      narrow: this.#day(d, { weekday: 'narrow' }),
    }));
    const go = (d: string): void => {
      if (isDay(d)) this.cursor = d;
    };
    const step = (n: number): void => {
      go(this.mode === 'month' ? addMonths(cur, n) : addDays(cur, 7 * n));
    };
    const years = Array.from({ length: 7 }, (_, i) => y - 3 + i);
    const nav = html`<div class="sk-nav">
      <button
        type="button"
        class="ia-btn sk-prev"
        aria-label=${this.t(this.mode === 'month' ? 'inst.school.cal.prevMonth' : 'inst.school.cal.prevWeek')}
        @click=${() => {
          step(-1);
        }}
      >
        ${icon('prev')}
      </button>
      <label class="ia-vh" for="sk-month">${this.t('inst.school.cal.month')}</label>
      <select
        id="sk-month"
        @change=${(e: Event) => {
          go(`${String(y)}-${(e.target as HTMLSelectElement).value}-01`);
        }}
      >
        ${Array.from({ length: 12 }, (_, i) => {
          const mm = String(i + 1).padStart(2, '0');
          return html`<option value=${mm} ?selected=${i + 1 === m}>${this.#day(`2027-${mm}-01`, { month: 'long' })}</option>`;
        })}
      </select>
      <label class="ia-vh" for="sk-year">${this.t('inst.school.cal.year')}</label>
      <select
        id="sk-year"
        @change=${(e: Event) => {
          go(`${(e.target as HTMLSelectElement).value}-${cur.slice(5, 7)}-01`);
        }}
      >
        ${years.map(x => html`<option value=${String(x)} ?selected=${x === y}>${this.i18n.format.number(x, { useGrouping: false })}</option>`)}
      </select>
      <label class="ia-vh" for="sk-date">${this.t('inst.school.cal.date')}</label>
      <input
        id="sk-date"
        type="date"
        .value=${cur}
        @change=${(e: Event) => {
          go((e.target as HTMLInputElement).value);
        }}
      />
      <button
        type="button"
        class="ia-btn sk-next"
        aria-label=${this.t(this.mode === 'month' ? 'inst.school.cal.nextMonth' : 'inst.school.cal.nextWeek')}
        @click=${() => {
          step(1);
        }}
      >
        ${icon('forward')}
      </button>
    </div>`;
    const body =
      this.mode === 'month'
        ? html`<table class="sk-month">
            <caption class="ia-vh">
              ${this.#day(cur, { month: 'long', year: 'numeric' })}
            </caption>
            <thead>
              <tr>
                ${heads.map(h => html`<th scope="col"><span class="sk-wds">${h.short}</span><span class="sk-wdn" aria-hidden="true">${h.narrow}</span></th>`)}
              </tr>
            </thead>
            <tbody>
              ${monthWeeks(y, m, weekStart).map(
                w =>
                  html`<tr>
                    ${w.map(d => html`<td>${d ? this.#cell(d, all, cal.today, false) : nothing}</td>`)}
                  </tr>`,
              )}
            </tbody>
          </table>`
        : html`<ul class="sk-week">
            ${weekDays(cur, weekStart).map(d => html`<li class=${cal.schoolDays.includes(weekday(d)) ? '' : 'sk-off'}>${this.#cell(d, all, cal.today, true)}</li>`)}
          </ul>`;
    return html`<section class="ia-card sk-preview" aria-labelledby="sk-ph">
      <div class="ia-head">
        <h2 id="sk-ph">${this.t('inst.school.cal.preview')}</h2>
        ${viewPick(
          this.t('inst.school.cal.view'),
          [
            { id: 'month', label: this.t('inst.school.cal.monthView') },
            { id: 'week', label: this.t('inst.school.cal.weekView') },
          ],
          this.mode,
          v => {
            this.mode = v === 'week' ? 'week' : 'month';
          },
        )}
      </div>
      ${nav} ${body}
      <ul class="sk-legend">
        ${all.map(p => html`<li><span class="sc-dot" style="background:${p.colour}"></span>${p.name || '—'}</li>`)}
      </ul>
    </section>`;
  }

  #page(c: InstContext, cal: OrgGetCalendarOutput): TemplateResult {
    this.#sync(cal);
    const tz = cal.timeZone;
    return html`<div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${this.t('inst.school.cal.title')}</h1>
          ${instTip(this.t.bind(this), this.t('inst.school.cal.tip', { tz }))}</span
        >
      </div>
      ${this.#table(c, cal)} ${this.#preview(cal)}`;
  }

  /** no top unit yet: the heading and the way to the structure, where it is made */
  #noRoot(c: InstContext): TemplateResult {
    return html`<div class="ia-head"><h1 tabindex="-1">${this.t('inst.school.cal.title')}</h1></div>
      <p class="ia-muted">${this.t('inst.school.problem.no_root', this.words4)}</p>
      <p>
        <a class="sc-link" href=${c.href('school.tree', {})}><b>${this.t('inst.school.tree.title')}</b></a>
      </p>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page sk-page">
      ${this.#data.render(this.i18n, cal => (cal ? this.#page(c, cal) : this.#noRoot(c)))}
    </section>`;
  }
}
