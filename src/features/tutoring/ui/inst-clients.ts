/**
 * #/inst/tutor — a tutor's clients (docs/adr/042): the list (each opens its page), links to the calendar and the weekly
 * hours, and adding a client: a learner of the tenant (picked by name from the tenant's learners, read when the form
 * opens: S3-13), the name the tutor uses, and who pays (a guardian picked the same way).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, peopleSelect, tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';
import { field, ico, TutorScreen, values } from './inst-kit.ts';

export class TutorClients extends TutorScreen {
  static override properties = { ...TutorScreen.properties, payer: { state: true }, people: { state: true } };
  declare payer: string;
  /** the tenant's learners and guardians, read when the form opens (null: not yet) */
  declare people: { readonly learners: readonly Member[]; readonly guardians: readonly Member[] } | null;
  #data = new InstLoad(this, async ctx => ({ clients: (await ctx.ops.tutorGetClient({ tenantId: ctx.tenant.id })).clients ?? [] }));

  async #open(e: Event): Promise<void> {
    const c = this.ctx;
    if (!c || this.people || !(e.target as HTMLDetailsElement).open) return;
    const [learners, guardians] = await Promise.all([tenantMembers(c, 'learner'), tenantMembers(c, 'guardian')]);
    this.people = { learners, guardians };
  }

  constructor() {
    super();
    this.payer = 'learner';
    this.people = null;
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
    const p = this.people;
    const t = (k: string): string => this.t(k);
    return html`<section class="ia-page ia-tutor">
      <div class="ia-head">
        <h1>${this.t('inst.tutor.clients.title')}</h1>
        <div class="ia-actions">
          <a class="ia-btn" href=${c.href('tutor.calendar')}>${ico('today', this.t('inst.tutor.calendar.title'))}</a>
          <a class="ia-btn" href=${c.href('tutor.hours')}>${ico('settings', this.t('inst.tutor.hours.title'))}</a>
        </div>
      </div>
      ${this.#data.render(
        this.i18n,
        v =>
          html`<ul class="ia-list">
            ${v.clients.map(
              x =>
                html`<li>
                  <a class="ia-item" href=${c.href('tutor.client', { clientId: x.id })}
                    ><span class="tt-split"><b>${x.name}</b><span class="ia-pill">${this.t('inst.tutor.payer.' + x.payer)}</span></span></a
                  >
                </li>`,
            )}
          </ul>`,
        { when: v => !v.clients.length, text: this.t('inst.tutor.clients.empty') },
      )}
      <details @toggle=${(e: Event) => void this.#open(e)}>
        <summary>${ico('plus', this.t('inst.tutor.clients.add'))}</summary>
        <form @submit=${(e: Event) => void this.#add(e)}>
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
                <option value="learner">${this.t('inst.tutor.payer.learner')}</option>
                <option value="guardian">${this.t('inst.tutor.payer.guardian')}</option>
              </select>`,
            )}
            ${
              this.payer === 'guardian'
                ? field(this.t('inst.tutor.clients.guardian'), peopleSelect('tt-guardian', 'guardian', p?.guardians ?? [], t))
                : nothing
            }
          </div>
          ${this.said('add')} ${this.submit('add', this.t('inst.tutor.clients.addGo'), 'plus')}
        </form>
      </details>
    </section>`;
  }
}
