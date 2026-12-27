/**
 * The homework load across classes (docs/adr/086; the owner's choice A is the warning when work is published, on the
 * assignment's screen; these are its options B and C, and the year group's heat map):
 *   #/inst/load         a class's week (or one learner's): B (default here) the week grid, every subject's work on its
 *                       day, the days over the limit marked; C one meter per day against the daily limit.
 *   #/inst/load/units   a unit's heat map (a year group, a section): each class and day, how many learners go over a
 *                       limit — counts only, nobody named; a class of fewer than 5 learners is hidden — and the work
 *                       published over a limit there.
 *   #/inst/load/mine    a learner's own week, one meter per day, and the short talks about their work to come.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { AssignGetClassLoadOutput, AssignGetUnitLoadOutput } from '../../../contracts/generated/ops-sdk.ts';
import { adoptInstCss, instDayHead, InstLoad, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import { CommScreen } from '../../communication/ui/inst-comm-kit.ts';
import { viewOf } from '../../communication/ui/inst-comm-model.ts';
import {
  addDays,
  dayLimit,
  daysFrom,
  heat,
  hiddenGroup,
  localDate,
  meter,
  mondayOf,
  weekOf,
  type LoadItem,
  type LoadRow,
  type WeekDay,
} from './inst-load-model.ts';

const VIEWS = ['b', 'c'] as const;

export class LoadScreen extends CommScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-load', LOAD_CSS);
  }

  protected dayName(date: string, long = false): string {
    return this.i18n.format.date(date + 'T12:00:00Z', {
      weekday: long ? 'long' : 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  }

  protected item(i: LoadItem, titles: ReadonlyMap<string, string>): string {
    const what = i.title ?? this.t('inst.assign.load.otherWork', this.terms);
    const cls = i.title ? '' : (titles.get(i.classId) ?? '');
    const time = i.minutes ? this.t('inst.assign.load.min', { n: i.minutes }) : this.t('inst.assign.load.noEstimate');
    return [what, cls, this.t('inst.assign.load.kind.' + i.kind), time].filter(Boolean).join(' · ');
  }

  protected weekNav(monday: string, move: (d: number) => void): TemplateResult {
    return html`<div class="cm-split ld-nav">
      ${this.btn(
        this.t('inst.assign.load.prev'),
        () => {
          move(-7);
        },
        { icon: 'prev', small: true, cls: 'ld-prev' },
      )}
      <b>${this.t('inst.assign.load.weekOf', { date: this.dayName(monday) })}</b>
      ${this.btn(
        this.t('inst.assign.load.next'),
        () => {
          move(7);
        },
        { icon: 'forward', small: true, cls: 'ld-next' },
      )}
    </div>`;
  }

  /** C: one meter per day against the daily limit */
  protected meters(days: readonly WeekDay[], limit: number | null, many: boolean): TemplateResult {
    const most = Math.max(0, ...days.map(d => d.minutes));
    return html`<ul class="ia-list ld-meters">
      ${days.map(d => {
        const over = limit !== null && d.minutes > limit;
        const pct = meter(d.minutes, limit, most);
        const of =
          limit !== null ? this.t('inst.assign.load.ofLimit', { n: d.minutes, limit }) : this.t('inst.assign.load.min', { n: d.minutes });
        return html`<li class="ld-meter ${over ? 'ld-over' : ''}" data-day=${d.day}>
          <span class="cm-split"
            ><b>${this.dayName(d.day)}</b
            ><span class=${over ? 'ld-warnt' : 'ia-muted'}
              >${many && d.minutes ? this.t('inst.assign.load.upTo', { what: of }) : of}${over ? ' · ' + this.t('inst.assign.load.overLimit') : ''}</span
            ></span
          >
          <span class="ld-bar" aria-hidden="true"><span style=${`inline-size:${String(pct)}%`}></span></span>
          ${many && d.over ? html`<span class="ia-muted">${this.t('inst.assign.load.learnersOver', { n: d.over })}</span>` : nothing}
        </li>`;
      })}
    </ul>`;
  }

  /** B: the week grid with every subject's work on its day */
  protected grid(days: readonly WeekDay[], limit: number | null, many: boolean, titles: ReadonlyMap<string, string>): TemplateResult {
    return html`<div class="cm-week ld-grid" role="list" aria-label=${this.t('inst.assign.load.grid')}>
      ${days.map(d => {
        const over = d.over > 0 || (limit !== null && d.minutes > limit);
        return html`<div class="cm-day ${over ? 'ld-overday' : ''}" role="listitem" data-day=${d.day}>
          <b>${instDayHead(this.i18n, d.day)}</b>
          <span class=${over ? 'ld-warnt' : 'ia-muted'}
            >${d.minutes || d.items.length ? this.t(many ? 'inst.assign.load.upToMin' : 'inst.assign.load.min', { n: d.minutes }) : '–'}</span
          >
          ${over ? html`<span class="ia-pill cm-pill-warn">${many ? this.t('inst.assign.load.learnersOver', { n: d.over }) : this.t('inst.assign.load.overLimit')}</span>` : nothing}
          ${d.items.map(i => html`<span class="cm-slot ${i.title ? 'cm-open' : 'cm-shut'}">${this.item(i, titles)}</span>`)}
        </div>`;
      })}
    </div>`;
  }
}

