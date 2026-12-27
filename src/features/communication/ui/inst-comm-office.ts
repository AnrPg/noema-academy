/**
 * #/inst/comm/office — office hours and their bookings (docs/adr/088; the owner's choice B, the week grid):
 *   staff     their own week in the grid (each slot with how many places are taken), the bookings of that week with
 *             Cancel, and "Edit my hours": weekly windows (day, from, to, slot length, places, a room of the school or a
 *             video link), the notice they want and how far ahead people may book; Publish replaces what was there.
 *   learners and guardians (the school space and Family): pick a member of the staff, their week in the grid — a free
 *             slot is booked with a press (a guardian chooses which child it is for, and may add a note), their own
 *             booking is cancelled with a press — and their bookings to come. Days the school is closed say why.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CommFindSlotsOutput, CommGetOfficeHoursOutput, CommListBookingsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instDayHead, InstLoad, instMenu, peopleSelect, personName, type Member } from '../../../ui/screens/inst/kit.ts';
import { CommScreen } from './inst-comm-kit.ts';
import {
  addDays,
  localDate,
  mondayOf,
  NEW_WINDOW,
  slotsIn,
  windowDraft,
  windowInput,
  windowProblem,
  type WindowDraft,
} from './inst-comm-model.ts';
import { contacts } from './inst-comm-people.ts';

type Week = CommFindSlotsOutput;
type Slot = Week['days'][number]['slots'][number];
type Booking = CommListBookingsOutput['bookings'][number];
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const notFound = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'state.not_found';

interface Data {
  readonly staffId: string;
  readonly week: Week | null;
  readonly hours: CommGetOfficeHoursOutput | null;
  readonly bookings: readonly Booking[];
  readonly rooms: readonly { readonly id: string; readonly name: string }[];
}

export class CommOffice extends CommScreen {
  static override properties = { ...CommScreen.properties };
  #monday = '';
  #staffId = '';
  #people: readonly Member[] = [];
  #wards: readonly string[] = [];
  #for = '';
  #note = '';
  #picked: Slot | null = null;
  #editing = false;
  #windows: WindowDraft[] = [];
  #notice = 12;
  #horizon = 60;
  #data = new InstLoad(this, async (ctx): Promise<Data> => {
    const tenantId = ctx.tenant.id;
    if (!this.#monday) this.#monday = mondayOf(localDate(this.services.clock.now()));
    const own = ctx.can('owner', 'admin', 'teacher', 'staff');
    if (!own && !this.#people.length) {
      this.#people = await contacts(ctx, true);
      if (ctx.can('guardian')) {
        const rules = await ctx.ops.commGetMessagingRules({ tenantId }).catch(() => ({ wards: [] }));
        this.#wards = rules.wards.map(w => w.wardId);
        await ctx.people.load(this.#wards);
        this.#for ||= this.#wards[0] ?? '';
      }
    }
    const staffId = own ? ctx.person : this.#staffId || ctx.query['staff'] || this.#people[0]?.id || '';
    this.#staffId = staffId;
    if (!staffId) return { staffId, week: null, hours: null, bookings: [], rooms: [] };
    const from = new Date(this.#monday + 'T00:00:00Z').getTime() - 86_400_000;
    const span = { from: new Date(from).toISOString(), to: new Date(from + 9 * 86_400_000).toISOString() };
    const [hours, week, bookings, rooms] = await Promise.all([
      ctx.ops.commGetOfficeHours({ tenantId, ...(own ? {} : { staffId }) }).catch((e: unknown) => {
        if (notFound(e)) return null;
        throw e;
      }),
      ctx.ops.commFindSlots({ tenantId, staffId, date: this.#monday }).catch((e: unknown) => {
        if (notFound(e)) return null;
        throw e;
      }),
      ctx.ops.commListBookings({ tenantId, ...span }).then(r => r.bookings),
      own
        ? ctx.ops.orgListResources({ tenantId }).then(
            r => r.resources.filter(x => x.kind === 'room').map(x => ({ id: x.id, name: x.name })),
            () => [],
          )
        : Promise.resolve([]),
    ]);
    if (own && hours && !this.#editing) {
      this.#windows = hours.windows.map(windowDraft);
      this.#notice = hours.noticeHours;
      this.#horizon = hours.horizonDays;
    }
    await ctx.people.load(bookings.flatMap(b => [b.attendeeId, b.bookedBy, b.staffId]));
    return { staffId, week, hours, bookings, rooms };
  });

  #time(iso: string, tz?: string): string {
    return this.i18n.format.date(iso, { hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) });
  }

  #dayName(date: string): string {
    return this.i18n.format.date(date + 'T12:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  #move(days: number): void {
    this.#monday = addDays(this.#monday, days);
    this.#picked = null;
    void this.#data.reload();
  }

  async #book(s: Slot): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = {
      tenantId: c.tenant.id,
      staffId: this.#staffId,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      ...(this.#for ? { forId: this.#for } : {}),
      ...(this.#note.trim() ? { note: this.#note.trim() } : {}),
    };
    const out = await this.act(
      'book',
      input,
      key => c.ops.commBookSlot(input, { idempotencyKey: key }),
      this.t('inst.comm.office.booked', { when: this.when(s.startsAt) }),
    );
    if (!out) return;
    this.#picked = null;
    this.#note = '';
    void this.#data.reload();
  }

  async #cancel(bookingId: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const out = await this.act(
      'cancel',
      bookingId,
      key => c.ops.commCancelSlot({ tenantId: c.tenant.id, bookingId }, { idempotencyKey: key }),
      this.t('inst.comm.office.cancelled'),
    );
    if (out) {
      this.#picked = null;
      void this.#data.reload();
    }
  }

  async #publish(d: Data): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const bad = this.#windows.map(windowProblem).find(Boolean);
    if (bad) {
      this.cmd.fail('publish', this.t('inst.comm.office.bad.' + bad));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      timeZone: d.hours?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      windows: this.#windows.map(windowInput),
      noticeHours: this.#notice,
      horizonDays: this.#horizon,
      ...(d.hours ? { revision: d.hours.revision, exceptions: [...d.hours.exceptions] } : {}),
    };
    const out = await this.act('publish', input, key => c.ops.commPublishOfficeHours(input, { idempotencyKey: key }));
    if (!out) return;
    c.toast(this.t('inst.comm.office.published', { n: out.withdrawn.length }));
    this.#editing = false;
    void this.#data.reload();
  }

  // ── the grid ────────────────────────────────────────────────────────────────────────────────────────────────────────
  #slot(s: Slot, tz: string, own: boolean, d: Data): TemplateResult {
    const t = this.#time(s.startsAt, tz);
    if (own) {
      const taken = d.bookings.filter(b => b.status === 'confirmed' && b.startsAt === s.startsAt);
      const who = taken.map(b => personName(this.ctx ?? never(), k => this.t(k), b.attendeeId)).join(', ');
      return html`<span class="cm-slot ${s.taken ? 'cm-mine' : ''}">${t}${s.taken ? html` · ${who || s.taken}` : nothing}</span>`;
    }
    const state = this.t('inst.comm.office.state.' + s.state);
    if (s.state === 'open' || (s.state === 'mine' && s.bookingId))
      return html`<button
        type="button"
        class="cm-slot ${s.state === 'mine' ? 'cm-mine' : 'cm-open'}"
        aria-label=${`${t}, ${state}`}
        aria-pressed=${this.#picked?.startsAt === s.startsAt ? 'true' : 'false'}
        @click=${() => {
          this.#picked = this.#picked?.startsAt === s.startsAt ? null : s;
          this.cmd.clear();
          this.requestUpdate();
        }}
      >
        ${t}${s.state === 'mine' ? html` · ${state}` : nothing}
      </button>`;
    return html`<span class="cm-slot cm-shut"><span aria-hidden="true">${t}</span><span class="cm-vh">${t}, ${state}</span></span>`;
  }

  #grid(d: Data, own: boolean): TemplateResult {
    const w = d.week;
    const today = localDate(this.services.clock.now());
    const nav = html`<div class="cm-split cm-weeknav">
      ${this.btn(
        this.t('inst.comm.office.prev'),
        () => {
          this.#move(-7);
        },
        { icon: 'prev', small: true, cls: 'cm-prev' },
      )}
      <b>${this.t('inst.comm.office.weekOf', { date: this.#dayName(this.#monday) })}</b>
      ${this.btn(
        this.t('inst.comm.office.next'),
        () => {
          this.#move(7);
        },
        { icon: 'forward', small: true, cls: 'cm-next' },
      )}
    </div>`;
    if (!w)
      return html`${nav}
        <p class="ia-muted">${this.t(own ? 'inst.comm.office.noneOwn' : 'inst.comm.office.noneTheirs')}</p>`;
    return html`${nav}
      <div class="cm-week" role="list" aria-label=${this.t('inst.comm.office.grid')}>
        ${w.days.map(
          day =>
            html`<div class="cm-day ${day.date === today ? 'cm-today' : ''}" role="listitem">
              <b>${instDayHead(this.i18n, day.date)}</b>
              ${
                day.closed
                  ? html`<span class="ia-muted">${this.t('inst.comm.office.closed.' + day.closed)}</span>`
                  : day.slots.length
                    ? day.slots.map(s => this.#slot(s, w.timeZone, own, d))
                    : html`<span class="ia-muted" aria-hidden="true">–</span>`
              }
            </div>`,
        )}
      </div>`;
  }

  #pickedPanel(d: Data): TemplateResult | typeof nothing {
    const s = this.#picked;
    const c = this.ctx;
    if (!s || !c) return nothing;
    const when = this.when(s.startsAt);
    if (s.state === 'mine' && s.bookingId) {
      const id = s.bookingId;
      return html`<div class="ia-card cm-form cm-picked" role="region" aria-label=${when}>
        <p><b>${when}</b> · ${this.t('inst.comm.office.state.mine')}</p>
        ${this.cmd.failure('cancel')}
        <div class="cm-acts">
          ${this.btn(this.t('inst.comm.office.cancelMine'), () => void this.#cancel(id), { icon: 'close', cls: 'cm-cancel-b' })}
        </div>
      </div>`;
    }
    return html`<div class="ia-card cm-form cm-picked" role="region" aria-label=${when}>
      <p>
        <b>${when}</b> · ${this.t('inst.comm.office.with', { name: personName(c, k => this.t(k), d.staffId) })} ·
        ${this.t(s.place.kind === 'room' ? 'inst.comm.office.inRoom' : 'inst.comm.office.byVideo', { room: s.place.roomName ?? '' })}
      </p>
      ${
        this.#wards.length > 1
          ? this.field(
              'cm-for',
              this.t('inst.comm.office.for'),
              html`<select
                id="cm-for"
                @change=${(e: Event) => {
                  this.#for = (e.target as HTMLSelectElement).value;
                }}
              >
                ${this.#wards.map(w => html`<option value=${w} ?selected=${w === this.#for}>${personName(c, k => this.t(k), w)}</option>`)}
              </select>`,
            )
          : this.#wards.length
            ? html`<p class="ia-muted">${this.t('inst.comm.office.forOne', { name: personName(c, k => this.t(k), this.#for) })}</p>`
            : nothing
      }
      ${this.field(
        'cm-note',
        this.t('inst.comm.office.note'),
        html`<input
          id="cm-note"
          maxlength="500"
          .value=${this.#note}
          @input=${(e: Event) => {
            this.#note = (e.target as HTMLInputElement).value;
          }}
        />`,
      )}
      ${this.cmd.failure('book')}
      <div class="cm-acts">
        ${this.btn(this.t('inst.comm.office.book'), () => void this.#book(s), { icon: 'check', main: true, cls: 'cm-book' })}
        ${this.btn(this.t('inst.comm.cancel'), () => {
          this.#picked = null;
          this.requestUpdate();
        })}
      </div>
    </div>`;
  }

  #bookings(d: Data, own: boolean): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const list = d.bookings.filter(b => b.status === 'confirmed' && (own ? b.staffId === c.person : true));
    return html`<h2>${this.t(own ? 'inst.comm.office.weekBookings' : 'inst.comm.office.myBookings')}</h2>
      ${this.cmd.failure('cancel')}
      ${
        list.length
          ? html`<ul class="ia-list">
              ${list.map(
                b =>
                  html`<li class="ia-item cm-booking">
                    <span class="cm-split"
                      ><b>${this.when(b.startsAt)}</b>${instMenu(this.t('inst.comm.office.actions'), [
                        {
                          label: this.t('inst.comm.office.cancelMine'),
                          icon: 'close',
                          cls: 'cm-cancel-b',
                          run: () => void this.#cancel(b.id),
                        },
                      ])}</span
                    >
                    <span class="ia-muted"
                      >${
                        own
                          ? personName(c, k => this.t(k), b.attendeeId)
                          : this.t('inst.comm.office.with', { name: personName(c, k => this.t(k), b.staffId) })
                      }${
                        b.watching ? ' · ' + this.t('inst.comm.office.forOne', { name: personName(c, k => this.t(k), b.attendeeId) }) : ''
                      }${b.note ? ' · ' + b.note : ''}</span
                    >
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-muted">${this.t('inst.comm.office.noBookings')}</p>`
      }`;
  }

  // ── the editor ──────────────────────────────────────────────────────────────────────────────────────────────────────
  #win(w: WindowDraft, i: number, d: Data): TemplateResult {
    const id = (k: string): string => `cm-w${String(i)}-${k}`;
    const set =
      (k: keyof WindowDraft, num = false) =>
      (e: Event) => {
        const v = (e.target as HTMLInputElement).value;
        (w as unknown as Record<string, unknown>)[k] = num ? Number(v) : v;
        this.cmd.clear();
        this.requestUpdate();
      };
    const day = (n: number): string => this.i18n.format.date(Date.UTC(2024, 0, n), { weekday: 'long', timeZone: 'UTC' }); // 2024-01-01 was a Monday
    return html`<fieldset class="ia-card cm-form cm-window">
      <legend class="cm-split">
        <b>${this.t('inst.comm.office.window', { n: i + 1 })}</b>
      </legend>
      <div class="cm-two">
        ${this.field(
          id('day'),
          this.t('inst.comm.office.day'),
          html`<select id=${id('day')} @change=${set('day', true)}>
            ${DAYS.map(n => html`<option value=${n} ?selected=${n === w.day}>${day(n)}</option>`)}
          </select>`,
        )}
        ${this.field(id('from'), this.t('inst.comm.office.from'), html`<input id=${id('from')} type="time" .value=${w.start} @input=${set('start')} />`)}
        ${this.field(id('to'), this.t('inst.comm.office.to'), html`<input id=${id('to')} type="time" .value=${w.end} @input=${set('end')} />`)}
        ${this.field(id('len'), this.t('inst.comm.office.length'), html`<input id=${id('len')} type="number" min="5" max="240" .value=${String(w.slotMinutes)} @input=${set('slotMinutes', true)} />`)}
        ${this.field(id('cap'), this.t('inst.comm.office.places'), html`<input id=${id('cap')} type="number" min="1" max="50" .value=${String(w.capacity)} @input=${set('capacity', true)} />`)}
        ${this.field(
          id('place'),
          this.t('inst.comm.office.place'),
          html`<select id=${id('place')} @change=${set('place')}>
            <option value="video" ?selected=${w.place === 'video'}>${this.t('inst.comm.office.video')}</option>
            ${d.rooms.length ? html`<option value="room" ?selected=${w.place === 'room'}>${this.t('inst.comm.office.room')}</option>` : nothing}
          </select>`,
        )}
        ${
          w.place === 'video'
            ? this.field(
                id('url'),
                this.t('inst.comm.office.url'),
                html`<input id=${id('url')} type="url" placeholder="https://" .value=${w.url} @input=${set('url')} />`,
              )
            : this.field(
                id('room'),
                this.t('inst.comm.office.room'),
                html`<select id=${id('room')} @change=${set('resourceId')}>
                  <option value="">${this.t('inst.comm.office.pickRoom')}</option>
                  ${d.rooms.map(r => html`<option value=${r.id} ?selected=${r.id === w.resourceId}>${r.name}</option>`)}
                </select>`,
              )
        }
      </div>
      <div class="cm-split">
        <span class="ia-muted">${this.t('inst.comm.office.slots', { n: slotsIn(w) })}</span>
        ${this.btn(
          this.t('inst.comm.office.remove'),
          () => {
            this.#windows.splice(i, 1);
            this.requestUpdate();
          },
          { icon: 'trash', small: true, label: this.t('inst.comm.office.removeN', { n: i + 1 }) },
        )}
      </div>
    </fieldset>`;
  }

  #editor(d: Data): TemplateResult {
    return html`<section class="cm-form cm-editor" aria-label=${this.t('inst.comm.office.edit')}>
      <h2>${this.t('inst.comm.office.edit')}</h2>
      ${this.#windows.map((w, i) => this.#win(w, i, d))}
      <div class="cm-acts">
        ${this.btn(
          this.t('inst.comm.office.addWindow'),
          () => {
            this.#windows.push({ ...NEW_WINDOW });
            this.requestUpdate();
          },
          { icon: 'plus', cls: 'cm-add' },
        )}
      </div>
      <div class="cm-two">
        ${this.field(
          'cm-notice',
          this.t('inst.comm.office.notice'),
          html`<input
            id="cm-notice"
            type="number"
            min="0"
            max="336"
            .value=${String(this.#notice)}
            @input=${(e: Event) => (this.#notice = Number((e.target as HTMLInputElement).value))}
          />`,
        )}
        ${this.field(
          'cm-horizon',
          this.t('inst.comm.office.horizon'),
          html`<input
            id="cm-horizon"
            type="number"
            min="1"
            max="180"
            .value=${String(this.#horizon)}
            @input=${(e: Event) => (this.#horizon = Number((e.target as HTMLInputElement).value))}
          />`,
        )}
      </div>
      <p class="cm-note">
        <span class="cm-ico" aria-hidden="true">${icon('today')}</span><span>${this.t('inst.comm.office.calendarNote')}</span>
      </p>
      ${this.cmd.failure('publish')}
      <div class="cm-acts">
        ${this.btn(this.t('inst.comm.office.publish'), () => void this.#publish(d), { icon: 'check', main: true, cls: 'cm-publish' })}
        ${d.hours ? this.btn(this.t('inst.comm.cancel'), () => ((this.#editing = false), void this.#data.reload())) : nothing}
      </div>
    </section>`;
  }

  #own(d: Data): TemplateResult {
    const editing = this.#editing || !d.hours;
    return html`<div class="ia-head">
        <h1>${this.t('inst.comm.office.title')}</h1>
        ${
          editing
            ? nothing
            : this.btn(
                this.t('inst.comm.office.edit'),
                () => {
                  this.#editing = true;
                  this.requestUpdate();
                },
                { icon: 'edit', cls: 'cm-edit-hours' },
              )
        }
      </div>
      ${editing ? this.#editor(d) : html`${this.#grid(d, true)}${this.#bookings(d, true)}`}`;
  }

  #theirs(d: Data): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<div class="ia-head"><h1>${this.t('inst.comm.office.title')}</h1></div>
      ${
        this.#people.length
          ? html`<div class="cm-two">
                <div class="ia-field cm-f">
                  <label for="cm-staff">${this.t('inst.comm.office.whose')}</label>
                  <span
                    @change=${(e: Event) => {
                      this.#staffId = (e.target as HTMLSelectElement).value;
                      this.#picked = null;
                      void this.#data.reload();
                    }}
                    >${peopleSelect('cm-staff', 'staff', this.#people, (k, p) => this.t(k, p), { value: d.staffId })}</span
                  >
                </div>
              </div>
              ${d.staffId ? html`<a class="ia-btn cm-sm cm-profile-link" href=${c.href('comm.staff', { personId: d.staffId })}>${icon('user')}<span>${this.t('inst.comm.office.about', { name: personName(c, k => this.t(k), d.staffId) })}</span></a>` : nothing}
              ${d.staffId ? this.#grid(d, false) : nothing} ${this.#pickedPanel(d)}`
          : html`<p class="ia-muted">${this.t('inst.comm.office.nobody')}</p>`
      }
      ${this.#bookings(d, false)}`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-comm">
      ${this.#data.render(this.i18n, d => (this.staff ? this.#own(d) : this.#theirs(d)))}
    </section>`;
  }
}

function never(): never {
  throw new Error('no context');
}
