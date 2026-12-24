/**
 * #/inst/tutor — a tutor's clients (docs/adr/042, 043; the owner's design "cards with next lesson and balance"): one
 * card per client with what a tutor checks most — the money owed (or "in credit"), the next lesson and the lessons left
 * in their packages — each opening the client's page. "Add a client" opens the form above the list: a learner of the
 * tenant (picked by name from the tenant's learners, read when the form opens: S3-13), the name the tutor uses, and who
 * pays (a guardian picked the same way). The calendar and the weekly hours are under the page's ⋮.
 *
 * The next lessons come from one read of the coming weeks (tutor.list_bookings, 62 days at most); the balances from
 * tutor.get_balance per client, a few at a time, drawn as they arrive (the server has no list of balances yet).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TutorGetBalanceOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad, peopleSelect, tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { field, ico, iso, lessonsLeft, money, soon, TutorScreen, values } from './inst-kit.ts';

const DAY = 86_400_000;
/** how many balances are asked at once */
const AT_ONCE = 6;

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const now = Date.now();
  const [clients, coming] = await Promise.all([
    ctx.ops.tutorGetClient({ tenantId }).then(x => x.clients ?? []),
    ctx.ops
      .tutorListBookings({ tenantId, from: iso(now), to: iso(now + 61 * DAY) })
      .then(x => x.items)
      .catch(() => null),
  ]);
  const next = new Map<string, string>();
  for (const b of coming ?? [])
    if (b.status === 'confirmed' && Date.parse(b.startsAt) > now && !(Date.parse(next.get(b.clientId) ?? '') <= Date.parse(b.startsAt)))
      next.set(b.clientId, b.startsAt);
  return { clients, next, lessons: coming !== null };
}

