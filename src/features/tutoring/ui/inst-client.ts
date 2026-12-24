/**
 * #/inst/tutor/client/:clientId — a client's page for their tutor (docs/adr/042–044): the lessons to come (book, move,
 * cancel), the tutor's own notes, the balance with the lessons left in packages (the ledger one step further), the
 * progress reports (a new one is previewed before it is sent) and the lessons as a calendar file.
 * The owner's design "summary strip and tabs": the next lesson, the balance and the lessons left on top; Lessons, Money,
 * Notes and Reports as tabs (?tab= opens one); the ledger, a new report and the calendar file under the page's ⋮. The
 * Money tab's Payment received and Charge open the ledger's form of that kind (?new=).
 * #/inst/tutor/lessons/:clientId — the same page for the client's learner or guardian (TutorLessons): their lessons (book a
 * free slot of the tutor, cancel), their balance and the reports sent to them; never the notes (the server keeps them).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { BookingScreen } from './inst-bookings.ts';
import { DATE, download, field, ico, iso, lessonsLeft, money, soon, tutorError, values, WHEN } from './inst-kit.ts';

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
  static override properties = { ...BookingScreen.properties, tab: { state: true } };
  /** the tab shown: lessons, money, notes (the tutor's) or reports; ?tab= opens one */
  declare tab: string;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.tab = '';
  }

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
    const next = d.bookings
      .filter(b => b.status === 'confirmed' && Date.parse(b.startsAt) > now)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
    const reports = d.tutor ? d.reports : d.reports.filter(r => r.status === 'sent');
    const params = { clientId: client.id };
    const balances = d.balance?.balances ?? [];
    const packages = (d.balance?.packages ?? []).filter(p => p.left > 0 && (!p.expiresAt || Date.parse(p.expiresAt) > now));
    const left = lessonsLeft(packages);
    // the learner's or guardian's side is named by its tutor (their own label of the client is the tutor's word: S3-02)
    const heading = d.tutor
      ? client.name
      : c.people.name(client.tutorId)
        ? this.t('inst.tutor.lessons.with', { tutor: personName(c, this.t.bind(this), client.tutorId) })
        : this.t('inst.tutor.mine.title');
    const tabs = [
      { id: 'lessons', label: this.t('inst.tutor.client.lessons') },
      { id: 'money', label: this.t('inst.tutor.client.money') },
      ...(d.tutor ? [{ id: 'notes', label: this.t('inst.tutor.notes.title') }] : []),
      { id: 'reports', label: this.t('inst.tutor.client.reports') },
    ];
    return html`<div class="ia-head">
        <div class="ia-row">
          <h1>${heading}</h1>
          <span class="ia-pill">${this.t('inst.tutor.payer.' + client.payer)}</span>
        </div>
        <noema-menu
          label=${this.t('inst.tutor.more')}
          @noema-select=${(e: CustomEvent<{ value: string }>) => {
            if (e.detail.value === 'ics') void this.#ics(client.name, d.tutor);
          }}
        >
          ${
            d.tutor
              ? html`<noema-menu-item value="ledger" icon="list" href=${c.href('tutor.ledger', params)}
                    >${this.t('inst.tutor.ledger.title')}</noema-menu-item
                  >
                  <noema-menu-item value="report" icon="report" href=${c.href('tutor.report', params)}
                    >${this.t('inst.tutor.report.new')}</noema-menu-item
                  >`
              : nothing
          }
          <noema-menu-item value="ics" icon="download" sub=${this.t('inst.tutor.ics.tip')}>${this.t('inst.tutor.ics.go')}</noema-menu-item>
        </noema-menu>
      </div>
      ${this.said('ics')}
      <div class="tt-tiles">
        ${this.tile(this.t('inst.tutor.client.next'), next ? soon(this.i18n, next.startsAt) : this.t('inst.tutor.client.noNext'))}
        ${balances.map(x =>
          this.tile(
            this.t(x.owed < 0 ? 'inst.tutor.balance.credit' : 'inst.tutor.balance.owed'),
            money(this.i18n, Math.abs(x.owed), x.currency),
          ),
        )}
        ${left ? this.tile(this.t('inst.tutor.package.left'), this.t('inst.tutor.package.count', { n: left.left, of: left.of })) : nothing}
      </div>
      <noema-tabs
        .tabs=${tabs}
        selected=${this.tab || c.query['tab'] || 'lessons'}
        label=${heading}
        @noema-change=${(e: CustomEvent<{ id: string }>) => {
          this.tab = e.detail.id;
        }}
      >
        <section slot="lessons" class="tt-pane" aria-label=${this.t('inst.tutor.client.lessons')}>
          ${
            coming.length
              ? html`<ul class="ia-list">
                  ${coming.map(b => this.bookingItem(b, undefined, d.tutor))}
                </ul>`
              : html`<p class="ia-muted">${this.t('inst.tutor.client.noLessons')}</p>`
          }
          ${d.tutor ? this.#bookAny(client.id) : this.#bookSlot(client.id, d.slots)}
        </section>
        <section slot="money" class="tt-pane" aria-label=${this.t('inst.tutor.client.money')}>
          ${
            balances.length || packages.length
              ? this.money(balances, packages, true)
              : html`<p class="ia-muted">${this.t('inst.tutor.balance.none')}</p>`
          }
          ${
            d.tutor
              ? html`<div class="ia-actions">
                  <a class="ia-btn" href=${c.href('tutor.ledger', params, { new: 'payment' })}
                    >${ico('plus', this.t('inst.tutor.payment.title'))}</a
                  >
                  <a class="ia-btn" href=${c.href('tutor.ledger', params, { new: 'charge' })}
                    >${ico('plus', this.t('inst.tutor.charge.title'))}</a
                  >
                  <a class="ia-btn" href=${c.href('tutor.ledger', params)}>${ico('list', this.t('inst.tutor.ledger.title'))}</a>
                </div>`
              : nothing
          }
        </section>
        ${
          d.tutor
            ? html`<section slot="notes" class="tt-pane" aria-label=${this.t('inst.tutor.notes.title')}>
                <p class="ia-muted">${this.t('inst.tutor.notes.private')}</p>
                ${
                  d.notes.length
                    ? html`<ul class="ia-list">
                        ${d.notes.map(
                          n =>
                            html`<li class="ia-card">
                              <span class="ia-muted">${this.i18n.format.date(n.writtenAt, DATE)}</span>${n.text}
                            </li>`,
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
        <section slot="reports" class="tt-pane" aria-label=${this.t('inst.tutor.client.reports')}>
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
          ${
            d.tutor
              ? html`<a class="ia-btn tt-start" href=${c.href('tutor.report', params)}
                  >${ico('report', this.t('inst.tutor.report.new'))}</a
                >`
              : nothing
          }
        </section>
      </noema-tabs>`;
  }

  /** a figure of the summary strip: the value large, its label under it */
  tile(label: string, value: string): TemplateResult {
    return html`<div class="tt-tile"><b>${value}</b><span class="ia-muted">${label}</span></div>`;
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
