/**
 * Lessons on a tutor's screens (docs/adr/042): a booking's row with Move and Cancel, shared by the client's page and the
 * calendar. Moving books the new time first and then cancels the old one, so a refused new time (another lesson then,
 * no free slot) leaves the lesson where it was; the server never lets two lessons of a tutor overlap.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TutorGetClientOutput } from '../../../contracts/generated/ops-sdk.ts';
import { field, ico, iso, localValue, TutorScreen, values, WHEN } from './inst-kit.ts';

export type Booking = NonNullable<TutorGetClientOutput['bookings']>[number];

export abstract class BookingScreen extends TutorScreen {
  static override properties = { ...TutorScreen.properties, asking: { state: true } };
  /** the booking whose cancelling waits for a yes */
  declare asking: string;

  constructor() {
    super();
    this.asking = '';
  }

  /** after a booking changed: load again */
  protected abstract changed(): Promise<void>;

  async book(clientId: string, startsAt: number, minutes?: number): Promise<boolean> {
    const c = this.ctx;
    if (!c || !Number.isFinite(startsAt)) return false;
    const input = { tenantId: c.tenant.id, clientId, startsAt: iso(startsAt), ...(minutes ? { minutes } : {}) };
    const out = await this.command('book', input, key => c.ops.tutorBook(input, { idempotencyKey: key }), this.t('inst.tutor.book.done'));
    if (out) await this.changed();
    return !!out;
  }

  async #cancel(b: Booking): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, bookingId: b.id };
    const out = await this.command('x' + b.id, input, key => c.ops.tutorCancel(input, { idempotencyKey: key }));
    if (!out) return;
    this.asking = '';
    c.toast(this.t(out.late ? 'inst.tutor.cancel.late' : 'inst.tutor.cancel.done', { percent: out.chargePercent }));
    await this.changed();
  }

  async #move(e: Event, b: Booking): Promise<void> {
    const c = this.ctx;
    const at = new Date(values(e)['at'] ?? '').getTime();
    if (!c || !Number.isFinite(at)) return;
    const minutes = Math.round((Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 60_000);
    const input = { tenantId: c.tenant.id, clientId: b.clientId, startsAt: iso(at), minutes };
    const moved = await this.command('m' + b.id, input, key => c.ops.tutorBook(input, { idempotencyKey: key }));
    if (!moved) return;
    const gone = { tenantId: c.tenant.id, bookingId: b.id };
    await this.command('m' + b.id, gone, key => c.ops.tutorCancel(gone, { idempotencyKey: key }), this.t('inst.tutor.move.done'));
    await this.changed();
  }

  /** a lesson: when, how long, its state; Move (the tutor) and Cancel while it is to come */
  bookingItem(b: Booking, name?: TemplateResult, tutor = true): TemplateResult {
    const start = Date.parse(b.startsAt);
    const minutes = Math.round((Date.parse(b.endsAt) - start) / 60_000);
    const open = b.status === 'confirmed' && start > Date.now();
    return html`<li class="ia-card">
      <span class="tt-split">
        <span class=${b.status === 'cancelled' ? 'tt-gone' : ''}
          ><b>${this.i18n.format.date(start, WHEN)}</b> ·
          ${this.t('inst.tutor.minutes', { n: minutes })}${name ? html` · ${name}` : nothing}</span
        >
        ${
          b.status === 'cancelled'
            ? html`<span class="ia-pill"
                >${
                  b.late && b.chargePercent !== undefined
                    ? this.t('inst.tutor.cancel.late', { percent: b.chargePercent })
                    : this.t(b.late ? 'inst.tutor.booking.late' : 'inst.tutor.booking.cancelled')
                }</span
              >`
            : nothing
        }
      </span>
      ${
        open
          ? html`<div class="ia-actions">
                ${
                  this.asking === b.id
                    ? html`<span class="ia-muted">${this.t('inst.tutor.cancel.ask')}</span>
                        <button class="ia-btn" ?disabled=${this.busy === 'x' + b.id} @click=${() => void this.#cancel(b)}>
                          ${ico('check', this.t('inst.tutor.cancel.yes'))}
                        </button>
                        <button
                          class="ia-btn"
                          @click=${() => {
                            this.asking = '';
                          }}
                        >
                          ${ico('close', this.t('inst.tutor.cancel.no'))}
                        </button>`
                    : html`<button
                        class="ia-btn"
                        @click=${() => {
                          this.asking = b.id;
                        }}
                      >
                        ${ico('close', this.t('inst.tutor.cancel.go'))}
                      </button>`
                }
              </div>
              ${
                tutor
                  ? html`<details>
                      <summary>${ico('edit', this.t('inst.tutor.move.go'))}</summary>
                      <form @submit=${(e: Event) => void this.#move(e, b)}>
                        ${field(this.t('inst.tutor.move.to'), html`<input type="datetime-local" name="at" required value=${localValue(start)} />`)}
                        ${this.said('m' + b.id)} ${this.submit('m' + b.id, this.t('inst.tutor.move.save'))}
                      </form>
                    </details>`
                  : nothing
              }
              ${this.said('x' + b.id)}`
          : nothing
      }
    </li>`;
  }
}
