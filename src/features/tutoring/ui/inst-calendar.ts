/**
 * #/inst/tutor/calendar?week=YYYY-MM-DD — a tutor's week (docs/adr/042, 044): each day's lessons of every client (move,
 * cancel), the free slots the server works out from the weekly hours (one press fills the booking form), booking a
 * client at any time, and all lessons as a calendar file (.ics) to import elsewhere.
 * The owner's design "week grid": seven columns on a wide screen (a lesson pressed shows below the grid with Move and
 * Cancel), and on a phone a row of days with one day below; Earlier and Later as icon buttons; Book a lesson, the
 * weekly hours and the calendar file under the page's ⋮. The grid or the row is chosen by the page's own width.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { BookingScreen, type Booking } from './inst-bookings.ts';
import { dateValue, dayStart, download, field, iso, localValue, tutorError, values, weekStart } from './inst-kit.ts';

const DAY = 86_400_000;

const weekOf = (ctx: InstContext): number => {
  const q = ctx.query['week'];
  const t = q ? new Date(q + 'T12:00:00').getTime() : NaN;
  return weekStart(Number.isFinite(t) ? t : Date.now());
};

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const from = weekOf(ctx),
    to = from + 7 * DAY + 3_600_000;
  // S3-13: the week's lessons in one call (tutor.list_bookings), the clients for the booking form, the free slots: in parallel
  const [clients, bookings, slots] = await Promise.all([
    ctx.ops.tutorGetClient({ tenantId }).then(x => x.clients ?? []),
    ctx.ops.tutorListBookings({ tenantId, from: iso(from), to: iso(to) }).then(x => x.items),
    ctx.ops
      .tutorFindSlots({ tenantId, tutorId: ctx.person, from: iso(Math.max(from, Date.now())), to: iso(to) })
      .then(s => s.slots)
      .catch(() => null),
  ]);
  return { from, clients, bookings, slots };
}

export class TutorCalendar extends BookingScreen {
  static override properties = {
    ...BookingScreen.properties,
    at: { state: true },
    booking: { state: true },
    day: { state: true },
    picked: { state: true },
  };
  /** the start a free time put into the booking form */
  declare at: string;
  /** the booking form is open */
  declare booking: boolean;
  /** the day shown on a narrow screen (its start; 0: today in this week, else its Monday) */
  declare day: number;
  /** the lesson pressed in the week grid, shown with Move and Cancel under it */
  declare picked: string;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.at = '';
    this.booking = false;
    this.day = 0;
    this.picked = '';
  }

  protected changed(): Promise<void> {
    return this.#data.reload();
  }

  async #ics(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    try {
      download(this.ownerDocument, (await c.ops.tutorGetCalendar({ tenantId: c.tenant.id })).ics, this.t('inst.tutor.ics.file') + '.ics');
    } catch (e) {
      this.problem = { at: 'ics', text: tutorError(this.i18n, e) };
    }
  }

  /** a free time pressed: the booking form opens with it */
  #free(startsAt: string): void {
    this.at = localValue(Date.parse(startsAt));
    this.booking = true;
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.tt-bookform select')?.focus());
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const from = weekOf(c);
    const week = (t: number) => c.href('tutor.calendar', {}, { week: dateValue(t) });
    return html`<section class="ia-page ia-tutor tt-cal">
      <div class="ia-head">
        <div>
          <h1>${this.t('inst.tutor.calendar.title')}</h1>
          <p class="ia-muted">
            ${this.i18n.format.date(from, { day: 'numeric', month: 'short' })} –
            ${this.i18n.format.date(from + 6 * DAY, { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>
        <div class="ia-actions">
          <nav class="ia-row" aria-label=${this.t('inst.tutor.calendar.weeks')}>
            <a
              class="ia-btn tt-icon"
              href=${week(from - 7 * DAY)}
              aria-label=${this.t('inst.tutor.calendar.prev')}
              title=${this.t('inst.tutor.calendar.prev')}
              ><span class="ia-ico" aria-hidden="true">${icon('prev')}</span></a
            >
            <a
              class="ia-btn tt-icon"
              href=${week(from + 7 * DAY)}
              aria-label=${this.t('inst.tutor.calendar.next')}
              title=${this.t('inst.tutor.calendar.next')}
              ><span class="ia-ico" aria-hidden="true">${icon('forward')}</span></a
            >
          </nav>
          <noema-menu
            label=${this.t('inst.tutor.more')}
            @noema-select=${(e: CustomEvent<{ value: string }>) => {
              if (e.detail.value === 'book') this.booking = true;
              if (e.detail.value === 'ics') void this.#ics();
            }}
          >
            <noema-menu-item value="book" icon="plus">${this.t('inst.tutor.book.go')}</noema-menu-item>
            <noema-menu-item value="hours" icon="settings" href=${c.href('tutor.hours')}
              >${this.t('inst.tutor.hours.title')}</noema-menu-item
            >
            <noema-menu-item value="ics" icon="download" sub=${this.t('inst.tutor.ics.tipAll')}
              >${this.t('inst.tutor.ics.go')}</noema-menu-item
            >
          </noema-menu>
        </div>
      </div>
      ${this.said('ics')} ${this.#data.render(this.i18n, d => this.#week(c, d))}
    </section>`;
  }

  #bookForm(d: Awaited<ReturnType<typeof load>>): TemplateResult {
    return html`<div class="ia-card tt-bookform">
      <div class="tt-split">
        <h2>${this.t('inst.tutor.book.go')}</h2>
        <button
          type="button"
          class="ia-btn tt-icon"
          aria-label=${this.t('inst.tutor.calendar.close')}
          title=${this.t('inst.tutor.calendar.close')}
          @click=${() => {
            this.booking = false;
            this.at = '';
          }}
        >
          <span class="ia-ico" aria-hidden="true">${icon('close')}</span>
        </button>
      </div>
      ${
        d.clients.length
          ? html`<form
              @submit=${async (e: Event) => {
                const v = values(e);
                if (await this.book(v['client'] ?? '', new Date(v['at'] ?? '').getTime())) {
                  this.at = '';
                  this.booking = false;
                }
              }}
            >
              <div class="tt-fields">
                ${field(
                  this.t('inst.tutor.book.client'),
                  html`<select name="client" required>
                    ${d.clients.map(x => html`<option value=${x.id}>${x.name}</option>`)}
                  </select>`,
                )}
                ${field(this.t('inst.tutor.book.at'), html`<input type="datetime-local" name="at" required .value=${this.at} />`)}
              </div>
              ${this.said('book')} ${this.submit('book', this.t('inst.tutor.book.save'))}
            </form>`
          : html`<p class="ia-muted">${this.t('inst.tutor.clients.empty')}</p>`
      }
    </div>`;
  }

  #week(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const names = new Map(d.clients.map(x => [x.id, x.name]));
    const who = (b: Booking & { readonly clientName?: string }): string => b.clientName ?? names.get(b.clientId) ?? '';
    const name = (b: Booking) => html`<a href=${c.href('tutor.client', { clientId: b.clientId })}>${who(b)}</a>`;
    const time = (t: string): string => this.i18n.format.time(t, { hour: '2-digit', minute: '2-digit' });
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = dayStart(d.from + i * DAY + DAY / 2),
        end = day + DAY;
      const at = (x: { readonly startsAt: string }) => Date.parse(x.startsAt) >= day && Date.parse(x.startsAt) < end;
      return { day, lessons: d.bookings.filter(at), free: (d.slots ?? []).filter(at).slice(0, 16) };
    });
    const today = dayStart(Date.now());
    const shown = days.find(x => x.day === this.day) ?? days.find(x => x.day === today) ?? days[0];
    const picked = d.bookings.find(b => b.id === this.picked);
    const freeBtn = (s: { readonly startsAt: string }) =>
      html`<button
        type="button"
        class="tt-fr"
        @click=${() => {
          this.#free(s.startsAt);
        }}
      >
        ${this.t('inst.tutor.calendar.freeAt', { time: time(s.startsAt) })}
      </button>`;
    return html`${d.slots === null ? html`<p class="ia-muted">${this.t('inst.tutor.calendar.noHours')}</p>` : nothing}
      ${this.booking ? this.#bookForm(d) : nothing}
      <div class="tt-grid" role="list" aria-label=${this.t('inst.tutor.calendar.days')}>
        ${days.map(
          x =>
            html`<section
              role="listitem"
              class=${x.day === today ? 'tt-col tt-today' : 'tt-col'}
              aria-label=${this.i18n.format.date(x.day, { weekday: 'long', day: 'numeric', month: 'long' })}
            >
              <h2>${this.i18n.format.date(x.day, { weekday: 'short', day: 'numeric' })}</h2>
              ${x.lessons.map(
                b =>
                  html`<button
                    type="button"
                    class=${b.status === 'cancelled' ? 'tt-ev tt-gone' : 'tt-ev'}
                    aria-pressed=${String(this.picked === b.id)}
                    @click=${() => {
                      this.picked = this.picked === b.id ? '' : b.id;
                    }}
                  >
                    <b>${time(b.startsAt)}</b> ${who(b)}
                  </button>`,
              )}
              ${x.free.map(freeBtn)}
            </section>`,
        )}
      </div>
      ${
        picked
          ? html`<ul class="ia-list tt-grid-pick">
              ${this.bookingItem(picked, name(picked))}
            </ul>`
          : nothing
      }
      <div class="tt-narrow">
        <noema-tabs
          .tabs=${days.map(x => ({ id: String(x.day), label: this.i18n.format.date(x.day, { weekday: 'short' }) }))}
          selected=${String(shown?.day ?? '')}
          label=${this.t('inst.tutor.calendar.days')}
          @noema-change=${(e: CustomEvent<{ id: string }>) => {
            this.day = Number(e.detail.id);
          }}
        >
          ${
            shown
              ? html`<section
                  slot=${String(shown.day)}
                  class="tt-day"
                  aria-label=${this.i18n.format.date(shown.day, { weekday: 'long', day: 'numeric', month: 'long' })}
                >
                  <h2>${this.i18n.format.date(shown.day, { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
                  ${
                    shown.lessons.length
                      ? html`<ul class="ia-list">
                          ${shown.lessons.map(b => this.bookingItem(b, name(b)))}
                        </ul>`
                      : nothing
                  }
                  ${
                    shown.free.length
                      ? html`<div class="tt-slots" role="group" aria-label=${this.t('inst.tutor.calendar.free')}>
                          ${shown.free.map(freeBtn)}
                        </div>`
                      : nothing
                  }
                  ${!shown.lessons.length && !shown.free.length ? html`<p class="ia-muted">${this.t('inst.tutor.calendar.nothing')}</p>` : nothing}
                </section>`
              : nothing
          }
        </noema-tabs>
      </div>`;
  }
}
