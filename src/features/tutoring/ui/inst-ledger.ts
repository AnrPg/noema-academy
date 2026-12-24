/**
 * #/inst/tutor/client/:clientId/ledger — a client's ledger for their tutor (docs/adr/043): what is owed per currency, the
 * packages with the lessons left, every entry (newest first), and one "New entry" form with a kind switch (S3-19): a
 * charge (a lesson, a late cancelling or something else), a payment received (the manual provider: cash, transfer,
 * card…), a refund of a payment, a package of lessons. Nothing is changed later: a mistake is put right by a new entry.
 * Amounts are typed in the interface language's way (1.234,50 in German) with the currency's own decimals (S3-25);
 * the currency starts as the tenant's (org.get_settings), else the last entry's. ?new=<kind> opens the form on that kind.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { IconName } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { DATE, digits, field, ico, iso, money, toMinor, TutorScreen, values, WHEN } from './inst-kit.ts';

const METHODS = ['cash', 'bank_transfer', 'card', 'online', 'other'] as const;
const FOR = ['lesson', 'late_cancel', 'other'] as const;
const KINDS = ['charge', 'payment', 'refund', 'package'] as const;
type Kind = (typeof KINDS)[number];
type V = Record<string, string>;
type Base = { tenantId: string; clientId: string };

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    clientId = ctx.params['clientId'] ?? '';
  const [c, b, currency] = await Promise.all([
    ctx.ops.tutorGetClient({ tenantId, clientId }),
    ctx.ops.tutorGetBalance({ tenantId, clientId }),
    ctx.ops.orgGetSettings({ tenantId }).then(
      x => (x.saved ? x.currency : null),
      () => null,
    ),
  ]);
  return { client: c.client, bookings: c.bookings ?? [], ...b, currency: currency ?? b.entries.at(-1)?.currency ?? 'EUR' };
}

/** optional fields of an input: only those given */
const opt = (o: Record<string, string | number | undefined>): Record<string, string | number> =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== ''));