interface WeekData {
  readonly classes: readonly { readonly id: string; readonly title: string }[];
  readonly titles: ReadonlyMap<string, string>;
  readonly load: AssignGetClassLoadOutput | null;
}

export class LoadWeek extends LoadScreen {
  static override properties = { ...LoadScreen.properties };
  #classId = '';
  #learner = '';
  #monday = '';
  #data = new InstLoad(this, async (ctx): Promise<WeekData> => {
    const tenantId = ctx.tenant.id;
    if (!this.#monday) this.#monday = mondayOf(localDate(this.services.clock.now()));
    const spaces = (await ctx.ops.classListSpaces({ tenantId })).spaces;
    const classes = spaces.filter(s => s.teacher || ctx.can('owner', 'admin')).map(s => ({ id: s.id, title: s.title }));
    const titles = new Map(spaces.map(s => [s.id, s.title] as const));
    this.#classId ||= ctx.query['class'] ?? classes[0]?.id ?? '';
    if (!this.#classId) return { classes, titles, load: null };
    const load = await ctx.ops.assignGetClassLoad({ tenantId, classId: this.#classId, from: this.#monday, days: 7 });
    await ctx.people.load(load.learners.map(l => l.learnerId));
    return { classes, titles, load };
  });

  get #view(): (typeof VIEWS)[number] {
    return viewOf(VIEWS, this.ctx?.query['view']);
  }

  #page(d: WeekData): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    if (!d.load) return html`<p class="ia-muted">${this.t('inst.assign.load.noClasses', this.terms)}</p>`;
    const rows = (d.load.learners as readonly LoadRow[]).filter(r => !this.#learner || r.learnerId === this.#learner);
    const many = !this.#learner;
    const days = weekOf(rows, daysFrom(this.#monday, 7));
    const limit = dayLimit(rows);
    return html`<div class="cm-two">
        ${this.field(
          'ld-class',
          this.wordLabel('class'),
          html`<select
            id="ld-class"
            @change=${(e: Event) => {
              this.#classId = (e.target as HTMLSelectElement).value;
              this.#learner = '';
              void this.#data.reload();
            }}
          >
            ${d.classes.map(x => html`<option value=${x.id} ?selected=${x.id === this.#classId}>${x.title}</option>`)}
          </select>`,
        )}
        ${this.field(
          'ld-learner',
          this.wordLabel('learner'),
          html`<select
            id="ld-learner"
            @change=${(e: Event) => {
              this.#learner = (e.target as HTMLSelectElement).value;
              this.requestUpdate();
            }}
          >
            <option value="">${this.t('inst.assign.load.everyone', this.terms)}</option>
            ${d.load.learners.map(l => html`<option value=${l.learnerId} ?selected=${l.learnerId === this.#learner}>${personName(c, k => this.t(k), l.learnerId)}</option>`)}
          </select>`,
        )}
      </div>
      ${this.weekNav(this.#monday, n => {
        this.#monday = addDays(this.#monday, n);
        void this.#data.reload();
      })}
      <p class="ia-row">
        <span class="ia-pill"
          >${limit !== null ? this.t('inst.assign.load.limitDay', { n: limit }) : this.t('inst.assign.load.noLimit')}</span
        >${instTip(k => this.t(k), this.t('inst.assign.load.limitTip'))}
      </p>
      ${this.#view === 'b' ? this.grid(days, limit, many, d.titles) : this.meters(days, limit, many)}`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm ia-load">
      <div class="ia-head"><h1>${this.t('inst.assign.load.week.title')}</h1></div>
      ${this.views('load.week', VIEWS, this.#view, v => this.t('inst.assign.load.view.' + v))}
      ${this.#data.render(this.i18n, d => this.#page(d))}
    </section>`;
  }
}

interface UnitData {
  readonly units: readonly { readonly id: string; readonly name: string }[];
  readonly load: AssignGetUnitLoadOutput | null;
  readonly titles: ReadonlyMap<string, string>;
  readonly forbidden?: boolean;
}

export class LoadUnits extends LoadScreen {
  static override properties = { ...LoadScreen.properties };
  #unitId = '';
  #span = 7;
  #monday = '';
  #data = new InstLoad(this, async (ctx): Promise<UnitData> => {
    const tenantId = ctx.tenant.id;
    if (!this.#monday) this.#monday = mondayOf(localDate(this.services.clock.now()));
    const [tree, spaces] = await Promise.all([
      ctx.ops.orgGetTree({ tenantId }),
      ctx.ops.classListSpaces({ tenantId }).catch(() => ({ spaces: [] })),
    ]);
    const units = tree.units.filter(u => u.kind !== 'class' && u.status === 'active').map(u => ({ id: u.id, name: u.name }));
    const titles = new Map(spaces.spaces.map(s => [s.id, s.title] as const));
    this.#unitId ||= units.find(u => u.id !== tree.rootId)?.id ?? units[0]?.id ?? '';
    if (!this.#unitId) return { units, load: null, titles };
    // a map is for whoever oversees the unit (a manager, a head of year): anyone else is told so, without an error
    const load = await ctx.ops
      .assignGetUnitLoad({ tenantId, unitId: this.#unitId, from: this.#monday, days: this.#span })
      .catch((e: unknown) => {
        if (typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'auth.forbidden') return null;
        throw e;
      });
    return { units, load, titles, forbidden: !load };
  });

  #table(load: AssignGetUnitLoadOutput): TemplateResult {
    const days = daysFrom(load.from, load.dayCount);
    return html`<div class="ld-heatbox" tabindex="0" role="region" aria-label=${this.t('inst.assign.load.heat.table', this.terms)}>
      <table class="ld-heat">
        <thead>
          <tr>
            <th scope="col">${this.wordLabel('class')}</th>
            ${days.map(d => html`<th scope="col">${this.dayName(d)}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${load.classes.map(cl =>
            hiddenGroup(cl.learners)
              ? html`<tr class="ld-hidden">
                  <th scope="row">${cl.name}</th>
                  <td colspan=${days.length}>${this.t('inst.assign.load.heat.hidden', { n: 5 })}</td>
                </tr>`
              : html`<tr>
                  <th scope="row">${cl.name}</th>
                  ${days.map(day => {
                    const x = cl.days.find(y => y.day === day);
                    const over = x?.learnersOver ?? 0;
                    const lvl = heat(over, cl.learners);
                    const tip = x
                      ? this.t('inst.assign.load.heat.cell', {
                          over,
                          median: Math.round(x.medianMinutes),
                          most: x.maxMinutes,
                          tests: x.maxTests,
                        })
                      : this.t('inst.assign.load.heat.nothing');
                    return html`<td class="ld-h${String(lvl)}" title=${tip}>
                      <span aria-hidden="true">${over || ''}</span><span class="cm-vh">${tip}</span>
                    </td>`;
                  })}
                </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
  }

  #page(d: UnitData): TemplateResult {
    if (!d.units.length) return html`<p class="ia-muted">${this.t('inst.assign.load.heat.noUnits', this.terms)}</p>`;
    const load = d.load;
    return html`<div class="cm-two">
        ${this.field(
          'ld-unit',
          this.wordLabel('unit'),
          html`<select
            id="ld-unit"
            @change=${(e: Event) => {
              this.#unitId = (e.target as HTMLSelectElement).value;
              void this.#data.reload();
            }}
          >
            ${d.units.map(u => html`<option value=${u.id} ?selected=${u.id === this.#unitId}>${u.name}</option>`)}
          </select>`,
        )}
        ${this.field(
          'ld-span',
          this.t('inst.assign.load.heat.span'),
          html`<select
            id="ld-span"
            @change=${(e: Event) => {
              this.#span = Number((e.target as HTMLSelectElement).value);
              void this.#data.reload();
            }}
          >
            ${[7, 14, 28].map(n => html`<option value=${n} ?selected=${n === this.#span}>${this.t('inst.assign.load.heat.days', { n })}</option>`)}
          </select>`,
        )}
      </div>
      ${this.weekNav(this.#monday, n => {
        this.#monday = addDays(this.#monday, n);
        void this.#data.reload();
      })}
      ${d.forbidden ? html`<p class="ia-muted ld-forbidden">${this.t('inst.assign.load.heat.notYours', this.terms)}</p>` : nothing}
      ${
        load
          ? load.classes.length
            ? html`${this.#table(load)}
                <p class="ia-row ia-muted ld-legend">
                  ${[1, 2, 3].map(l => html`<span class="ld-key ld-h${String(l)}" aria-hidden="true"></span>${this.t('inst.assign.load.heat.key' + String(l))}`)}
                  ${instTip(k => this.t(k), this.t('inst.assign.load.heat.tip', { ...this.terms, n: 5 }))}
                </p>`
            : html`<p class="ia-muted">${this.t('inst.assign.load.heat.noClasses', this.terms)}</p>`
          : nothing
      }
      ${
        load
          ? html`<h2>${this.t('inst.assign.load.publishedOver')}</h2>
              ${
                load.overrides.length
                  ? html`<ul class="ia-list">
                      ${load.overrides.map(
                        o =>
                          html`<li class="ia-item ld-override">
                            <b>${d.titles.get(o.classId) ?? this.word('class')}</b>
                            <span class="ia-muted"
                              >${this.t('inst.assign.load.warning', { learners: o.learners, days: o.days.length })} ·
                              ${this.when(o.publishedAt)}</span
                            >
                          </li>`,
                      )}
                    </ul>`
                  : html`<p class="ia-muted">${this.t('inst.assign.load.heat.noOverrides')}</p>`
              }`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm ia-load">
      <div class="ia-head"><h1>${this.t('inst.assign.load.heat.title')}</h1></div>
      ${this.#data.render(this.i18n, d => this.#page(d))}
    </section>`;
  }
}

export class LoadMine extends LoadScreen {
  static override properties = { ...LoadScreen.properties };
  #monday = '';
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    if (!this.#monday) this.#monday = mondayOf(localDate(this.services.clock.now()));
    const [load, talks, spaces] = await Promise.all([
      ctx.ops.assignGetLearnerLoad({ tenantId, from: this.#monday, days: 7 }),
      ctx.ops.assignListOralChecks({ tenantId }).then(
        r => r.oralChecks,
        () => [],
      ),
      ctx.ops.classListSpaces({ tenantId }).catch(() => ({ spaces: [] })),
    ]);
    return { load, talks, titles: new Map(spaces.spaces.map(s => [s.id, s.title] as const)) };
  });

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm ia-load">
      <div class="ia-head"><h1>${this.t('inst.assign.load.mine.title')}</h1></div>
      ${this.#data.render(this.i18n, ({ load, talks, titles }) => {
        const rows = [load as LoadRow];
        const days = weekOf(rows, daysFrom(this.#monday, 7));
        const limit = dayLimit(rows);
        const soon = talks.filter(x => x.state === 'scheduled' && x.scheduledAt);
        return html`${this.weekNav(this.#monday, n => {
            this.#monday = addDays(this.#monday, n);
            void this.#data.reload();
          })}
          ${this.meters(days, limit, false)}
          <h2>${this.t('inst.assign.load.mine.due')}</h2>
          ${
            days.some(d => d.items.length)
              ? html`<ul class="ia-list">
                  ${days.flatMap(d => d.items.map(i => html`<li class="ia-item"><b>${this.dayName(d.day)}</b><span class="ia-muted">${this.item(i, titles)}</span></li>`))}
                </ul>`
              : html`<p class="ia-muted">${this.t('inst.assign.load.mine.nothing')}</p>`
          }
          ${
            soon.length
              ? html`<h2>${this.t('inst.assign.oral.title')}</h2>
                  <ul class="ia-list">
                    ${soon.map(
                      x =>
                        html`<li class="ia-item ld-talk">
                          ${this.t('inst.assign.oral.learnerNotice', { when: this.when(x.scheduledAt ?? ''), place: x.place ?? '' })}
                        </li>`,
                    )}
                  </ul>`
              : nothing
          }`;
      })}
    </section>`;
  }
}

export const LOAD_CSS = css`
  .ia-load .ld-warnt {
    color: var(--warn-text, #6b4a00);
    font-weight: 600;
  }
  .ia-load .ld-overday {
    border-color: var(--warn, #c98a00);
  }
  .ia-load .ld-meters {
    gap: 12px;
  }
  .ia-load .ld-meter {
    display: grid;
    gap: 4px;
  }
  .ia-load .ld-bar {
    display: block;
    block-size: 10px;
    border-radius: 99px;
    background: var(--ia-line);
    overflow: hidden;
  }
  .ia-load .ld-bar > span {
    display: block;
    block-size: 100%;
    border-radius: 99px;
    background: var(--ia-acc);
  }
  .ia-load .ld-over .ld-bar > span {
    background: var(--warn, #c98a00);
  }
  .ia-load .ld-heatbox {
    position: relative; /* keeps absolutely placed tips inside the scroll box */
    max-inline-size: 100%;
    overflow-x: auto;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-load .ld-heatbox:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-load .ld-heat {
    border-collapse: collapse;
    font-size: 0.85rem;
  }
  .ia-load .ld-heat th,
  .ia-load .ld-heat td {
    min-inline-size: 44px;
    padding: 6px 8px;
    border: 1px solid var(--ia-line);
    text-align: center;
    white-space: nowrap;
  }
  .ia-load .ld-heat th[scope='row'] {
    text-align: start;
  }
  .ia-load .ld-hidden td {
    color: var(--ia-ink2);
    white-space: normal;
    text-align: start;
  }
  .ia-load .ld-h0 {
    background: var(--ia-paper);
  }
  .ia-load .ld-h1 {
    background: #fff6dc;
    color: #4a3700;
  }
  .ia-load .ld-h2 {
    background: #ffe4b8;
    color: #4a2c00;
  }
  .ia-load .ld-h3 {
    background: #f9c9b8;
    color: #4a1300;
  }
  .ia-load .ld-key {
    display: inline-block;
    inline-size: 14px;
    block-size: 14px;
    border: 1px solid var(--ia-line);
    border-radius: 3px;
  }
`;
