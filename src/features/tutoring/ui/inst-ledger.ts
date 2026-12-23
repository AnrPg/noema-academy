/**
 * #/inst/tutor/client/:clientId/ledger — a client's ledger for their tutor (docs/adr/043): what is owed per currency, the
 * packages with the lessons left, every entry (newest first), and four forms: a charge (a lesson, a late cancelling or
 * something else), a payment received (the manual provider: cash, transfer, card…), a refund of a payment, a package of
 * lessons. Nothing is changed later: a mistake is put right by a new entry.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { IconName } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { DATE, field, ico, iso, money, toMinor, TutorScreen, values, WHEN } from './inst-kit.ts';

const METHODS = ['cash', 'bank_transfer', 'card', 'online', 'other'] as const;
const FOR = ['lesson', 'late_cancel', 'other'] as const;
type V = Record<string, string>;
type Base = { tenantId: string; clientId: string };

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    clientId = ctx.params['clientId'] ?? '';
  const [c, b] = await Promise.all([ctx.ops.tutorGetClient({ tenantId, clientId }), ctx.ops.tutorGetBalance({ tenantId, clientId })]);
  return { client: c.client, bookings: c.bookings ?? [], ...b };
}

/** optional fields of an input: only those given */
const opt = (o: Record<string, string | number | undefined>): Record<string, string | number> =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== ''));

export class TutorLedger extends TutorScreen {
  static override properties = { ...TutorScreen.properties, chargeFor: { state: true } };
  declare chargeFor: (typeof FOR)[number];
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.chargeFor = 'lesson';
  }

  /** a form of the ledger: its disclosure, fields and button; `make` gives the command's input (null: an amount is wrong) */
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
      if (input === null) {
        this.problem = { at, text: this.t('inst.tutor.ledger.badAmount') };
        return;
      }
      if (await this.command(at, input, key => call(input, key), this.t('inst.tutor.ledger.saved'))) {
        f.reset();
        await this.#data.reload();
      }
    };
    return html`<details>
      <summary>${ico(i, this.t(`inst.tutor.${at}.title`))}</summary>
      <form @submit=${(e: Event) => void run(e)}>${body} ${this.said(at)} ${this.submit(at, this.t(`inst.tutor.${at}.save`))}</form>
    </details>`;
  }

  #amount(required: boolean, tip?: string, currency = true): TemplateResult {
    const cur = this.#data.value?.entries.at(-1)?.currency ?? 'EUR';
    return html`<div class="tt-fields">
      ${field(this.t('inst.tutor.ledger.amount'), html`<input name="amount" type="number" min="0" step="0.01" inputmode="decimal" ?required=${required} />`, tip)}
      ${
        currency
          ? field(
              this.t('inst.tutor.ledger.currency'),
              html`<input name="currency" required pattern="[A-Za-z]{3}" maxlength="3" value=${cur} />`,
            )
          : nothing
      }
    </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-tutor">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }

  #page(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const cur = (v: V): string => (v['currency'] ?? '').toUpperCase();
    const amount = (v: V, k = 'amount', currency = cur(v)): number | undefined => (v[k] ? toMinor(v[k], currency) : undefined);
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
      ${this.#form(
        'charge',
        'plus',
        html`<div class="tt-fields">
            ${field(
              this.t('inst.tutor.charge.for'),
              select(
                'for',
                FOR.map(k => html`<option value=${k} ?selected=${this.chargeFor === k}>${this.t('inst.tutor.category.' + k)}</option>`),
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
                  html`<input name="price" type="number" min="0" step="0.01" inputmode="decimal" />`,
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
      )}
      ${this.#form(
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
      )}
      ${
        payments.length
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
      ${this.#form(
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
      )}`;
  }
}