export class TutorLedger extends TutorScreen {
  static override properties = { ...TutorScreen.properties, chargeFor: { state: true }, kind: { state: true }, cur: { state: true } };
  declare chargeFor: (typeof FOR)[number];
  /** the kind of the new entry */
  declare kind: Kind;
  /** the currency typed (its decimals set the amount's) */
  declare cur: string;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.chargeFor = 'lesson';
    this.kind = 'charge';
    this.cur = '';
  }

  /** the new entry's form: its fields and button; `make` gives the command's input (null: an amount is wrong) */
  #form<T>(
    at: string,
    i: IconName,
    body: TemplateResult,
    make: (v: V, base: Base) => T | null,
    call: (input: T, key: string) => Promise<unknown>,
  ): TemplateResult {
    const run = async (e: Event): Promise<void> => {
      const c = this.ctx;
      const f = e.currentTarget as HTMLFormElement;
      const v = values(e);
      if (!c) return;
      const input = make(v, { tenantId: c.tenant.id, clientId: c.params['clientId'] ?? '' });
      v['currency'] ??= this.#currency();
      if (input === null) {
        this.problem = { at, text: this.t('inst.tutor.ledger.badAmount') };
        return;
      }
      if (await this.command(at, input, key => call(input, key), this.t('inst.tutor.ledger.saved'))) {
        f.reset();
        this.#typed.clear();
        await this.#data.reload();
      }
    };
    return html`<form class=${'tt-' + at} @submit=${(e: Event) => void run(e)}>
      ${body} ${this.said(at)} ${this.submit(at, this.t(`inst.tutor.${at}.save`), i)}
    </form>`;
  }

  #currency(): string {
    return this.cur || (this.#data.value?.currency ?? 'EUR');
  }

  #amount(required: boolean, tip?: string, currency = true): TemplateResult {
    const cur = this.#currency();
    return html`<div class="tt-fields">
      ${field(this.t('inst.tutor.ledger.amount'), this.#money('amount', required, cur), tip)}
      ${
        currency
          ? field(
              this.t('inst.tutor.ledger.currency'),
              html`<input
                name="currency"
                required
                pattern="[A-Za-z]{3}"
                maxlength="3"
                .value=${cur}
                @change=${(e: Event) => {
                  this.cur = (e.target as HTMLInputElement).value.toUpperCase();
                }}
              />`,
            )
          : nothing
      }
    </div>`;
  }

  /** an amount typed as text in the interface language's way, with as many decimals as the currency has (none for JPY) */
  #money(name: string, required: boolean, currency: string): TemplateResult {
    const n = digits(currency);
    const typed = this.#typed.get(name) ?? '';
    const minor = typed ? toMinor(typed, currency, this.i18n.locale()) : NaN;
    // the amount as it will be saved, beside the field, before saving (R2-S3-09)
    const echo = typed
      ? Number.isNaN(minor)
        ? this.t('inst.tutor.ledger.badAmount')
        : this.t('inst.tutor.ledger.echo', { amount: money(this.i18n, minor, currency) })
      : '';
    return html`<input
        name=${name}
        inputmode=${n ? 'decimal' : 'numeric'}
        autocomplete="off"
        placeholder=${this.i18n.format.number(0, { minimumFractionDigits: n, maximumFractionDigits: n })}
        ?required=${required}
        @input=${(e: Event) => {
          this.#typed.set(name, (e.target as HTMLInputElement).value);
          this.requestUpdate();
        }}
      /><output class="ia-muted tt-echo" aria-live="polite">${echo}</output>`;
  }

  /** what is typed in each amount field (for its echo) */
  #typed = new Map<string, string>();

  /** ?new=<kind> (the client page's Payment received, Charge): the new entry's form opens on that kind, once */
  #asked = false;

  override willUpdate(): void {
    const k = this.ctx?.query['new'];
    if (this.#asked || !this.ctx) return;
    this.#asked = true;
    if (k && (KINDS as readonly string[]).includes(k)) this.kind = k as Kind;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-tutor">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }

  #page(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const cur = (v: V): string => (v['currency'] ?? this.#currency()).toUpperCase();
    const amount = (v: V, k = 'amount', currency = cur(v)): number | undefined =>
      v[k] ? toMinor(v[k], currency, this.i18n.locale()) : undefined;
    const describe = field(this.t('inst.tutor.ledger.description'), html`<input name="description" maxlength="200" />`);
    const payments = d.entries.filter(x => x.kind === 'payment');
    const bookings = d.bookings.filter(b => (this.chargeFor === 'lesson' ? b.status === 'confirmed' : b.late));
    const select = (name: string, opts: readonly TemplateResult[], change?: (e: Event) => void) =>
      html`<select name=${name} required @change=${change}>
        ${opts}
      </select>`;
    return html`<div class="ia-head">
        <h1>${this.t('inst.tutor.ledger.title')}</h1>
        ${d.client ? html`<span class="ia-pill">${d.client.name}</span>` : nothing}
      </div>
      <p class="ia-muted">${this.t('inst.tutor.ledger.lead')}</p>
      ${this.money(d.balances, d.packages, true)}
      <section aria-labelledby="tt-entries">
        <h2 id="tt-entries">${this.t('inst.tutor.ledger.entries')}</h2>
        ${
          d.entries.length
            ? html`<ul class="ia-list">
                ${[...d.entries].reverse().map(
                  x =>
                    html`<li class="ia-card">
                      <span class="tt-split"
                        ><b>${this.t('inst.tutor.entry.' + x.kind)} · ${this.t('inst.tutor.category.' + x.category)}</b
                        ><b>${money(this.i18n, x.amount, x.currency)}</b></span
                      >
                      <span class="ia-muted"
                        >${this.i18n.format.date(x.recordedAt, WHEN)}${x.description ? html` · ${x.description}` : nothing}</span
                      >
                    </li>`,
                )}
              </ul>`
            : html`<p class="ia-muted">${this.t('inst.tutor.ledger.empty')}</p>`
        }
      </section>
      <details class="tt-new" ?open=${!!c.query['new']}>
        <summary>${ico('plus', this.t('inst.tutor.ledger.new'))}</summary>
        <div class="tt-fields">
          ${field(
            this.t('inst.tutor.ledger.kind'),
            select(
              'kind',
              KINDS.filter(k => k !== 'refund' || payments.length).map(
                k => html`<option value=${k} ?selected=${this.kind === k}>${this.t(`inst.tutor.${k}.title`)}</option>`,
              ),
              e => {
                this.kind = (e.target as HTMLSelectElement).value as Kind;
              },
            ),
          )}
        </div>
        ${
          this.kind !== 'charge'
            ? nothing
            : this.#form(
                'charge',
                'plus',
                html`<div class="tt-fields">
                    ${field(
                      this.t('inst.tutor.charge.for'),
                      select(
                        'for',
                        FOR.map(
                          k => html`<option value=${k} ?selected=${this.chargeFor === k}>${this.t('inst.tutor.category.' + k)}</option>`,
                        ),
                        e => {
                          this.chargeFor = (e.target as HTMLSelectElement).value as (typeof FOR)[number];
                        },
                      ),
                    )}
                    ${
                      this.chargeFor === 'other'
                        ? nothing
                        : field(
                            this.t('inst.tutor.charge.booking'),
                            select(
                              'booking',
                              bookings.map(b => html`<option value=${b.id}>${this.i18n.format.date(b.startsAt, WHEN)}</option>`),
                            ),
                          )
                    }
                  </div>
                  ${this.#amount(this.chargeFor === 'other', this.chargeFor === 'other' ? undefined : this.t('inst.tutor.ledger.amountTip'))}
                  ${
                    this.chargeFor === 'late_cancel'
                      ? field(
                          this.t('inst.tutor.charge.price'),
                          this.#money('price', false, this.#currency()),
                          this.t('inst.tutor.charge.priceTip'),
                        )
                      : nothing
                  }
                  ${describe}`,
                (v, base) => {
                  const a = amount(v),
                    price = amount(v, 'price');
                  if (Number.isNaN(a) || Number.isNaN(price)) return null;
                  const late = this.chargeFor === 'late_cancel' && price !== undefined;
                  return {
                    ...base,
                    for: this.chargeFor,
                    ...opt({
                      bookingId: this.chargeFor === 'other' ? undefined : v['booking'],
                      amount: a,
                      currency: a !== undefined || late ? cur(v) : undefined,
                      lessonPrice: late ? price : undefined,
                      description: v['description'],
                    }),
                  };
                },
                (input, key) => c.ops.tutorRecordCharge(input, { idempotencyKey: key }),
              )
        }
        ${
          this.kind !== 'payment'
            ? nothing
            : this.#form(
                'payment',
                'plus',
                html`${this.#amount(true)}
                  <div class="tt-fields">
                    ${field(
                      this.t('inst.tutor.payment.method'),
                      select(
                        'method',
                        METHODS.map(m => html`<option value=${m}>${this.t('inst.tutor.category.' + m)}</option>`),
                      ),
                      this.t('inst.tutor.payment.methodTip'),
                    )}
                    ${field(this.t('inst.tutor.payment.reference'), html`<input name="reference" maxlength="200" />`)}
                  </div>
                  ${describe}`,
                (v, base) => {
                  const a = amount(v);
                  return a === undefined || Number.isNaN(a) || a < 1
                    ? null
                    : {
                        ...base,
                        amount: a,
                        currency: cur(v),
                        method: (v['method'] ?? 'cash') as (typeof METHODS)[number],
                        ...opt({ reference: v['reference'], description: v['description'] }),
                      };
                },
                (input, key) => c.ops.tutorRecordPayment(input, { idempotencyKey: key }),
              )
        }
        ${
          this.kind === 'refund' && payments.length
            ? this.#form(
                'refund',
                'undo',
                html`<div class="tt-fields">
                    ${field(
                      this.t('inst.tutor.refund.payment'),
                      select(
                        'payment',
                        payments.map(
                          p =>
                            html`<option value=${p.id}>
                              ${this.i18n.format.date(p.recordedAt, DATE)} · ${money(this.i18n, p.amount, p.currency)}
                            </option>`,
                        ),
                      ),
                    )}
                  </div>
                  ${this.#amount(false, this.t('inst.tutor.refund.amountTip'), false)} ${describe}`,
                (v, base) => {
                  const p = payments.find(x => x.id === v['payment']);
                  const a = p ? amount(v, 'amount', p.currency) : NaN;
                  return !p || Number.isNaN(a) ? null : { ...base, paymentId: p.id, ...opt({ amount: a, description: v['description'] }) };
                },
                (input, key) => c.ops.tutorRefund(input, { idempotencyKey: key }),
              )
            : nothing
        }
        ${
          this.kind !== 'package'
            ? nothing
            : this.#form(
                'package',
                'plus',
                html`<div class="tt-fields">
                    ${field(this.t('inst.tutor.package.lessons'), html`<input name="lessons" type="number" min="1" max="200" step="1" required inputmode="numeric" />`)}
                    ${field(this.t('inst.tutor.package.expires'), html`<input name="expires" type="date" />`, this.t('inst.tutor.package.expiresTip'))}
                  </div>
                  ${this.#amount(true)}`,
                (v, base) => {
                  const a = amount(v),
                    lessons = Number(v['lessons']),
                    until = v['expires'] ? new Date(v['expires'] + 'T23:59:59').getTime() : NaN;
                  return a === undefined || Number.isNaN(a) || !Number.isInteger(lessons)
                    ? null
                    : { ...base, lessons, amount: a, currency: cur(v), ...(Number.isFinite(until) ? { expiresAt: iso(until) } : {}) };
                },
                (input, key) => c.ops.tutorAddPackage(input, { idempotencyKey: key }),
              )
        }
      </details>`;
  }
}
