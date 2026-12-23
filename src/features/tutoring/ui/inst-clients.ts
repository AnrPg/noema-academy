/**
 * #/inst/tutor — a tutor's clients (docs/adr/042): the list (each opens its page), links to the calendar and the weekly
 * hours, and adding a client: a learner of the tenant (suggested from the rosters of the tutor's classes), the name the
 * tutor uses, and who pays.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { field, ico, TutorScreen, values } from './inst-kit.ts';

/** the learners and guardians the tutor's classes list (a suggestion only: the server checks the learner) */
async function rosters(ctx: InstContext): Promise<{ learners: string[]; guardians: string[] }> {
  const learners = new Set<string>(),
    guardians = new Set<string>();
  // no classes to read: the tutor types the learner's account id
  const spaces = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
    r => r.spaces.filter(x => x.teacher).slice(0, 20),
    () => [],
  );
  for (const s of spaces) {
    const g = await ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId: s.id }).catch(() => null);
    for (const m of g?.members ?? []) (m.role === 'guardian' ? guardians : m.role === 'learner' ? learners : new Set()).add(m.personId);
  }
  return { learners: [...learners], guardians: [...guardians] };
}

export class TutorClients extends TutorScreen {
  static override properties = { ...TutorScreen.properties, payer: { state: true } };
  declare payer: string;
  #data = new InstLoad(this, async ctx => {
    const [c, r] = await Promise.all([ctx.ops.tutorGetClient({ tenantId: ctx.tenant.id }), rosters(ctx)]);
    return { clients: c.clients ?? [], ...r };
  });

  constructor() {
    super();
    this.payer = 'learner';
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
    const d = this.#data.value;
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
      <details>
        <summary>${ico('plus', this.t('inst.tutor.clients.add'))}</summary>
        <form @submit=${(e: Event) => void this.#add(e)}>
          <div class="tt-fields">
            ${field(
              this.t('inst.tutor.clients.learner'),
              html`<input name="learner" required maxlength="200" list="tt-learners" autocomplete="off" />`,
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
                ? field(
                    this.t('inst.tutor.clients.guardian'),
                    html`<input name="guardian" required maxlength="200" list="tt-guardians" autocomplete="off" />`,
                  )
                : nothing
            }
          </div>
          <datalist id="tt-learners">${(d?.learners ?? []).map(p => html`<option value=${p}></option>`)}</datalist>
          <datalist id="tt-guardians">${(d?.guardians ?? []).map(p => html`<option value=${p}></option>`)}</datalist>
          ${this.said('add')} ${this.submit('add', this.t('inst.tutor.clients.addGo'), 'plus')}
        </form>
      </details>
    </section>`;
  }
}
