/**
 * #/inst/school/rooms — "Rooms and reservations" (the owner's choice B, one room's week, with A, finding a free room, as
 * the other view the person picks; docs/adr/075). The room is picked from a list (the default) or on the building's or
 * campus's plan (a switch beside it): a plan's picture with its rooms on it, or, without a picture, the rooms by campus,
 * building and floor as a blueprint of tiles. A room's week shows its reservations day by day; a free day books in a short
 * form. Two reservations of one room never overlap (the server refuses, rule double_booking). Managers add rooms in a fold.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { instDayHead, InstLoad, instTip, instViewOf, instViews } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { OrgListResourcesOutput, OrgListReservationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { RESOURCE_KINDS } from '../../../contracts/school.ts';
import { field, formValues, SchoolScreen, viewPick } from './school-kit.ts';
import { addDays, at, dayOf, isDay, localDay, offsetOn, weekDays } from './school-dates.ts';

type Resource = OrgListResourcesOutput['resources'][number];
type Reservation = OrgListReservationsOutput['reservations'][number];

interface Rooms {
  readonly list: OrgListResourcesOutput;
  /** the school's today (its calendar, in its time zone), else this device's */
  readonly today: string;
}

/** the rooms grouped by campus › building › floor, for the plan without a picture */
export function byPlace(rooms: readonly Resource[]): Map<string, Resource[]> {
  const out = new Map<string, Resource[]>();
  for (const r of rooms) {
    const k = [r.place.campus, r.place.building, r.place.floor].filter(Boolean).join(' › ');
    const list = out.get(k) ?? [];
    list.push(r);
    out.set(k, list);
  }
  return out;
}

export class SchoolRooms extends SchoolScreen {
  static override properties = {
    ...SchoolScreen.properties,
    picker: { state: true },
    room: { state: true },
    cursor: { state: true },
    booking: { state: true },
    free: { state: true },
  };
  /** week: one room's week (B, the default); find: a free room at a time (A): the address's ?view= (S3-23) */
  get view(): 'week' | 'find' {
    return instViewOf(this.ctx?.query ?? {}, ['week', 'find']) === 'find' ? 'find' : 'week';
  }
  /** list: the dropdown (the default); map: the plan */
  declare picker: 'list' | 'map';
  declare room: string;
  declare cursor: string;
  /** the day whose booking form is open ('' none) */
  declare booking: string;
  /** the rooms found free (find), or null before a search */
  declare free: readonly Resource[] | null;
  #findAt: { from: string; to: string } | null = null;

