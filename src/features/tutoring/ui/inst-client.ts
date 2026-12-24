/**
 * #/inst/tutor/client/:clientId — a client's page for their tutor (docs/adr/042–044): the lessons to come (book, move,
 * cancel), the tutor's own notes, the balance with the lessons left in packages (the ledger one step further), the
 * progress reports (a new one is previewed before it is sent) and the lessons as a calendar file.
 * #/inst/tutor/lessons/:clientId — the same page for the client's learner or guardian (TutorLessons): their lessons (book a
 * free slot of the tutor, cancel), their balance and the reports sent to them; never the notes (the server keeps them).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { BookingScreen } from './inst-bookings.ts';
import { DATE, download, field, ico, iso, tutorError, values, WHEN } from './inst-kit.ts';

const DAY = 86_400_000;

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    clientId = ctx.params['clientId'] ?? '';
  const [c, balance, reports] = await Promise.all([
    ctx.ops.tutorGetClient({ tenantId, clientId }),
    ctx.ops.tutorGetBalance({ tenantId, clientId }).catch(() => null),
    ctx.ops
      .tutorGetReport({ tenantId, clientId })
      .then(r => r.reports ?? [])
      .catch(() => []),
  ]);
  const tutor = c.client?.tutorId === ctx.person;
  if (c.client && !tutor) await ctx.people.load([c.client.tutorId]);
  const now = Date.now();
  const slots =
    c.client && !tutor
      ? await ctx.ops
          .tutorFindSlots({ tenantId, tutorId: c.client.tutorId, from: iso(now), to: iso(now + 14 * DAY) })
          .then(s => s.slots.slice(0, 40))
          .catch(() => [])
      : [];
  return { ...c, balance, reports, tutor, slots };
}

export class TutorClient extends BookingScreen {
  #data = new InstLoad(this, load);

  protected changed(): Promise<void> {
    return this.#data.reload();
  }

  /** the screen of a report: the tutor's or the learner's side */
  protected reportScreen = 'tutor.report';

  async #note(e: Event): Promise<void> {
    const c = this.ctx;
    const f = e.currentTarget as HTMLFormElement;
    const text = values(e)['text'] ?? '';
    if (!c || !text) return;
    const input = { tenantId: c.tenant.id, clientId: c.params['clientId'] ?? '', text };
    if (await this.command('note', input, key => c.ops.tutorNote(input, { idempotencyKey: key }))) {
      f.reset();
      await this.#data.reload();
    }
  }

  async #ics(name: string, tutor: boolean): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = {
      tenantId: c.tenant.id,
      clientId: c.params['clientId'] ?? '',
      ...(tutor ? {} : { title: this.t('inst.tutor.ics.lesson') }),
    };
    try {
      download(this.ownerDocument, (await c.ops.tutorGetCalendar(input)).ics, name + '.ics');
    } catch (e) {
      this.problem = { at: 'ics', text: tutorError(this.i18n, e) };
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-tutor">
      ${this.#data.render(this.i18n, d => (d.client ? this.#page(c, d as Required<typeof d>) : html``), {
        when: d => !d.client,
        text: this.t('inst.err.state.not_found'),
      })}
    </section>`;
  }

  #page(c: InstContext, d: Required<Awaited<ReturnType<typeof load>>>): TemplateResult {
    const client = d.client;
    const now = Date.now();
    const coming = d.bookings.filter(b => Date.parse(b.endsAt) > now - DAY);
    const reports = d.tutor ? d.reports : d.reports.filter(r => r.status === 'sent');
    const params = { clientId: client.id };
    // the learner's or guardian's side is named by its tutor (their own label of the client is the tutor's word: S3-02)
    const heading = d.tutor
      ? client.name
      : c.people.name(client.tutorId)
        ? this.t('inst.tutor.lessons.with', { tutor: personName(c, this.t.bind(this), client.tutorId) })
        : this.t('inst.tutor.mine.title');
    return html`<div class="ia-head">
        <h1>${heading}</h1>
        <span class="ia-pill">${this.t('inst.tutor.payer.' + client.payer)}</span>
      </div>
      <div class="ia-actions">
        ${
          d.tutor
            ? html`<a class="ia-btn" href=${c.href('tutor.ledger', params)}>${ico('list', this.t('inst.tutor.ledger.title'))}</a>
                <a class="ia-btn" href=${c.href('tutor.report', params)}>${ico('report', this.t('inst.tutor.report.new'))}</a>`
            : nothing
        }
        <button class="ia-btn" @click=${() => void this.#ics(client.name, d.tutor)}>${ico('download', this.t('inst.tutor.ics.go'))}</button>
        <noema-tip topic=${this.t('inst.tutor.ics.go')}>${this.t('inst.tutor.ics.tip')}</noema-tip>
      </div>
      ${this.said('ics')}

      <section aria-labelledby="tt-lessons">
        <h2 id="tt-lessons">${this.t('inst.tutor.client.lessons')}</h2>
        ${
          coming.length
            ? html`<ul class="ia-list">
                ${coming.map(b => this.bookingItem(b, undefined, d.tutor))}
              </ul>`
            : html`<p class="ia-muted">${this.t('inst.tutor.client.noLessons')}</p>`
        }
        ${d.tutor ? this.#bookAny(client.id) : this.#bookSlot(client.id, d.slots)}
      </section>

      ${
        d.tutor
          ? html`<section aria-labelledby="tt-notes">
              <h2 id="tt-notes">${this.t('inst.tutor.notes.title')}</h2>
              <p class="ia-muted">${this.t('inst.tutor.notes.private')}</p>
              ${
                d.notes.length
                  ? html`<ul class="ia-list">
                      ${d.notes.map(
                        n =>
                          html`<li class="ia-card"><span class="ia-muted">${this.i18n.format.date(n.writtenAt, DATE)}</span>${n.text}</li>`,
                      )}
                    </ul>`
                  : nothing
              }
              <form @submit=${(e: Event) => void this.#note(e)}>
                ${field(this.t('inst.tutor.notes.add'), html`<textarea name="text" required maxlength="4000"></textarea>`)}
                ${this.said('note')} ${this.submit('note', this.t('inst.tutor.notes.save'))}
              </form>
            </section>`
          : nothing
      }

      <section aria-labelledby="tt-balance">
        <h2 id="tt-balance">${this.t('inst.tutor.balance.title')}</h2>
        ${
          d.balance && (d.balance.balances.length || d.balance.packages.length)
            ? this.money(
                d.balance.balances,
                d.balance.packages.filter(p => p.left > 0 && (!p.expiresAt || Date.parse(p.expiresAt) > Date.now())),
              )
            : html`<p class="ia-muted">${this.t('inst.tutor.balance.none')}</p>`
        }
      </section>

      <section aria-labelledby="tt-reports">
        <h2 id="tt-reports">${this.t('inst.tutor.report.list')}</h2>
        ${
          reports.length
            ? html`<ul class="ia-list">
                ${reports.map(
                  r =>
                    html`<li>
                      <a class="ia-item" href=${c.href(this.reportScreen, { ...params, reportId: r.id })}
                        ><span class="tt-split"
                          ><span>${this.i18n.format.date(r.from, DATE)} – ${this.i18n.format.date(r.to, DATE)}</span
                          ><span class="ia-pill">${this.t('inst.tutor.report.' + r.status)}</span></span
                        ></a
                      >
                    </li>`,
                )}
              </ul>`
            : html`<p class="ia-muted">${this.t('inst.tutor.report.none')}</p>`
        }
      </section>`;
  }

  /** the tutor books any time (and length) */
  #bookAny(clientId: string): TemplateResult {
    return html`<details>
      <summary>${ico('plus', this.t('inst.tutor.book.go'))}</summary>
      <form
        class="tt-book"
        @submit=${(e: Event) => {
          const v = values(e);
          void this.book(clientId, new Date(v['at'] ?? '').getTime(), Number(v['minutes']) || undefined);
        }}
      >
        <div class="tt-fields">
          ${field(this.t('inst.tutor.book.at'), html`<input type="datetime-local" name="at" required />`)}
          ${field(
            this.t('inst.tutor.book.minutes'),
            html`<input type="number" name="minutes" min="15" max="240" step="5" inputmode="numeric" />`,
            this.t('inst.tutor.book.minutesTip'),
          )}
        </div>
        ${this.said('book')} ${this.submit('book', this.t('inst.tutor.book.save'))}
      </form>
    </details>`;
  }

  /** a learner or a guardian books one of the tutor's free slots */
  #bookSlot(clientId: string, slots: readonly { readonly startsAt: string }[]): TemplateResult {
    return html`<details>
      <summary>${ico('plus', this.t('inst.tutor.book.go'))}</summary>
      ${
        slots.length
          ? html`<p class="ia-muted">${this.t('inst.tutor.book.pick')}</p>
              <div class="tt-slots">
                ${slots.map(
                  s =>
                    html`<button
                      class="ia-btn"
                      ?disabled=${this.busy === 'book'}
                      @click=${() => void this.book(clientId, Date.parse(s.startsAt))}
                    >
                      ${this.i18n.format.date(s.startsAt, WHEN)}
                    </button>`,
                )}
              </div>`
          : html`<p class="ia-muted">${this.t('inst.tutor.book.noSlots')}</p>`
      }
      ${this.said('book')}
    </details>`;
  }
}

/** the client's page for its learner or guardian */
export class TutorLessons extends TutorClient {
  protected override reportScreen = 'tutor.lessonReport';
}