export class TutorClients extends TutorScreen {
  static override properties = {
    ...TutorScreen.properties,
    payer: { state: true },
    people: { state: true },
    adding: { state: true },
    balances: { state: true },
  };
  declare payer: string;
  /** the tenant's learners and guardians, read when the form opens (null: not yet) */
  declare people: { readonly learners: readonly Member[]; readonly guardians: readonly Member[] } | null;
  /** the form "Add a client" is open */
  declare adding: boolean;
  /** each client's balance as it arrives (null: could not be read) */
  declare balances: ReadonlyMap<string, TutorGetBalanceOutput | null>;
  #data = new InstLoad(this, async ctx => {
    const d = await load(ctx);
    void this.#balances(
      ctx,
      d.clients.map(x => x.id),
    );
    return d;
  });
  #run = 0;

  constructor() {
    super();
    this.payer = 'learner';
    this.people = null;
    this.adding = false;
    this.balances = new Map();
  }

  /** the balances, AT_ONCE at a time, each drawn when it comes */
  async #balances(ctx: InstContext, ids: readonly string[]): Promise<void> {
    const run = ++this.#run;
    this.balances = new Map();
    const queue = [...ids];
    const one = async (): Promise<void> => {
      for (let id = queue.shift(); id && run === this.#run; id = queue.shift()) {
        const b = await ctx.ops.tutorGetBalance({ tenantId: ctx.tenant.id, clientId: id }).catch(() => null);
        if (run === this.#run) this.balances = new Map(this.balances).set(id, b);
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, ids.length) }, one));
  }

  async #open(): Promise<void> {
    this.adding = !this.adding;
    const c = this.ctx;
    if (!c || this.people || !this.adding) return;
    const [learners, guardians] = await Promise.all([tenantMembers(c, 'learner'), tenantMembers(c, 'guardian')]);
    this.people = { learners, guardians };
  }

  async #add(e: Event): Promise<void> {
    const c = this.ctx;
    const v = values(e);
    if (!c) return;
    const input = {
      tenantId: c.tenant.id,
      learnerId: v['learner'] ?? '',
      name: v['name'] ?? '',
      payer: this.payer === 'guardian' ? ('guardian' as const) : ('learner' as const),
      ...(this.payer === 'guardian' && v['guardian'] ? { guardianId: v['guardian'] } : {}),
    };
    const out = await this.command(
      'add',
      input,
      key => c.ops.tutorAddClient(input, { idempotencyKey: key }),
      this.t('inst.tutor.clients.added'),
    );
    if (out) c.go(c.href('tutor.client', { clientId: out.id }));
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-tutor">
      <div class="ia-head">
        <h1>${this.t('inst.tutor.clients.title')}</h1>
        <div class="ia-actions">
          <button
            type="button"
            class="ia-btn tt-main tt-add"
            aria-expanded=${String(this.adding)}
            aria-controls="tt-add"
            @click=${() => void this.#open()}
          >
            ${ico('plus', this.t('inst.tutor.clients.add'))}
          </button>
          <noema-menu label=${this.t('inst.tutor.more')}>
            <noema-menu-item value="calendar" icon="today" href=${c.href('tutor.calendar')}
              >${this.t('inst.tutor.calendar.title')}</noema-menu-item
            >
            <noema-menu-item value="hours" icon="settings" href=${c.href('tutor.hours')}
              >${this.t('inst.tutor.hours.title')}</noema-menu-item
            >
          </noema-menu>
        </div>
      </div>
      ${this.adding ? this.#form() : nothing}
      ${this.#data.render(this.i18n, d => this.#list(c, d), {
        when: d => !d.clients.length,
        text: this.t('inst.tutor.clients.empty'),
      })}
    </section>`;
  }

  #list(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    return html`<ul class="ia-list">
      ${d.clients.map(x => {
        const b = this.balances.get(x.id);
        const owed = (b?.balances ?? []).filter(m => m.owed !== 0);
        const left = b ? lessonsLeft(b.packages) : null;
        const next = d.next.get(x.id);
        const line = [
          d.lessons
            ? next
              ? this.t('inst.tutor.clients.next', { date: soon(this.i18n, next) })
              : this.t('inst.tutor.clients.noNext')
            : '',
          left ? this.t('inst.tutor.clients.left', { n: left.left, of: left.of }) : '',
        ].filter(Boolean);
        return html`<li>
          <a class="ia-item" href=${c.href('tutor.client', { clientId: x.id })}
            ><span class="tt-split"
              ><b>${x.name}</b
              ><span class="tt-pills"
                >${owed.map(m =>
                  m.owed > 0
                    ? html`<span class="ia-pill tt-warn"
                        >${this.t('inst.tutor.clients.owes', { amount: money(this.i18n, m.owed, m.currency) })}</span
                      >`
                    : html`<span class="ia-pill tt-ok">${this.t('inst.tutor.balance.credit')}</span>`,
                )}</span
              ></span
            >${line.length ? html`<span class="ia-muted">${line.join(' · ')}</span>` : nothing}</a
          >
        </li>`;
      })}
    </ul>`;
  }

  #form(): TemplateResult {
    const p = this.people;
    const t = (k: string): string => this.t(k);
    return html`<form
      id="tt-add"
      class="ia-card tt-addform"
      aria-label=${this.t('inst.tutor.clients.add')}
      @submit=${(e: Event) => void this.#add(e)}
    >
      <div class="tt-fields">
        ${field(
          this.t('inst.tutor.clients.learner'),
          peopleSelect('tt-learner', 'learner', p?.learners ?? [], t),
          this.t('inst.tutor.clients.learnerTip'),
        )}
        ${field(this.t('inst.tutor.clients.name'), html`<input name="name" required maxlength="100" autocomplete="off" />`)}
        ${field(
          this.t('inst.tutor.clients.payer'),
          html`<select
            name="payer"
            @change=${(e: Event) => {
              this.payer = (e.target as HTMLSelectElement).value;
            }}
          >
            <option value="learner" ?selected=${this.payer === 'learner'}>${this.t('inst.tutor.payer.learner')}</option>
            <option value="guardian" ?selected=${this.payer === 'guardian'}>${this.t('inst.tutor.payer.guardian')}</option>
          </select>`,
        )}
        ${
          this.payer === 'guardian'
            ? field(this.t('inst.tutor.clients.guardian'), peopleSelect('tt-guardian', 'guardian', p?.guardians ?? [], t))
            : nothing
        }
      </div>
      ${this.said('add')} ${this.submit('add', this.t('inst.tutor.clients.addGo'), 'plus')}
    </form>`;
  }
}
