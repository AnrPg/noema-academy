/**
 * #/inst/tutor/calendar?week=YYYY-MM-DD — a tutor's week (docs/adr/042, 044): each day's lessons of every client (move,
 * cancel), the free slots the server works out from the weekly hours (one press fills the booking form), booking a
 * client at any time, and all lessons as a calendar file (.ics) to import elsewhere.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { BookingScreen, type Booking } from './inst-bookings.ts';
import { dateValue, dayStart, download, field, ico, iso, localValue, tutorError, values, weekStart } from './inst-kit.ts';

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
  static override properties = { ...BookingScreen.properties, at: { state: true } };
  /** the start a free slot put into the booking form */
  declare at: string;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.at = '';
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

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const from = weekOf(c);
    const week = (t: number) => c.href('tutor.calendar', {}, { week: dateValue(t) });
    return html`<section class="ia-page ia-tutor">
      <div class="ia-head">
        <h1>${this.t('inst.tutor.calendar.title')}</h1>
        <div class="ia-actions">
          <a class="ia-btn" href=${c.href('tutor.hours')}>${ico('settings', this.t('inst.tutor.hours.title'))}</a>
          <button class="ia-btn" @click=${() => void this.#ics()}>${ico('download', this.t('inst.tutor.ics.go'))}</button>
          <noema-tip topic=${this.t('inst.tutor.ics.go')}>${this.t('inst.tutor.ics.tipAll')}</noema-tip>
        </div>
      </div>
      ${this.said('ics')}
      <nav class="tt-split" aria-label=${this.t('inst.tutor.calendar.weeks')}>
        <a class="ia-btn" href=${week(from - 7 * DAY)}>${ico('prev', this.t('inst.tutor.calendar.prev'))}</a>
        <b
          >${this.i18n.format.date(from, { day: 'numeric', month: 'short' })} –
          ${this.i18n.format.date(from + 6 * DAY, { day: 'numeric', month: 'short', year: 'numeric' })}</b
        >
        <a class="ia-btn" href=${week(from + 7 * DAY)}
          ><span>${this.t('inst.tutor.calendar.next')}</span><span class="ia-ico" aria-hidden="true">${icon('forward')}</span></a
        >
      </nav>
      ${this.#data.render(this.i18n, d => this.#week(c, d))}
    </section>`;
  }

  #week(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const names = new Map(d.clients.map(x => [x.id, x.name]));
    const name = (b: Booking & { readonly clientName?: string }) =>
      html`<a href=${c.href('tutor.client', { clientId: b.clientId })}>${b.clientName ?? names.get(b.clientId) ?? ''}</a>`;
    const days = Array.from({ length: 7 }, (_, i) => dayStart(d.from + i * DAY + DAY / 2));
    return html`${d.slots === null ? html`<p class="ia-muted">${this.t('inst.tutor.calendar.noHours')}</p>` : nothing}
      <details ?open=${!!this.at}>
        <summary>${ico('plus', this.t('inst.tutor.book.go'))}</summary>
        ${
          d.clients.length
            ? html`<form
                @submit=${async (e: Event) => {
                  const v = values(e);
                  if (await this.book(v['client'] ?? '', new Date(v['at'] ?? '').getTime())) this.at = '';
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
      </details>
      ${days.map(day => {
        const end = day + DAY;
        const lessons = d.bookings.filter(b => Date.parse(b.startsAt) >= day && Date.parse(b.startsAt) < end);
        const free = (d.slots ?? []).filter(s => Date.parse(s.startsAt) >= day && Date.parse(s.startsAt) < end).slice(0, 16);
        return html`<section class="tt-day" aria-label=${this.i18n.format.date(day, { weekday: 'long', day: 'numeric', month: 'long' })}>
          <h2>${this.i18n.format.date(day, { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
          ${
            lessons.length
              ? html`<ul class="ia-list">
                  ${lessons.map(b => this.bookingItem(b, name(b)))}
                </ul>`
              : nothing
          }
          ${
            free.length
              ? html`<div class="tt-slots" role="group" aria-label=${this.t('inst.tutor.calendar.free')}>
                  ${free.map(
                    s =>
                      html`<button
                        class="ia-btn"
                        @click=${() => {
                          this.at = localValue(Date.parse(s.startsAt));
                          this.scrollIntoView({ block: 'start' });
                        }}
                      >
                        ${this.i18n.format.time(s.startsAt, { hour: '2-digit', minute: '2-digit' })}
                      </button>`,
                  )}
                </div>`
              : nothing
          }
          ${!lessons.length && !free.length ? html`<p class="ia-muted">${this.t('inst.tutor.calendar.nothing')}</p>` : nothing}
        </section>`;
      })}`;
  }
}