  #data = new InstLoad<Rooms>(
    this,
    async ctx => {
      const [list, today] = await Promise.all([
        ctx.ops.orgListResources({ tenantId: ctx.tenant.id }),
        ctx.ops.orgGetCalendar({ tenantId: ctx.tenant.id }).then(
          c => c.today,
          () => dayOf(Date.now()),
        ),
      ]);
      return { list, today };
    },
    { sameOnView: true },
  );
  #week = new InstLoad<readonly Reservation[]>(this, async ctx => {
    if (!this.room || !this.cursor) return [];
    const days = weekDays(this.cursor);
    const first = days[0] ?? this.cursor;
    const from = at(first, '00:00', offsetOn(first));
    const to = at(addDays(first, 7), '00:00', offsetOn(addDays(first, 7)));
    const r = await ctx.ops.orgListReservations({ tenantId: ctx.tenant.id, resourceIds: [this.room], from, to });
    return r.reservations;
  });

  constructor() {
    super();
    this.picker = 'list';
    this.room = '';
    this.cursor = '';
    this.booking = '';
    this.free = null;
  }

  #pick(id: string): void {
    this.room = id;
    this.booking = '';
    void this.#week.reload();
  }

  #ensure(d: Rooms): void {
    if (!this.cursor) this.cursor = d.today;
    const first = d.list.resources[0];
    if (!this.room && first) {
      this.room = first.id;
      queueMicrotask(() => void this.#week.reload());
    }
  }

  async #book(e: Event, c: InstContext, room: string, day: string): Promise<void> {
    const v = formValues(e);
    const off = offsetOn(day);
    const input = {
      tenantId: c.tenant.id,
      resourceId: room,
      from: at(day, v['from'] ?? '09:00', off),
      to: at(day, v['to'] ?? '10:00', off),
      title: v['title'] ?? '',
    };
    if (!input.title) {
      this.refuse('book', this.t('inst.school.rooms.needTitle'));
      return;
    }
    const r = await this.act('book', input, key => c.ops.orgReserveResource(input, { idempotencyKey: key }));
    if (r) {
      this.booking = '';
      this.toast('inst.school.rooms.booked', { title: r.title });
      await this.#week.reload();
    }
  }

  async #cancel(c: InstContext, r: Reservation): Promise<void> {
    const input = { tenantId: c.tenant.id, reservationId: r.id };
    const done = await this.act('cancel', input, key => c.ops.orgCancelReservation(input, { idempotencyKey: key }));
    if (done) {
      this.toast('inst.school.rooms.cancelled');
      await this.#week.reload();
    }
  }

  async #find(e: Event, c: InstContext): Promise<void> {
    const v = formValues(e);
    const day = v['day'] ?? '';
    if (!isDay(day)) return;
    const off = offsetOn(day);
    const input = {
      tenantId: c.tenant.id,
      from: at(day, v['from'] ?? '09:00', off),
      to: at(day, v['to'] ?? '10:00', off),
      ...(Number(v['seats']) > 0 ? { minCapacity: Number(v['seats']) } : {}),
    };
    const r = await this.act('find', input, () => c.ops.orgFindFreeResource(input));
    if (r) {
      this.#findAt = { from: input.from, to: input.to };
      this.free = r.resources;
    }
  }

  async #bookFound(c: InstContext, room: Resource): Promise<void> {
    const w = this.#findAt;
    if (!w) return;
    const input = { tenantId: c.tenant.id, resourceId: room.id, from: w.from, to: w.to, title: this.t('inst.school.rooms.defaultTitle') };
    const r = await this.act('bookFound', input, key => c.ops.orgReserveResource(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.school.rooms.booked', { title: room.name });
      this.free = (this.free ?? []).filter(x => x.id !== room.id);
    }
  }

  async #addRoom(e: Event, c: InstContext): Promise<void> {
    const v = formValues(e);
    const place = Object.fromEntries((['campus', 'building', 'floor'] as const).filter(k => v[k]).map(k => [k, v[k] ?? '']));
    const input = {
      tenantId: c.tenant.id,
      kind: ((RESOURCE_KINDS as readonly string[]).includes(v['kind'] ?? '') ? v['kind'] : 'room') as (typeof RESOURCE_KINDS)[number],
      name: v['name'] ?? '',
      ...(Number(v['capacity']) > 0 ? { capacity: Number(v['capacity']) } : {}),
      ...(Object.keys(place).length ? { place } : {}),
    };
    const r = await this.act('addRoom', input, key => c.ops.orgAddResource(input, { idempotencyKey: key }));
    if (r) {
      (e.target as HTMLFormElement).reset();
      this.toast('inst.school.rooms.added', { name: r.name });
      this.room = r.id;
      await this.#data.reload();
      await this.#week.reload();
    }
  }

  /** its kind (unless the name says it already), seats, building and floor named (phase-4 review S3-18) */
  #roomLine(r: Resource): string {
    const kind = this.t('inst.school.resource.' + r.kind);
    const bits = kind.trim().toLowerCase() === r.name.trim().toLowerCase() ? [] : [kind];
    if (r.capacity) bits.push(this.t('inst.school.rooms.seats', { n: r.capacity }));
    if (r.place.building) bits.push(this.t('inst.school.rooms.inBuilding', { building: r.place.building }));
    if (r.place.floor) bits.push(this.t('inst.school.rooms.onFloor', { floor: r.place.floor }));
    return bits.join(' · ');
  }

  #time(iso: string): string {
    return this.i18n.format.time(iso, { hour: 'numeric', minute: '2-digit' });
  }

  /** the room picker: the list, or the plan (a picture with its rooms, or tiles by campus, building and floor) */
  #picker(d: Rooms): TemplateResult {
    const rooms = d.list.resources;
    const sw = viewPick(
      this.t('inst.school.rooms.pickHow'),
      [
        { id: 'list', label: this.t('inst.school.rooms.pickList'), icon: 'list' },
        { id: 'map', label: this.t('inst.school.rooms.pickMap'), icon: 'map' },
      ],
      this.picker,
      v => {
        this.picker = v === 'map' ? 'map' : 'list';
      },
      'sr-pickhow',
    );
    if (this.picker === 'list')
      return html`<div class="sr-picker">
        ${field(
          'sr-room',
          this.t('inst.school.rooms.room'),
          html`<select
            id="sr-room"
            @change=${(e: Event) => {
              this.#pick((e.target as HTMLSelectElement).value);
            }}
          >
            ${rooms.map(r => html`<option value=${r.id} ?selected=${r.id === this.room}>${r.name}</option>`)}
          </select>`,
        )}
        ${sw}
      </div>`;
    const pics = d.list.plans.filter(p => /^https:/.test(p.plan));
    const tile = (r: Resource): TemplateResult =>
      html`<button
        type="button"
        class="sr-tile"
        data-room=${r.id}
        aria-pressed=${r.id === this.room ? 'true' : 'false'}
        @click=${() => {
          this.#pick(r.id);
        }}
      >
        <b>${r.name}</b><span class="ia-muted">${this.#roomLine(r)}</span>
      </button>`;
    return html`<div class="sr-picker">
      ${sw}
      ${pics.map(p => {
        const on = rooms.filter(r => r.place.plan === p.plan && typeof r.place.x === 'number' && typeof r.place.y === 'number');
        return html`<figure class="sr-plan">
          <div class="sr-planbox">
            <img src=${p.plan} alt=${[p.campus, p.building, p.floor].filter(Boolean).join(' › ')} />
            ${on.map(
              r =>
                html`<button
                  type="button"
                  class="sr-pin"
                  style="left:${(r.place.x ?? 0) * 100}%;top:${(r.place.y ?? 0) * 100}%"
                  aria-pressed=${r.id === this.room ? 'true' : 'false'}
                  @click=${() => {
                    this.#pick(r.id);
                  }}
                >
                  ${r.name}
                </button>`,
            )}
          </div>
          <figcaption class="ia-muted">${[p.campus, p.building, p.floor].filter(Boolean).join(' › ')}</figcaption>
        </figure>`;
      })}
      ${[...byPlace(rooms.filter(r => !pics.some(p => p.plan === r.place.plan)))].map(
        ([where, list]) =>
          html`<section class="sr-floor" aria-label=${where || this.t('inst.school.rooms.noPlace')}>
            <h3 class="ad-day">${where || this.t('inst.school.rooms.noPlace')}</h3>
            <div class="sr-tiles">${list.map(tile)}</div>
          </section>`,
      )}
    </div>`;
  }

  #weekView(c: InstContext, d: Rooms): TemplateResult {
    const room = d.list.resources.find(r => r.id === this.room);
    if (!room) return html``;
    const days = weekDays(this.cursor || d.today);
    const res = this.#week.value ?? [];
    const dayFmt = (x: string): string =>
      this.i18n.format.date(x + 'T00:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    return html`<div class="ia-head">
        <h2>${room.name} <span class="ia-muted">${this.#roomLine(room)}</span></h2>
        <span class="ia-row sr-weeknav">
          <button
            type="button"
            class="ia-btn sr-prev"
            aria-label=${this.t('inst.school.cal.prevWeek')}
            @click=${() => {
              this.cursor = addDays(this.cursor, -7);
              void this.#week.reload();
            }}
          >
            ${icon('prev')}
          </button>
          <label class="ia-vh" for="sr-date">${this.t('inst.school.cal.date')}</label>
          <input
            id="sr-date"
            type="date"
            .value=${this.cursor}
            @change=${(e: Event) => {
              const v = (e.target as HTMLInputElement).value;
              if (isDay(v)) {
                this.cursor = v;
                void this.#week.reload();
              }
            }}
          />
          <button
            type="button"
            class="ia-btn sr-next"
            aria-label=${this.t('inst.school.cal.nextWeek')}
            @click=${() => {
              this.cursor = addDays(this.cursor, 7);
              void this.#week.reload();
            }}
          >
            ${icon('forward')}
          </button>
        </span>
      </div>
      ${this.#week.render(
        this.i18n,
        () =>
          html`<ol class="sr-week">
            ${days.map(day => {
              const mine = res.filter(
                r =>
                  localDay(r.from) <= day && day <= localDay(new Date(new Date(r.to).getTime() - 1).toISOString()) && r.status === 'active',
              );
              return html`<li class="sr-day" data-day=${day}>
                <b>${instDayHead(this.i18n, day)}</b>
                ${mine.map(
                  r =>
                    html`<span class="sr-ev" data-res=${r.id}>
                      <span>${this.#time(r.from)}–${this.#time(r.to)} · ${r.title}</span>
                      ${
                        r.reservedBy === c.person || c.can('owner', 'admin')
                          ? html`<button type="button" class="ad-link sr-cancel" @click=${() => void this.#cancel(c, r)}>
                              ${this.t('inst.school.rooms.cancel')}
                            </button>`
                          : nothing
                      }
                    </span>`,
                )}
                <button
                  type="button"
                  class="sr-free"
                  title=${this.t('inst.school.rooms.book')}
                  aria-expanded=${this.booking === day ? 'true' : 'false'}
                  @click=${() => {
                    this.booking = this.booking === day ? '' : day;
                    this.forget();
                  }}
                >
                  ${icon('plus')}<span>${this.t('inst.school.rooms.book')}</span><span class="ia-vh"> ${dayFmt(day)}</span>
                </button>
              </li>`;
            })}
          </ol>`,
      )}
      ${this.failed('cancel')} ${this.booking ? this.#bookForm(c, room, this.booking, dayFmt(this.booking)) : nothing}`;
  }

  #bookForm(c: InstContext, room: Resource, day: string, said: string): TemplateResult {
    return html`<form class="ia-card sr-book" @submit=${(e: Event) => void this.#book(e, c, room.id, day)} novalidate>
      <h3>${this.t('inst.school.rooms.bookTitle', { room: room.name, day: said })}</h3>
      <div class="sc-two">
        ${field('sr-from', this.t('inst.school.rooms.from'), html`<input id="sr-from" name="from" type="time" value="09:00" required />`)}
        ${field('sr-to', this.t('inst.school.rooms.to'), html`<input id="sr-to" name="to" type="time" value="10:00" required />`)}
        ${field('sr-title', this.t('inst.school.rooms.what'), html`<input id="sr-title" name="title" maxlength="200" required />`)}
      </div>
      ${this.failed('book')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
          ${icon('check')}<span>${this.t('inst.school.rooms.bookGo')}</span>
        </button>
        <button type="button" class="ia-btn" @click=${() => (this.booking = '')}>
          ${icon('close')}<span>${this.t('inst.school.rooms.close')}</span>
        </button>
      </div>
    </form>`;
  }

  #findView(c: InstContext, d: Rooms): TemplateResult {
    return html`<form class="sr-findform" @submit=${(e: Event) => void this.#find(e, c)} novalidate>
        <div class="sc-two">
          ${field('sf-day', this.t('inst.school.rooms.day'), html`<input id="sf-day" name="day" type="date" .value=${this.cursor || d.today} required />`)}
          ${field('sf-from', this.t('inst.school.rooms.from'), html`<input id="sf-from" name="from" type="time" value="10:00" required />`)}
          ${field('sf-to', this.t('inst.school.rooms.to'), html`<input id="sf-to" name="to" type="time" value="11:00" required />`)}
          ${field('sf-seats', this.t('inst.school.rooms.minSeats'), html`<input id="sf-seats" name="seats" type="number" min="1" inputmode="numeric" />`)}
        </div>
        ${this.failed('find')}
        <div class="ia-actions">
          <button type="submit" class="ia-btn ia-main sf-go" ?disabled=${!!this.busy}>
            ${icon('search')}<span>${this.t('inst.school.rooms.findGo')}</span>
          </button>
        </div>
      </form>
      ${
        this.free === null
          ? nothing
          : this.free.length
            ? html`<ul class="ia-list sf-free">
                ${this.free.map(
                  r =>
                    html`<li class="ia-item" data-room=${r.id}>
                      <span class="as-split"
                        ><b>${r.name}</b
                        ><button type="button" class="ia-btn ia-main" ?disabled=${!!this.busy} @click=${() => void this.#bookFound(c, r)}>
                          ${icon('check')}<span>${this.t('inst.school.rooms.book')}</span><span class="ia-vh"> ${r.name}</span>
                        </button></span
                      >
                      <span class="ia-muted">${this.#roomLine(r)}</span>
                    </li>`,
                )}
              </ul>`
            : html`<p class="ia-muted">${this.t('inst.school.rooms.noneFree')}</p>`
      }
      ${this.failed('bookFound')}`;
  }

  #addForm(c: InstContext): TemplateResult {
    return html`<details class="ad-fold sr-add">
      <summary>${icon('plus')}<span>${this.t('inst.school.rooms.add')}</span></summary>
      <form @submit=${(e: Event) => void this.#addRoom(e, c)} novalidate>
        <div class="sc-two">
          ${field('sa-name', this.t('inst.school.rooms.name'), html`<input id="sa-name" name="name" required maxlength="120" />`)}
          ${field(
            'sa-kind',
            this.t('inst.school.rooms.kind'),
            html`<select id="sa-kind" name="kind">
              ${RESOURCE_KINDS.map(k => html`<option value=${k}>${this.t('inst.school.resource.' + k)}</option>`)}
            </select>`,
          )}
          ${field('sa-cap', this.t('inst.school.rooms.capacity'), html`<input id="sa-cap" name="capacity" type="number" min="1" inputmode="numeric" />`)}
          ${field('sa-campus', this.t('inst.school.rooms.campus'), html`<input id="sa-campus" name="campus" maxlength="80" />`)}
          ${field('sa-building', this.t('inst.school.rooms.building'), html`<input id="sa-building" name="building" maxlength="80" />`)}
          ${field('sa-floor', this.t('inst.school.rooms.floor'), html`<input id="sa-floor" name="floor" maxlength="80" />`)}
        </div>
        ${this.failed('addRoom')}
        <div class="ia-actions">
          <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
            ${icon('plus')}<span>${this.t('inst.school.rooms.addGo')}</span>
          </button>
        </div>
      </form>
    </details>`;
  }

  #page(c: InstContext, d: Rooms): TemplateResult {
    this.#ensure(d);
    const manage = c.can('owner', 'admin');
    return html`<div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${this.t('inst.school.rooms.title')}</h1>
          ${instTip(this.t.bind(this), this.t('inst.school.rooms.tip'))}</span
        >
        ${instViews(
          c,
          this.t('inst.school.rooms.viewHow'),
          [
            { key: 'week', label: this.t('inst.school.rooms.viewWeek') },
            { key: 'find', label: this.t('inst.school.rooms.viewFind') },
          ],
          this.view,
          { cls: 'sc-views sr-view' },
        )}
      </div>
      ${
        d.list.resources.length
          ? this.view === 'week'
            ? html`${this.#picker(d)} ${this.#weekView(c, d)}`
            : this.#findView(c, d)
          : html`<p class="ia-muted">${this.t('inst.school.rooms.empty')}</p>`
      }
      ${manage ? this.#addForm(c) : nothing}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page sr-page">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }
}
