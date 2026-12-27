/**
 * #/inst/wellbeing and #/inst/wellbeing/alert/:alertId — wellbeing alerts for the school counsellor and the wellbeing alert
 * reviewer (docs/adr/097, UI-4 "Wellbeing alerts", the owner's choice A: review cards). Only these two unit roles read
 * them (the nav entry asks the server: InstScreenDef.shows); an alert never reaches the learner, the family or the
 * teachers without a person's review, and what leaves is only an invitation to talk.
 *
 * Each card (agents.list_wellbeing_alerts, agents.get_wellbeing_alert): what was noticed in plain words, why (ⓘ: the
 * explanation and what it is not), and what the reader may do — acknowledge, dismiss or note (agents.review_wellbeing_alert),
 * hand to the counsellor, or, a counsellor after a review, invite someone to talk (agents.route_wellbeing_alert). "Look
 * for signs now" runs agents.scan_wellbeing over the reader's reach.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, type InstMenuItem } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ReportsScreen } from './inst-base.ts';

type Alert = Awaited<ReturnType<InstContext['ops']['agentsGetWellbeingAlert']>>;
const TARGETS = ['learner', 'guardians', 'teachers'] as const;

async function load(ctx: InstContext): Promise<Alert[]> {
  const t = ctx.tenant.id;
  const one = ctx.params['alertId'];
  const ids = one ? [one] : (await ctx.ops.agentsListWellbeingAlerts({ tenantId: t, limit: 20 })).alerts.map(a => a.id);
  const all = await Promise.all(ids.map(alertId => ctx.ops.agentsGetWellbeingAlert({ tenantId: t, alertId })));
  await ctx.people.load([...all.map(a => a.alert.learnerId), ...all.flatMap(a => a.history.map(h => h.reviewedBy))]);
  return all;
}

export class ReportsWellbeing extends ReportsScreen {
  #data = new InstLoad(this, load);
  #target = new Map<string, string>();
  /** the form open on a card (S3-09: the note box only on demand): a private note, or the counsellor's invitation */
  #form = new Map<string, 'note' | 'contact'>();

  #show(id: string, form: 'note' | 'contact' | null): void {
    if (form) this.#form.set(id, form);
    else this.#form.delete(id);
    this.requestUpdate();
    if (form) void this.updateComplete.then(() => this.querySelector<HTMLElement>(`#wb-n-${CSS.escape(id)}`)?.focus());
  }

  async #act(a: Alert, what: 'acknowledge' | 'dismiss' | 'note' | 'escalate' | 'contact', card: HTMLElement): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const note = card.querySelector('textarea')?.value.trim() ?? '';
    const base = { tenantId: c.tenant.id, alertId: a.alert.id, revision: a.alert.revision, ...(note ? { note } : {}) };
    const ok = await this.run(a.alert.id, async () => {
      if (what === 'escalate') await c.ops.agentsRouteWellbeingAlert({ ...base, to: 'counsellor' });
      else if (what === 'contact')
        await c.ops.agentsRouteWellbeingAlert({ ...base, to: (this.#target.get(a.alert.id) ?? 'learner') as (typeof TARGETS)[number] });
      else await c.ops.agentsReviewWellbeingAlert({ ...base, decision: what });
    });
    if (ok) {
      this.#form.delete(a.alert.id);
      c.toast(this.r('wb.done.' + what));
      await this.#data.reload();
    }
  }

  async #scan(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    let raised = 0;
    const ok = await this.run('scan', async () => {
      raised = (await c.ops.agentsScanWellbeing({ tenantId: c.tenant.id })).raised;
    });
    if (ok) {
      c.toast(this.r('wb.scanned', { n: raised }));
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const one = !!c.params['alertId'];
    return html`<section class="ia-page ia-p4 ia-reports rp-wellbeing">
      <div class="ia-head">
        <h1>${this.r('wb.title')}</h1>
        <span class="ia-row"
          ><span class="ia-pill">${icon('lock')} ${this.r('wb.onlyYou')}</span>
          ${one ? nothing : html`<button type="button" class="ia-btn" data-act="scan" ?disabled=${!!this.cmd.busy} @click=${() => void this.#scan()}>${icon('search')}<span>${this.r('wb.scan')}</span></button>`}</span
        >
      </div>
      ${this.failure('scan')}
      ${this.#data.render(
        this.i18n,
        list =>
          html`<ul class="ia-list rp-alerts">
            ${list.map(a => this.#card(a, one))}
          </ul>`,
        {
          when: l => !l.length,
          text: this.r('wb.none'),
        },
      )}
      <p class="p4-note">${this.t('inst.wellbeing.explain_not')}</p>
    </section>`;
  }

  /**
   * One primary action on the card (S3-09: the mockup's short review cards): Acknowledge a new alert, else — the
   * counsellor — Invite to talk; Add a note, Hand to the counsellor (never offered to the counsellor: S3-05) and Dismiss
   * in ⋮. The note box (and the counsellor's choice of whom to invite) opens only when asked for.
   */
  #actions(
    a: Alert,
    btn: (
      what: 'acknowledge' | 'dismiss' | 'note' | 'escalate' | 'contact',
      ico: Parameters<typeof icon>[0],
      main?: boolean,
    ) => TemplateResult,
  ): TemplateResult {
    const al = a.alert;
    const may = a.youMay;
    const form = this.#form.get(al.id);
    const invite = may.contact && al.status !== 'new' && al.status !== 'contacted';
    const menu: InstMenuItem[] = [
      ...(may.review && form !== 'note'
        ? [
            {
              label: this.t('inst.wellbeing.action.note'),
              icon: 'edit' as const,
              run: () => {
                this.#show(al.id, 'note');
              },
            },
          ]
        : []),
      ...(may.escalate && !may.contact && al.status !== 'escalated'
        ? [
            {
              label: this.t('inst.wellbeing.action.escalate'),
              icon: 'user' as const,
              cls: 'wb-escalate',
              run: () => void this.#act(a, 'escalate', this.#cardOf(al.id)),
            },
          ]
        : []),
      ...(may.review
        ? [
            {
              label: this.t('inst.wellbeing.action.dismiss'),
              icon: 'close' as const,
              cls: 'wb-dismiss',
              run: () => void this.#act(a, 'dismiss', this.#cardOf(al.id)),
            },
          ]
        : []),
    ];
    const cancel = html`<button
      type="button"
      class="ia-btn"
      data-act="cancel"
      @click=${() => {
        this.#show(al.id, null);
      }}
    >
      ${this.r('cancel')}
    </button>`;
    return html`${
        form
          ? html`<div class="p4-field">
                <label for=${'wb-n-' + al.id}>${this.r('wb.note')}</label
                ><textarea
                  id=${'wb-n-' + al.id}
                  maxlength="2000"
                  @input=${() => {
                    this.changed();
                  }}
                ></textarea>
              </div>
              ${
                form === 'contact'
                  ? html`<div class="p4-field">
                      <label for=${'wb-t-' + al.id}>${this.r('wb.inviteWho')}</label>
                      <select
                        id=${'wb-t-' + al.id}
                        @change=${(e: Event) => {
                          this.#target.set(al.id, (e.target as HTMLSelectElement).value);
                        }}
                      >
                        ${TARGETS.map(k => html`<option value=${k} ?selected=${k === (this.#target.get(al.id) ?? 'learner')}>${this.t('inst.wellbeing.target.' + k)}</option>`)}
                      </select>
                    </div>`
                  : nothing
              }`
          : nothing
      }
      ${this.failure(al.id)}
      <div class="ia-actions">
        ${
          form === 'note'
            ? html`${this.#confirm(a, 'note', 'wb.keepNote', 'check')} ${cancel}`
            : form === 'contact'
              ? html`${this.#confirm(a, 'contact', 'wb.sendInvite', 'chat')} ${cancel}`
              : may.review && al.status === 'new'
                ? btn('acknowledge', 'check', true)
                : invite
                  ? html`<button
                      type="button"
                      class="ia-btn rp-primary"
                      data-act="contact"
                      @click=${() => {
                        this.#show(al.id, 'contact');
                      }}
                    >
                      ${icon('chat')}<span>${this.t('inst.wellbeing.action.contact')}</span>
                    </button>`
                  : nothing
        }
        ${menu.length && !form ? instMenu(this.r('wb.more', { name: this.who(al.learnerId) }), menu, 'wb-more') : nothing}
      </div>`;
  }

  #cardOf(id: string): HTMLElement {
    return this.querySelector<HTMLElement>(`[data-alert="${CSS.escape(id)}"]`) ?? this;
  }

  #confirm(a: Alert, what: 'note' | 'contact', label: string, ico: Parameters<typeof icon>[0]): TemplateResult {
    return html`<button
      type="button"
      class="ia-btn rp-primary"
      data-act=${what}
      ?disabled=${!!this.cmd.busy}
      @click=${(e: Event) => void this.#act(a, what, (e.currentTarget as HTMLElement).closest('li') as HTMLElement)}
    >
      ${icon(ico)}<span>${this.r(label)}</span>
    </button>`;
  }

  #card(a: Alert, one: boolean): TemplateResult {
    const al = a.alert;
    const closed = al.status === 'dismissed';
    const btn = (
      what: 'acknowledge' | 'dismiss' | 'note' | 'escalate' | 'contact',
      ico: Parameters<typeof icon>[0],
      main = false,
    ): TemplateResult =>
      html`<button
        type="button"
        class="ia-btn ${main ? 'rp-primary' : ''}"
        data-act=${what}
        ?disabled=${!!this.cmd.busy}
        @click=${(e: Event) => void this.#act(a, what, (e.currentTarget as HTMLElement).closest('li') as HTMLElement)}
      >
        ${icon(ico)}<span>${this.t('inst.wellbeing.action.' + what)}</span>
      </button>`;
    return html`<li class="ia-card p4-sec" data-alert=${al.id} data-status=${al.status}>
      <span class="ia-row"
        ><b>${this.who(al.learnerId)}</b>
        <span class="ia-pill ${al.status === 'new' ? 'p4-warn' : al.status === 'dismissed' ? 'p4-plain' : 'p4-ok'}"
          >${this.t('inst.wellbeing.status.' + al.status)}</span
        >
        ${al.origin === 'agent' ? html`<span class="ia-pill p4-warn">${this.t('inst.wellbeing.origin.agent')}</span>` : nothing}</span
      >
      <ul class="rp-signals">
        ${al.signals.map(s => html`<li>${this.t(s.key, s.params as Record<string, number>)}</li>`)}
      </ul>
      <span class="ia-row ia-muted"
        >${this.r('wb.noticed', { when: this.date(al.raisedAt) })}${instTip(k => this.t(k), html`${this.t(a.explanation.key)} ${this.t(a.explanation.not)}`)}</span
      >
      ${closed ? nothing : this.#actions(a, btn)}
      ${
        one || a.history.length
          ? html`<details class="p4-fold" ?open=${one}>
              <summary>${this.r('wb.history', { n: a.history.length })}</summary>
              <ul class="ia-list">
                ${a.history.map(h => html`<li class="ia-muted">${this.date(h.reviewedAt)} · ${this.who(h.reviewedBy)} · ${this.t('inst.wellbeing.action.' + h.action)}${h.routedTo ? ' → ' + this.t('inst.wellbeing.target.' + h.routedTo) : ''}${h.note ? html`<p class="p4-quote">${h.note}</p>` : nothing}</li>`)}
              </ul>
            </details>`
          : nothing
      }
    </li>`;
  }
}
